import PlaygroundHome from './client-page';
import { pageMetadata } from '@/lib/seo';

export const metadata = pageMetadata({ title: 'Live Coding Playground – Code Together in Real Time', description: 'Start a live coding room, invite friends and write, run and debug code together in C++, Java, Python, JavaScript or C, with voice chat and shared problems.', path: '/playground' });

export default function PlaygroundPage() {
  return <PlaygroundHome />;
}
