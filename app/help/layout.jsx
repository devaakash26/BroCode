import { privatePage } from '@/lib/seo';

// The help form only renders for signed-in users (signed-out visitors, crawlers
// included, are sent to sign in), so it stays out of search results.
export const metadata = privatePage(
  'Help & Support',
  'Questions about BroCode? Ask the team about problems, the code judge, groups, challenges or your account.',
);

export default function HelpLayout({ children }) {
  return children;
}
