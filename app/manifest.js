import { DEFAULT_DESCRIPTION, DEFAULT_TITLE, SITE_NAME } from '@/lib/seo';

export default function manifest() {
  return {
    name: DEFAULT_TITLE,
    short_name: SITE_NAME,
    description: DEFAULT_DESCRIPTION,
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#0b0f17',
    theme_color: '#4f46e5',
    lang: 'en',
    categories: ['education', 'developer', 'productivity'],
    icons: [
      { src: '/icon/192', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon/512', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon/512', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Problems', url: '/problems', description: 'Browse DSA practice problems' },
      { name: 'Live Playground', url: '/playground', description: 'Code together in real time' },
      { name: 'Leaderboard', url: '/leaderboard', description: 'See the global rankings' },
    ],
  };
}
