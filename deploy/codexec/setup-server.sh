#!/usr/bin/env bash
# Runs ON the Ubuntu VM (deploy.sh uploads and starts it). Safe to re-run:
# it keeps the existing .env, admin token and BroCode API key.
#
# Expects ~/codexec-upload/{docker-compose.yml,Caddyfile,db.url}.
set -euo pipefail

UPLOAD="$HOME/codexec-upload"
DIR=/opt/codexec
LANGS="c cpp java javascript python3"
log() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }

DATABASE_URL="$(cat "$UPLOAD/db.url")"
[ -n "$DATABASE_URL" ] || { echo "db.url is empty"; exit 1; }

# ── 1. Docker ────────────────────────────────────────────────────────────────
if ! command -v docker >/dev/null 2>&1; then
  log "Installing Docker"
  curl -fsSL https://get.docker.com | sudo sh
fi
DC="sudo docker compose --project-directory $DIR -f $DIR/docker-compose.yml"

# ── 2. Firewall: Oracle's Ubuntu images reject everything but SSH ────────────
log "Opening ports 80 and 443"
for p in 80 443; do
  sudo iptables -C INPUT -p tcp --dport "$p" -j ACCEPT 2>/dev/null ||
    sudo iptables -I INPUT 5 -p tcp --dport "$p" -j ACCEPT
done
if ! command -v netfilter-persistent >/dev/null 2>&1; then
  sudo DEBIAN_FRONTEND=noninteractive apt-get update -qq
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq iptables-persistent netfilter-persistent >/dev/null
fi
sudo netfilter-persistent save >/dev/null 2>&1 || true

# ── 3. Config ────────────────────────────────────────────────────────────────
sudo mkdir -p "$DIR"
sudo cp "$UPLOAD/docker-compose.yml" "$UPLOAD/Caddyfile" "$DIR/"
if ! sudo test -f "$DIR/.env"; then
  log "Writing $DIR/.env"
  PUBLIC_IP="$(curl -fsS https://api.ipify.org || curl -fsS https://ifconfig.me)"
  DOMAIN="${CODEXEC_DOMAIN:-$(echo "$PUBLIC_IP" | tr . -).sslip.io}"
  CORES="$(nproc)"
  MEM_MB="$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)"
  # Leave a core and a third of RAM for the OS, Docker, API and worker.
  ENGINE_CORES="$(awk -v c="$CORES" 'BEGIN { print (c > 1 ? c - 1 : 1) ".0" }')"
  ENGINE_MEM="$(( MEM_MB * 2 / 3 ))"
  sudo tee "$DIR/.env" >/dev/null <<EOF
DATABASE_URL='$DATABASE_URL'
ADMIN_API_TOKEN=$(openssl rand -hex 32)
CODEXEC_DOMAIN=$DOMAIN
WORKER_CONCURRENCY=$CORES
ENGINE_TOTAL_CPU_CORES=$ENGINE_CORES
ENGINE_TOTAL_MEMORY_MB=$ENGINE_MEM
EOF
  sudo chmod 600 "$DIR/.env"
fi
envval() { sudo grep -E "^$1=" "$DIR/.env" | head -1 | cut -d= -f2- | sed "s/^'//; s/'\$//"; }
TOKEN="$(envval ADMIN_API_TOKEN)"
DOMAIN="$(envval CODEXEC_DOMAIN)"

# ── 4. Start ─────────────────────────────────────────────────────────────────
log "Pulling images and starting codexec"
$DC pull -q
$DC up -d

log "Waiting for the API (runs DB migrations on first start)"
for i in $(seq 1 60); do
  if $DC exec -T api curl -fsS http://localhost:8080/languages >/dev/null 2>&1; then break; fi
  [ "$i" = 60 ] && { echo "API did not come up. Logs:"; $DC logs --tail 50 api; exit 1; }
  sleep 5
done

api() { # api METHOD PATH [JSON]  (runs curl inside the api container)
  $DC exec -T api curl -fsS -X "$1" -H "Authorization: Bearer $TOKEN" \
    -H 'Content-Type: application/json' ${3:+--data-binary "$3"} "http://localhost:8080$2"
}

# ── 5. Languages + API key ───────────────────────────────────────────────────
log "Registering languages: $LANGS"
for l in $LANGS; do
  api POST /admin/languages "$(api GET "/admin/plugin-templates/$l")" >/dev/null
  echo "  ✓ $l"
done

KEY_FILE="$DIR/brocode-api-key"
if ! sudo test -s "$KEY_FILE"; then
  log "Creating BroCode's API key"
  api POST /admin/api-keys '{"label":"brocode-production"}' |
    python3 -c 'import sys, json; print(json.load(sys.stdin)["api_key"])' | sudo tee "$KEY_FILE" >/dev/null
  sudo chmod 600 "$KEY_FILE"
fi
API_KEY="$(sudo cat "$KEY_FILE")"

# ── 6. HTTPS + end-to-end test ───────────────────────────────────────────────
log "Waiting for the HTTPS certificate on $DOMAIN"
for i in $(seq 1 36); do
  curl -fsS "https://$DOMAIN/languages" >/dev/null 2>&1 && break
  [ "$i" = 36 ] && { echo "HTTPS not reachable yet: check ports 80/443 in the Oracle VCN security list."; $DC logs --tail 20 caddy; }
  sleep 5
done

log "Test submission (first run per language waits for its image to download)"
for i in $(seq 1 30); do
  ID="$(curl -fsS -X POST "https://$DOMAIN/submissions" -H "Authorization: Bearer $API_KEY" \
    -H 'Content-Type: application/json' \
    -d '{"language":"python3","source_code":"print(sum(map(int, input().split())))","stdin":"2 3"}' |
    python3 -c 'import sys, json; print(json.load(sys.stdin)["id"])')"
  STATUS=queued
  for _ in $(seq 1 20); do
    RES="$(curl -fsS "https://$DOMAIN/submissions/$ID" -H "Authorization: Bearer $API_KEY")"
    STATUS="$(echo "$RES" | python3 -c 'import sys, json; print(json.load(sys.stdin)["status"])')"
    [ "$STATUS" != queued ] && [ "$STATUS" != processing ] && break
    sleep 1
  done
  [ "$STATUS" = completed ] && { echo "  ✓ python3: 2 + 3 = $(echo "$RES" | python3 -c 'import sys, json; print(json.load(sys.stdin)["stdout"].strip())')"; break; }
  [ "$i" = 30 ] && { echo "  ✗ test submission ended as: $STATUS"; echo "$RES"; }
  sleep 10
done

cat <<EOF

────────────────────────────────────────────────────────────────────
codexec is live.

Add these to Vercel (Project → Settings → Environment Variables), then redeploy:
  CODE_EXECUTOR=codexec
  CODEXEC_URL=https://$DOMAIN
  CODEXEC_API_KEY=$API_KEY

Admin portal:  https://$DOMAIN/admin
Admin token:   $TOKEN
(Both are also saved on the server: sudo cat $DIR/.env $KEY_FILE)
────────────────────────────────────────────────────────────────────
EOF
