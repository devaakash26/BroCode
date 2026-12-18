/*
 * Building blocks for next/og images (icons, Open Graph cards). Satori only
 * understands inline styles and needs display:flex on any multi-child div.
 */

export const OG_SIZE = { width: 1200, height: 630 };
export const BRAND = {
  bg: '#0b0f17',
  indigo: '#6366f1',
  violet: '#8b5cf6',
  emerald: '#10b981',
  text: '#f8fafc',
  muted: '#94a3b8',
};

/** The BroCode mark: a gradient tile with a bold "B" and an "accepted" dot. */
export function BrandMark({ size }) {
  const radius = Math.round(size * 0.24);
  const dot = Math.max(4, Math.round(size * 0.2));
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        background: `linear-gradient(135deg, ${BRAND.indigo} 0%, ${BRAND.violet} 100%)`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        color: '#ffffff',
        fontSize: Math.round(size * 0.66),
        fontWeight: 700,
        lineHeight: 1,
      }}
    >
      B
      <div
        style={{
          position: 'absolute',
          right: Math.round(size * 0.12),
          bottom: Math.round(size * 0.12),
          width: dot,
          height: dot,
          borderRadius: dot,
          background: BRAND.emerald,
          border: `${Math.max(1, Math.round(size * 0.035))}px solid #ffffff`,
        }}
      />
    </div>
  );
}

/** Dark card with soft brand glows; children go in a padded column. */
export function OgFrame({ children, host }) {
  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '64px 72px',
        background: BRAND.bg,
        backgroundImage:
          'radial-gradient(circle at 12% 0%, rgba(99,102,241,0.35), transparent 45%), radial-gradient(circle at 100% 100%, rgba(16,185,129,0.22), transparent 45%)',
        color: BRAND.text,
        fontFamily: 'sans-serif',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
        <BrandMark size={64} />
        <div style={{ display: 'flex', fontSize: 40, fontWeight: 700, letterSpacing: -1 }}>BroCode</div>
      </div>
      {children}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 26, color: BRAND.muted }}>
        <div style={{ display: 'flex' }}>{host}</div>
        <div style={{ display: 'flex', color: BRAND.text }}>Solve free →</div>
      </div>
    </div>
  );
}

export const hostOf = (url) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};
