/*
 * Site-wide SEO helpers: canonical URLs, problem slugs, page metadata and
 * schema.org JSON-LD builders. No server-only imports, so client components
 * can use problemPath() for links too.
 */

export const SITE_URL = (process.env.NEXT_PUBLIC_APP_URL || 'https://brocode-ai.vercel.app').replace(/\/+$/, '');
export const SITE_NAME = 'BroCode';
export const SITE_TAGLINE = 'Practice DSA Problems & Ace Coding Interviews';
export const DEFAULT_TITLE = `${SITE_NAME} – ${SITE_TAGLINE}`;
// Kept under ~155 characters so Google shows it without truncation.
export const DEFAULT_DESCRIPTION =
  'Practice 500+ DSA problems in C++, Java, Python & JavaScript with an instant code judge, live coding rooms, group challenges and leaderboards. Free.';
const DEFAULT_IMAGE = { url: '/opengraph-image', width: 1200, height: 630, alt: 'BroCode – Practice DSA problems and ace coding interviews' };
export const DEFAULT_KEYWORDS = [
  'DSA practice',
  'data structures and algorithms',
  'coding interview preparation',
  'coding problems',
  'competitive programming',
  'LeetCode alternative',
  'online code judge',
  'online compiler',
  'C++ practice problems',
  'Java coding problems',
  'Python coding problems',
  'FAANG interview questions',
  'placement preparation',
];

export const absoluteUrl = (path = '/') => `${SITE_URL}${path.startsWith('/') ? path : `/${path}`}`;

// ── Problem URLs: /problems/<title-slug>-<id> ────────────────────────────────
// The id (a cuid: no hyphens) is always the last hyphen-separated part, so the
// slug is cosmetic: a renamed problem's old URL still resolves and redirects.

export function slugify(text) {
  return String(text || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
}

export function problemPath({ id, title }) {
  const slug = slugify(title);
  return `/problems/${slug ? `${slug}-` : ''}${id}`;
}

export function parseProblemParam(param) {
  const value = decodeURIComponent(String(param || ''));
  return value.slice(value.lastIndexOf('-') + 1);
}

// Problems that belong in search results (group-only custom problems don't).
export const INDEXABLE_PROBLEM_WHERE = { isPublic: true, isCustom: false };

// ── Text helpers ─────────────────────────────────────────────────────────────

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

export function stripHtml(html) {
  return String(html || '')
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#?\w+);/g, (m, e) => ENTITIES[e] ?? (e.startsWith('#') ? String.fromCharCode(Number(e.slice(1))) : m))
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?)\]])/g, '$1')
    .replace(/([(\[])\s+/g, '$1')
    .trim();
}

export function excerpt(text, max = 155) {
  const clean = String(text || '').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max * 0.6))}…`;
}

const titleCase = (s) => (s ? s.charAt(0) + s.slice(1).toLowerCase() : s);

const WELL_KNOWN_COMPANIES = ['Google', 'Amazon', 'Meta', 'Microsoft', 'Apple', 'Netflix', 'Adobe', 'Uber', 'Bloomberg', 'Goldman Sachs', 'Flipkart', 'Atlassian'];
export const topCompanies = (companies = [], n = 3) => WELL_KNOWN_COMPANIES.filter((c) => companies.includes(c)).slice(0, n);

/** Statement only (no examples/constraints), as plain text, for meta descriptions. */
export function problemSummary(problem) {
  const statement = String(problem.description || '').split(/<h[1-6][^>]*>\s*(examples?|constraints)/i)[0];
  return stripHtml(statement);
}

export function problemDescription(problem) {
  const difficulty = titleCase(problem.difficulty);
  const lead = `${problem.title} (${difficulty}) – `;
  return excerpt(`${lead}${problemSummary(problem)}`, 158);
}

export function problemKeywords(problem) {
  const difficulty = titleCase(problem.difficulty);
  return [
    problem.title,
    `${problem.title} solution`,
    `${problem.title} ${difficulty}`,
    ...(problem.tags || []),
    ...topCompanies(problem.companies, 3).map((c) => `${c} interview question`),
    'DSA problem',
    'coding interview question',
  ];
}

// ── Metadata ─────────────────────────────────────────────────────────────────
// Next merges metadata shallowly per key, so every page gets a complete
// openGraph/twitter/alternates block from here instead of half-inheriting.

export function pageMetadata({ title, description = DEFAULT_DESCRIPTION, path, keywords, type = 'website', noIndex = false, absoluteTitle = false, image = DEFAULT_IMAGE, extra = {} }) {
  const fullTitle = absoluteTitle ? title : `${title} | ${SITE_NAME}`;
  return {
    title: absoluteTitle ? { absolute: title } : title,
    description,
    ...(keywords ? { keywords } : {}),
    ...(path ? { alternates: { canonical: path } } : {}),
    openGraph: {
      type,
      siteName: SITE_NAME,
      locale: 'en_US',
      title: fullTitle,
      description,
      ...(path ? { url: path } : {}),
      // Explicit images win over a segment's opengraph-image file, so pages
      // with their own card (problems) pass it in as `image`.
      images: [image],
      ...(extra.openGraph || {}),
    },
    twitter: { card: 'summary_large_image', title: fullTitle, description, images: [image.url] },
    ...(noIndex ? { robots: { index: false, follow: false, googleBot: { index: false, follow: false } } } : {}),
  };
}

/** For signed-in-only pages: titled, but kept out of search results. */
export const privatePage = (title, description) => pageMetadata({ title, description, noIndex: true });

// ── JSON-LD ──────────────────────────────────────────────────────────────────

const ORG_ID = `${SITE_URL}/#organization`;
const WEBSITE_ID = `${SITE_URL}/#website`;

const organizationRef = {
  '@type': 'Organization',
  '@id': ORG_ID,
  name: SITE_NAME,
  url: SITE_URL,
  logo: { '@type': 'ImageObject', url: absoluteUrl('/icon/512'), width: 512, height: 512 },
};

export function siteJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      organizationRef,
      {
        '@type': 'WebSite',
        '@id': WEBSITE_ID,
        url: SITE_URL,
        name: SITE_NAME,
        alternateName: ['BroCode DSA', 'BroCode Coding Platform'],
        description: DEFAULT_DESCRIPTION,
        inLanguage: 'en',
        publisher: { '@id': ORG_ID },
      },
      {
        '@type': 'WebApplication',
        name: SITE_NAME,
        url: SITE_URL,
        description: DEFAULT_DESCRIPTION,
        applicationCategory: 'EducationalApplication',
        applicationSubCategory: 'Coding practice',
        operatingSystem: 'Any (web browser)',
        browserRequirements: 'Requires JavaScript',
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        featureList: [
          'Data structures and algorithms practice problems',
          'In-browser code judge for C, C++, Java, Python and JavaScript',
          'Live collaborative coding playground',
          'Group coding challenges',
          'Global leaderboard',
          'AI code review and complexity analysis',
        ],
        publisher: { '@id': ORG_ID },
      },
    ],
  };
}

export function breadcrumbJsonLd(items) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      ...(item.path ? { item: absoluteUrl(item.path) } : {}),
    })),
  };
}

export function problemJsonLd(problem) {
  const url = absoluteUrl(problemPath(problem));
  const difficulty = titleCase(problem.difficulty);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'LearningResource',
        '@id': `${url}#problem`,
        name: problem.title,
        headline: problem.title,
        description: excerpt(problemSummary(problem), 300),
        url,
        image: `${url}/opengraph-image`,
        inLanguage: 'en',
        learningResourceType: 'Practice problem',
        educationalUse: 'Practice',
        interactivityType: 'active',
        educationalLevel: difficulty,
        teaches: problem.tags?.length ? problem.tags.join(', ') : 'Data structures and algorithms',
        keywords: problemKeywords(problem).join(', '),
        about: (problem.tags || []).map((t) => ({ '@type': 'Thing', name: t })),
        isAccessibleForFree: true,
        datePublished: problem.createdAt?.toISOString?.(),
        dateModified: problem.updatedAt?.toISOString?.(),
        provider: organizationRef,
        publisher: organizationRef,
        isPartOf: { '@type': 'CollectionPage', name: 'DSA Practice Problems', url: absoluteUrl('/problems') },
      },
      breadcrumbJsonLd([
        { name: 'Home', path: '/' },
        { name: 'Problems', path: '/problems' },
        { name: problem.title },
      ]),
    ],
  };
}

export function collectionJsonLd({ name, path, description, items }) {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        name,
        url: absoluteUrl(path),
        description,
        isPartOf: { '@id': WEBSITE_ID },
        ...(items
          ? {
              mainEntity: {
                '@type': 'ItemList',
                numberOfItems: items.length,
                itemListElement: items.slice(0, 100).map((p, i) => ({
                  '@type': 'ListItem',
                  position: i + 1,
                  url: absoluteUrl(problemPath(p)),
                  name: p.title,
                })),
              },
            }
          : {}),
      },
      breadcrumbJsonLd([{ name: 'Home', path: '/' }, { name }]),
    ],
  };
}

export function webPageJsonLd({ name, path, description }) {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebPage', name, url: absoluteUrl(path), description, isPartOf: { '@id': WEBSITE_ID } },
      breadcrumbJsonLd([{ name: 'Home', path: '/' }, { name }]),
    ],
  };
}
