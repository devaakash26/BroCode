/**
 * Supabase's transaction pooler (port 6543) gives each query a different
 * backend, so Prisma's prepared statements randomly fail with "prepared
 * statement s1 does not exist" unless the URL says `pgbouncer=true`.
 */
function socketDatabaseUrl(raw = process.env.DATABASE_URL) {
  if (!raw) return raw;
  try {
    const url = new URL(raw);
    if (url.port !== "6543" || url.searchParams.get("pgbouncer") === "true") return raw;
    url.searchParams.set("pgbouncer", "true");
    return url.toString();
  } catch {
    return raw; // Prisma reports a malformed URL better than we can
  }
}

const REASONS = {
  P1000: "wrong user or password",
  P1001: "can't reach the database",
  P1002: "database timed out",
  P1003: "database does not exist",
  P1012: "DATABASE_URL is missing or invalid",
  P2024: "no free database connection",
};

// Prisma often leaves the code out, so fall back to what the message says.
const MESSAGES = [
  [/DATABASE_URL|error validating datasource/i, REASONS.P1012],
  [/authentication failed|tenant or user not found/i, REASONS.P1000],
  [/can't reach database/i, REASONS.P1001],
  [/max clients|too many (clients|connections)/i, "too many database connections"],
  [/prepared statement/i, "DATABASE_URL needs pgbouncer=true"],
];

/** A short reason that is safe to show publicly: no host, user or query. */
function dbErrorReason(err) {
  const code = err?.errorCode || err?.code;
  if (REASONS[code]) return `${REASONS[code]} (${code})`;
  const known = MESSAGES.find(([pattern]) => pattern.test(err?.message || ""));
  if (known) return known[1];
  return code ? `error ${code}` : "database error";
}

module.exports = { socketDatabaseUrl, dbErrorReason };
