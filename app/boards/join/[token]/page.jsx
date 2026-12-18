'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { Loader2 } from 'lucide-react';

export default function JoinBoardPage({ params }) {
  const router = useRouter();
  const { status } = useSession();
  const [error, setError] = useState(null);

  useEffect(() => {
    if (status === 'loading') return;
    if (status === 'unauthenticated') {
      router.replace(`/auth/signin?callbackUrl=${encodeURIComponent(`/boards/join/${params.token}`)}`);
      return;
    }
    (async () => {
      const res = await fetch(`/api/boards/join/${params.token}`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error || 'This link is not valid.');
      else router.replace(`/boards/${data.boardId}`);
    })();
  }, [status, params.token, router]);

  return (
    <div className="min-h-[60vh] grid place-items-center p-6">
      {error ? (
        <div className="text-center">
          <h1 className="text-lg font-semibold">Can't open this board</h1>
          <p className="mt-1 text-sm text-gray-500">{error}</p>
        </div>
      ) : (
        <div className="flex items-center gap-2 text-sm text-gray-500">
          <Loader2 className="w-4 h-4 animate-spin" /> Joining board…
        </div>
      )}
    </div>
  );
}
