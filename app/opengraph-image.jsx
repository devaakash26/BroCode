import { ImageResponse } from 'next/og';
import { BRAND, OG_SIZE, OgFrame, hostOf } from '@/app/components/seo/og';
import { SITE_URL } from '@/lib/seo';

export const alt = 'BroCode – Practice DSA problems and ace coding interviews';
export const size = OG_SIZE;
export const contentType = 'image/png';

const FEATURES = ['500+ DSA problems', 'In-browser judge', 'Live coding rooms', 'Leaderboards'];

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <OgFrame host={hostOf(SITE_URL)}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          <div style={{ display: 'flex', flexDirection: 'column', fontSize: 72, fontWeight: 700, lineHeight: 1.05, letterSpacing: -2 }}>
            <div style={{ display: 'flex' }}>Practice DSA.</div>
            <div style={{ display: 'flex', color: '#a5b4fc' }}>Ace your coding interviews.</div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
            {FEATURES.map((f) => (
              <div
                key={f}
                style={{
                  display: 'flex',
                  padding: '10px 20px',
                  borderRadius: 999,
                  fontSize: 26,
                  color: BRAND.text,
                  background: 'rgba(255,255,255,0.06)',
                  border: '1px solid rgba(255,255,255,0.14)',
                }}
              >
                {f}
              </div>
            ))}
          </div>
        </div>
      </OgFrame>
    ),
    size,
  );
}
