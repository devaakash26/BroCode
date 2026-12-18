import { SITE_URL } from '@/lib/seo';

// Signed-in-only areas are also marked noindex in their metadata; listing them
// here just stops crawlers spending their budget on login redirects.
export default function robots() {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: [
          '/api/',
          '/admin',
          '/dashboard',
          '/profile',
          '/submissions',
          '/notifications',
          '/groups',
          '/challenges',
          '/playground/',
          '/problems/*/challenge',
          '/auth/accept-invitation',
          '/auth/forgot-password',
          '/auth/reset-password',
          '/auth/verification-required',
          '/auth/verify-email',
          '/maintenance',
          '/unauthorized',
        ],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
