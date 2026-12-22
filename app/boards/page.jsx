import BoardsHome from './BoardsHome';
import { privatePage } from '@/lib/seo';

export const metadata = privatePage('Collaborative whiteboards');

export default function BoardsPage() {
  return <BoardsHome />;
}
