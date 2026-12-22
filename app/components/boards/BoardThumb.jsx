'use client';

import { useEffect, useRef, useState } from 'react';
import { contentBounds, drawGrid, drawObject, paintOrder } from './render';

const cache = new Map(); // "<id>:<last change>" -> objects

function paint(canvas, objects) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#f4f4f3';
  ctx.fillRect(0, 0, width, height);
  const byId = new Map(objects.map((o) => [o.id, o]));
  const b = contentBounds(objects, byId);
  const pad = 22;
  const z = b ? Math.min(0.7, (width - pad * 2) / Math.max(1, b.w), (height - pad * 2) / Math.max(1, b.h)) : 1;
  const ox = b ? (width - b.w * z) / 2 - b.x * z : 0;
  const oy = b ? (height - b.h * z) / 2 - b.y * z : 0;
  drawGrid(ctx, { ox, oy, z: b ? z : 1, width, height });
  if (!b) return;
  ctx.translate(ox, oy);
  ctx.scale(z, z);
  // `z` keeps labels and arrows readable when zoomed out; on a card that would
  // make them overlap, so draw them at their normal size.
  for (const o of paintOrder(objects)) drawObject(ctx, o, { z: Math.max(z, 0.7), byId, editingId: null, shadows: true });
}

/** A small picture of what is really on the board. Loads when scrolled near. */
export default function BoardThumb({ id, version, className = '' }) {
  const key = `${id}:${version}`;
  const ref = useRef(null);
  const [objects, setObjects] = useState(() => cache.get(key) || null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (cache.has(key)) {
      setObjects(cache.get(key));
      return undefined;
    }
    let stop = false;
    const io = new IntersectionObserver(
      async ([e]) => {
        if (!e.isIntersecting) return;
        io.disconnect();
        try {
          const res = await fetch(`/api/boards/${id}/preview`);
          if (!res.ok) throw new Error(String(res.status));
          const data = await res.json();
          cache.set(key, data.objects);
          if (!stop) setObjects(data.objects);
        } catch {
          if (!stop) setFailed(true);
        }
      },
      { rootMargin: '300px' },
    );
    io.observe(ref.current);
    return () => {
      stop = true;
      io.disconnect();
    };
  }, [id, key]);

  useEffect(() => {
    const canvas = ref.current;
    const draw = () => paint(canvas, objects || []);
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [objects]);

  const note = failed ? 'Preview unavailable' : objects?.length === 0 ? 'Empty board' : null;
  return (
    <div className={`relative bg-[#f4f4f3] ${className}`} data-testid="board-thumb" data-count={objects?.length}>
      <canvas ref={ref} className="absolute inset-0 h-full w-full" aria-hidden="true" />
      {note && <span className="absolute inset-0 grid place-items-center text-xs font-medium text-neutral-500">{note}</span>}
    </div>
  );
}
