import PlaygroundRoom from '@/app/components/playground/PlaygroundRoom';
import { privatePage } from '@/lib/seo';

export const metadata = privatePage('Live Playground Room');

export default function PlaygroundRoomPage({ params }) {
  return <PlaygroundRoom roomId={params.roomId} />;
}
