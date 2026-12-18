import { privatePage } from '@/lib/seo';

// Signed-in-only section: keep every route under it out of search results.
export const metadata = privatePage('My Submissions');

export default function Layout({ children }) {
  return children;
}
