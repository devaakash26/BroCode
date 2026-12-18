import { privatePage } from '@/lib/seo';

export const metadata = privatePage('Forgot Password', 'Reset your BroCode password.');
 
export default function ForgotPasswordLayout({ children }) {
  return children;
} 
