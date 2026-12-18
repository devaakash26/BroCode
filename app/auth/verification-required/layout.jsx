import { privatePage } from '@/lib/seo';

export const metadata = privatePage('Verify Your Email', 'Please verify your email to continue using BroCode.');
 
export default function VerificationRequiredLayout({ children }) {
  return children;
} 
