#!/usr/bin/env node
/*
 * One-time setup for the self-hosted codexec engine (docker-compose.yml).
 *
 *   Set ADMIN_API_TOKEN in .env (e.g. `openssl rand -hex 32`), then:
 *   docker compose up -d
 *   node --env-file=.env scripts/codexec-setup.js            # register languages + create an API key
 *   node --env-file=.env scripts/codexec-setup.js --no-key   # only (re)register languages
 *
 * Registers the languages BroCode uses from codexec's built-in plugin
 * templates, then creates an API key and prints the .env lines to add.
 * Safe to re-run: registering an existing language just upserts it.
 *
 * Env: CODEXEC_URL (default http://localhost:8080),
 *      CODEXEC_ADMIN_TOKEN (default: ADMIN_API_TOKEN, the one compose uses).
 */

const BASE = (process.env.CODEXEC_URL || "http://localhost:8080").replace(/\/+$/, "");
const ADMIN = process.env.CODEXEC_ADMIN_TOKEN || process.env.ADMIN_API_TOKEN;
const LANGUAGES = ["c", "cpp", "java", "javascript", "python3"];

async function call(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { Authorization: `Bearer ${ADMIN}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}

async function main() {
  if (!ADMIN) throw new Error("Set ADMIN_API_TOKEN in .env, then run: node --env-file=.env scripts/codexec-setup.js");
  console.log(`codexec at ${BASE}`);
  for (const slug of LANGUAGES) {
    const template = await call("GET", `/admin/plugin-templates/${slug}`);
    await call("POST", "/admin/languages", template);
    console.log(`  ✓ ${slug.padEnd(11)} ${template.language.display_name}  (${template.image.reference})`);
  }
  console.log("The worker pulls each language image in the background; the first run per language can fail until it finishes (~1 min).");

  if (process.argv.includes("--no-key")) return;
  const key = await call("POST", "/admin/api-keys", { label: `brocode-${new Date().toISOString().slice(0, 10)}` });
  console.log("\nAdd these to BroCode's .env (the key is shown only once):\n");
  console.log(`CODE_EXECUTOR=codexec`);
  console.log(`CODEXEC_URL=${BASE}`);
  console.log(`CODEXEC_API_KEY=${key.api_key}`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
