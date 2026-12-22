// Where to go after signing in: only a path on this site, else the dashboard.
// Browsers read "//host" and "/\host" as another site, and drop tabs and line
// breaks from URLs first, so "/<tab>/host" is one too.
export const safeCallback = (u) =>
  typeof u === "string" && /^\/(?![/\\])[^\t\r\n]*$/.test(u) ? u : "/dashboard";
