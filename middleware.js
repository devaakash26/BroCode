import { withAuth } from "next-auth/middleware";
import { NextResponse } from "next/server";

// /problems/<cuid> with no slug: the pre-SEO URL shape, still linked from outside.
const BARE_PROBLEM_URL = /^\/problems\/([a-z0-9]{20,32})\/?$/i;

export default withAuth(
  async function middleware(req) {
    const { token } = req.nextauth;
    const { pathname } = req.nextUrl;

    // Send old id-only problem URLs to their canonical slug with a real 308
    // (a redirect from the page itself can only be a meta refresh, because the
    // streamed response has already started).
    const bare = pathname.match(BARE_PROBLEM_URL);
    if (bare) {
      try {
        const res = await fetch(new URL(`/api/problems/${bare[1]}/path`, req.url));
        if (res.ok) {
          const { path } = await res.json();
          if (path && path !== pathname) {
            return NextResponse.redirect(new URL(`${path}${req.nextUrl.search}`, req.url), 308);
          }
        }
      } catch {
        // Lookup failed: let the page render; it still points search engines at the canonical URL.
      }
    }

    // Role-based access control for admin routes
    if (
      pathname.startsWith("/admin") &&
      token?.role !== "PLATFORM_ADMIN" &&
      token?.role !== "TEMP_ADMIN"
    ) {
      const url = req.nextUrl.clone();
      url.pathname = "/unauthorized"; // Redirect to a generic unauthorized page
      return NextResponse.redirect(url);
    }

    // Let all other authorized requests pass.
    return NextResponse.next();
  },
  {
    callbacks: {
      authorized: ({ token, req }) => {
        const { pathname } = req.nextUrl;

        // Allow public access to home, auth, and specific API routes
        const publicPaths = [
          "/",
          "/auth",
          "/api/auth",
          "/api/trpc", // Allow tRPC requests
          "/problems", // Let's make problems public
          "/leaderboard", // Public leaderboard
          "/help",
          "/maintenance", // Maintenance page is always public
          "/api/maintenance", // Public maintenance status/subscribe API
          // Mirro boards accept bearer tokens (API clients, ?token= links) as
          // well as sessions; every route and page checks access itself.
          "/boards",
          "/api/boards",
          "/api/workspaces",
          "/api/eval",
        ];

        if (publicPaths.some((path) => pathname.startsWith(path))) {
          return true;
        }

        // For all other paths, user must be authenticated
        return !!token;
      },
    },
    // If authorization fails, redirect to the login page.
    pages: {
      signIn: "/auth/signin",
      error: "/auth/error", // Error code passed in query string
    },
  },
);

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - api/health - health check
     * - api/socket - websocket
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - /logo.svg (logo file)
     * - public assets (images, svgs, etc.)
     * - SEO files: robots.txt, sitemap.xml, the web manifest, generated
     *   icons and Open Graph / Twitter share images (crawlers fetch these
     *   without a session)
     */
    "/((?!api/health|api/socket|_next/static|_next/image|favicon.ico|logo.svg|robots\\.txt|sitemap\\.xml|manifest\\.webmanifest|icon/|apple-icon|.*opengraph-image|.*twitter-image|.*\\.svg$|.*\\.png$|.*\\.jpg$|.*\\.ico$|.*\\.webp$).*)",
  ],
};
