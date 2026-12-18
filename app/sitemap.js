import { prisma } from '@/app/lib/db';
import { INDEXABLE_PROBLEM_WHERE, SITE_URL, problemPath } from '@/lib/seo';

export const revalidate = 3600; // regenerate at most hourly

export default async function sitemap() {
  let problems = [];
  try {
    problems = await prisma.problem.findMany({
      where: INDEXABLE_PROBLEM_WHERE,
      select: { id: true, title: true, updatedAt: true, isFeatured: true },
      orderBy: { createdAt: 'asc' },
    });
  } catch (err) {
    // Never fail the whole sitemap because the DB blinked: ship the static part.
    console.error('[sitemap] could not load problems:', err.message);
  }

  const latestProblemUpdate = problems.reduce((max, p) => (p.updatedAt > max ? p.updatedAt : max), new Date(0));

  return [
    { url: SITE_URL, changeFrequency: 'weekly', priority: 1 },
    {
      url: `${SITE_URL}/problems`,
      ...(problems.length ? { lastModified: latestProblemUpdate } : {}),
      changeFrequency: 'daily',
      priority: 0.9,
    },
    { url: `${SITE_URL}/leaderboard`, changeFrequency: 'daily', priority: 0.6 },
    { url: `${SITE_URL}/playground`, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${SITE_URL}/auth/signup`, changeFrequency: 'yearly', priority: 0.4 },
    ...problems.map((p) => ({
      url: `${SITE_URL}${problemPath(p)}`,
      lastModified: p.updatedAt,
      changeFrequency: 'monthly',
      priority: p.isFeatured ? 0.8 : 0.7,
    })),
  ];
}
