#!/usr/bin/env bash
# Run from your laptop. Uploads the codexec stack to the VM and runs setup-server.sh.
#
#   ./deploy/codexec/deploy.sh <vm-public-ip> '<supabase session pooler url>'
#
# Optional env: SSH_KEY (default ~/.ssh/codexec_oracle), SSH_USER (default ubuntu),
# CODEXEC_DOMAIN (default <ip-with-dashes>.sslip.io).
set -euo pipefail

IP="${1:?usage: deploy.sh <vm-ip> '<supabase session pooler url>'}"
DB_URL="${2:?usage: deploy.sh <vm-ip> '<supabase session pooler url>'}"
KEY="${SSH_KEY:-$HOME/.ssh/codexec_oracle}"
USER_NAME="${SSH_USER:-ubuntu}"
HERE="$(cd "$(dirname "$0")" && pwd)"
SSH=(ssh -i "$KEY" -o StrictHostKeyChecking=accept-new -o ConnectTimeout=15 "$USER_NAME@$IP")

case "$DB_URL" in
  *pooler.supabase.com:6543*) echo "That's the Transaction pooler (6543). Use the Session pooler URL (port 5432)."; exit 1 ;;
esac

echo "Uploading to $USER_NAME@$IP …"
"${SSH[@]}" 'mkdir -p ~/codexec-upload && chmod 700 ~/codexec-upload'
scp -q -i "$KEY" "$HERE/docker-compose.yml" "$HERE/Caddyfile" "$HERE/setup-server.sh" "$USER_NAME@$IP:codexec-upload/"
# The DB URL holds a password: send it over stdin, not the command line.
printf '%s' "$DB_URL" | "${SSH[@]}" 'umask 077 && cat > ~/codexec-upload/db.url'

"${SSH[@]}" "CODEXEC_DOMAIN='${CODEXEC_DOMAIN:-}' bash ~/codexec-upload/setup-server.sh"
