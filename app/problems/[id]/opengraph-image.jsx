import { ImageResponse } from 'next/og';
import { BRAND, OG_SIZE, OgFrame, hostOf } from '@/app/components/seo/og';
import { SITE_URL, topCompanies } from '@/lib/seo';
import { getProblemSeo } from './seo-data';

export const alt = 'Coding problem on BroCode';
export const size = OG_SIZE;
export const contentType = 'image/png';

const DIFFICULTY = {
  EASY: { label: 'Easy', color: '#34d399', bg: 'rgba(16,185,129,0.15)', border: 'rgba(52,211,153,0.4)' },
  MEDIUM: { label: 'Medium', color: '#fbbf24', bg: 'rgba(245,158,11,0.15)', border: 'rgba(251,191,36,0.4)' },
  HARD: { label: 'Hard', color: '#fb7185', bg: 'rgba(244,63,94,0.15)', border: 'rgba(251,113,133,0.4)' },
};

const Pill = ({ children, color = BRAND.text, bg = 'rgba(255,255,255,0.06)', border = 'rgba(255,255,255,0.14)' }) => (
  <div style={{ display: 'flex', padding: '8px 18px', borderRadius: 999, fontSize: 24, color, background: bg, border: `1px solid ${border}` }}>
    {children}
  </div>
);

export default async function ProblemOgImage({ params }) {
  const problem = await getProblemSeo(params.id).catch(() => null);
  const title = problem?.title || 'Coding Problem';
  const diff = DIFFICULTY[problem?.difficulty] || DIFFICULTY.MEDIUM;
  const tags = (problem?.tags || []).slice(0, 4);
  const companies = topCompanies(problem?.companies, 3);
  const titleSize = title.length > 60 ? 56 : title.length > 36 ? 66 : 78;

  return new ImageResponse(
    (
      <OgFrame host={hostOf(SITE_URL)}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 26 }}>
          <div style={{ display: 'flex', gap: 12 }}>
            <Pill color={diff.color} bg={diff.bg} border={diff.border}>
              {diff.label}
            </Pill>
            {tags.map((t) => (
              <Pill key={t}>{t}</Pill>
            ))}
          </div>
          <div style={{ display: 'flex', fontSize: titleSize, fontWeight: 700, lineHeight: 1.08, letterSpacing: -2, maxWidth: 1050 }}>
            {title}
          </div>
          {companies.length > 0 && (
            <div style={{ display: 'flex', fontSize: 28, color: BRAND.muted }}>
              Asked at {companies.join(' · ')}
            </div>
          )}
        </div>
      </OgFrame>
    ),
    size,
  );
}
