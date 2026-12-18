import SignInForm from '@/app/components/auth/signin-form';
import InteractiveBackground from '@/app/components/auth/interactive-background';
import { pageMetadata } from '@/lib/seo';

export const metadata = pageMetadata({ title: 'Sign In', description: 'Sign in to BroCode to keep practicing DSA problems, track your submissions and join coding challenges.', path: '/auth/signin' });

export default function SignInPage() {
  return (
    <div className="min-h-screen relative">
      <InteractiveBackground>
        <div className="min-h-screen flex items-center justify-center p-8">
          <div className="w-full max-w-md">
            <SignInForm />
          </div>
        </div>
      </InteractiveBackground>
    </div>
  );
}

