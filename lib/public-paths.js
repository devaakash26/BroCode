// Paths a signed-out visitor may reach. Everything else needs a session, so a
// new page or API route is private until it is listed here.
//
// This is the outer gate only: routes and pages must still check the session
// (and role) themselves.

// The path itself and everything below it ("/auth" and "/auth/...", not "/authxyz").
const PUBLIC_SECTIONS = [
  "/auth", // sign-in, sign-up, password reset, e-mail verification, invitations
  "/api/auth",
  "/problems",
  "/leaderboard",
  "/help",
  "/playground", // landing page, and invite links: rooms show their own "sign in to join" screen
  "/maintenance",
  "/api/maintenance", // polled by every page, plus the "notify me" form
  "/unauthorized",
  // Mirro boards accept bearer tokens (API clients, ?token= links) as well as
  // sessions; every route and page checks access itself.
  "/boards",
  "/api/boards",
  "/api/workspaces",
  "/api/eval", // answers 404 unless MIRRO_EVAL_ENABLED=true
  "/_vercel", // Vercel Analytics / Speed Insights scripts and beacons
];

// Only this exact path, nothing below it.
const PUBLIC_PAGES = [
  "/",
  "/groups", // landing page with a sign-in prompt; the groups themselves are private
  "/socket-health", // uptime checks (next.config.mjs rewrites it to /api/socket-health)
  "/api/problems/list", // problem drawer on the public problem pages
];

// Slug lookup that middleware.js makes without a session.
const PROBLEM_PATH_LOOKUP = /^\/api\/problems\/[^/]+\/path$/;

export const isUnder = (pathname, section) =>
  pathname === section || pathname.startsWith(`${section}/`);

export function isPublicPath(pathname) {
  return (
    PUBLIC_PAGES.includes(pathname) ||
    PUBLIC_SECTIONS.some((section) => isUnder(pathname, section)) ||
    PROBLEM_PATH_LOOKUP.test(pathname)
  );
}
