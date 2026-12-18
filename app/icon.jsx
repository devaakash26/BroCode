import { ImageResponse } from 'next/og';
import { BrandMark } from '@/app/components/seo/og';

// /icon/32 for browser tabs, /icon/192 and /icon/512 for the web manifest and
// the Organization logo in structured data.
const SIZES = [32, 192, 512];

export function generateImageMetadata() {
  return SIZES.map((s) => ({ id: String(s), size: { width: s, height: s }, contentType: 'image/png' }));
}

export default function Icon({ id }) {
  const size = SIZES.includes(Number(id)) ? Number(id) : 32;
  return new ImageResponse(<BrandMark size={size} />, { width: size, height: size });
}
