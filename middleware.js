import { getToken } from "next-auth/jwt";
import { NextResponse } from "next/server";
import { isPublicPath, isUnder } from "@/lib/public-paths";

// /problems/<cuid> with no slug: the pre-SEO URL shape, still linked from outside.
const BARE_PROBLEM_URL = /^\/problems\/([a-z0-9]{20,32})\/?$/i;

const isAdmin = (token) => token?.role === "PLATFORM_ADMIN" || token?.role === "TEMP_ADMIN";

// The answer depends on the session cookie, so it must never be cached:
// a stored redirect would keep sending people to sign-in after they signed in.
const NO_STORE = { headers: { "Cache-Control": "no-store" } };

function signInRequired(req) {
  const { pathname, search } = req.nextUrl;

  if (isUnder(pathname, "/api")) {
    return NextResponse.json(
      { message: "Unauthorized", error: "Unauthorized" },
      { status: 401, ...NO_STORE },
    );
  }

  const url = new URL("/auth/signin", req.url);
  url.searchParams.set("callbackUrl", `${pathname}${search}`);
  return NextResponse.redirect(url, NO_STORE);
}

export default async function middleware(req) {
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

  if (isPublicPath(pathname)) return NextResponse.next();

  // getToken directly rather than next-auth's withAuth: withAuth waves through
  // every path that merely starts with "/api/auth" (e.g. a future /api/authors).
  if (!process.env.NEXTAUTH_SECRET && !process.env.AUTH_SECRET) {
    console.error("[middleware] NEXTAUTH_SECRET is not set: nobody can be recognised as signed in.");
  }
  const token = await getToken({ req });
  if (!token) return signInRequired(req);

  // Role-based access control for admin pages
  if (isUnder(pathname, "/admin") && !isAdmin(token)) {
    return NextResponse.redirect(new URL("/unauthorized", req.url), NO_STORE);
  }

  return NextResponse.next();
}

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
