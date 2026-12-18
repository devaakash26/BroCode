import { Suspense } from 'react';
import BoardApp from '@/app/components/boards/BoardApp';
import { privatePage } from '@/lib/seo';

export const metadata = privatePage('Mirro board');

export default function BoardPage({ params }) {
  return (
    <Suspense fallback={null}>
      <BoardApp boardId={params.boardId} />
    </Suspense>
  );
}
