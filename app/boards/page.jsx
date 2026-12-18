import BoardsHome from './BoardsHome';
import { privatePage } from '@/lib/seo';

export const metadata = privatePage('Mirro: collaborative whiteboards');

export default function BoardsPage() {
  return <BoardsHome />;
}
