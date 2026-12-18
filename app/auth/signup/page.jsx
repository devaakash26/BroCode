import SignUpForm from '@/app/components/auth/signup-form';
import InteractiveBackground from '@/app/components/auth/interactive-background';
import { pageMetadata } from '@/lib/seo';

export const metadata = pageMetadata({ title: 'Create a Free Account', description: 'Join BroCode for free: practice 500+ DSA problems, code live with friends, compete in group challenges and climb the leaderboard.', path: '/auth/signup' });

export default function SignUpPage() {
  return (
    <div className="min-h-screen relative">
      <InteractiveBackground>
        <div className="min-h-screen flex items-center justify-center p-8">
          <div className="w-full max-w-md">
            <SignUpForm />
          </div>
        </div>
      </InteractiveBackground>
    </div>
  );
} 
