import { Inter } from 'next/font/google';
import './globals.css';
import Providers from './providers';
import ClientLayout from './client-layout';
import { Analytics } from "@vercel/analytics/next"
import { SpeedInsights } from "@vercel/speed-insights/next"
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/lib/auth';
import { getMaintenanceConfig, getActiveMaintenance, isMaintenanceActive } from '@/app/lib/maintenance';
import MaintenancePage from '@/app/maintenance/page';

import { DEFAULT_DESCRIPTION, DEFAULT_KEYWORDS, DEFAULT_TITLE, SITE_NAME, SITE_URL } from '@/lib/seo';

const inter = Inter({ subsets: ['latin'], display: 'swap' });

export const metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: DEFAULT_TITLE,
    template: `%s | ${SITE_NAME}`,
  },
  description: DEFAULT_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: DEFAULT_KEYWORDS,
  authors: [{ name: SITE_NAME, url: SITE_URL }],
  creator: SITE_NAME,
  publisher: SITE_NAME,
  category: 'education',
  referrer: 'origin-when-cross-origin',
  formatDetection: { telephone: false, email: false, address: false },
  openGraph: {
    type: 'website',
    siteName: SITE_NAME,
    locale: 'en_US',
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
  },
  twitter: {
    card: 'summary_large_image',
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    ...(process.env.NEXT_PUBLIC_TWITTER_HANDLE ? { site: process.env.NEXT_PUBLIC_TWITTER_HANDLE } : {}),
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-image-preview': 'large',
      'max-snippet': -1,
      'max-video-preview': -1,
    },
  },
  verification: {
    ...(process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION ? { google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION } : {}),
    ...(process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION ? { other: { 'msvalidate.01': process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION } } : {}),
  },
  appleWebApp: { capable: true, title: SITE_NAME, statusBarStyle: 'black-translucent' },
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#ffffff' },
    { media: '(prefers-color-scheme: dark)', color: '#0b0f17' },
  ],
};

export default async function RootLayout({ children }) {
  let maintenanceActive = false;
  let activeMaintenance = null;

  try {
    const config = await getMaintenanceConfig();
    maintenanceActive = isMaintenanceActive(config);
    if (maintenanceActive) {
      activeMaintenance = getActiveMaintenance(config);
    }
  } catch {
    // If DB is unreachable, don't block the page
  }

  // Check if the current user is an admin (admins bypass maintenance)
  let isAdmin = false;
  if (maintenanceActive) {
    try {
      const session = await getServerSession(authOptions);
      isAdmin = session?.user?.role === 'PLATFORM_ADMIN';
    } catch {
      // If session check fails, fall through to maintenance page
    }
  }

  if (maintenanceActive && !isAdmin) {
    return (
      <html lang="en" suppressHydrationWarning>
        <body className={inter.className}>
          <MaintenancePage maintenance={activeMaintenance} />
        </body>
      </html>
    );
  }

  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${inter.className} min-h-screen flex flex-col bg-background text-foreground`}>
        <Providers>
          <ClientLayout>{children}
            <Analytics />
            <SpeedInsights/>
          </ClientLayout>
        </Providers>
      </body>
    </html>
  );
} 
