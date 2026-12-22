'use client';

// Shared by the scripted demos on the playground and boards pages.
import { useEffect, useRef, useState } from 'react';
import { useMotionValue } from 'framer-motion';

export const clamp = (v) => Math.min(1, Math.max(0, v));
export const prog = (t, a, b) => clamp((t - a) / (b - a));
export const easeOut = (x) => 1 - Math.pow(1 - x, 3);
export const fmt = (ms) => {
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

/** Milliseconds into a looping replay, and a function to jump to a time. */
export function useClock(playing, duration) {
  const [t, setT] = useState(0);
  const tRef = useRef(0);
  useEffect(() => {
    if (!playing) return undefined;
    let raf;
    let last = performance.now();
    const tick = (now) => {
      // Cap the step so returning to a background tab doesn't skip a chapter.
      tRef.current = (tRef.current + Math.min(now - last, 64)) % duration;
      last = now;
      setT(tRef.current);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, duration]);
  const seek = (v) => {
    tRef.current = Math.max(0, Math.min(duration - 1, v));
    setT(tRef.current);
  };
  return [t, seek];
}

export function Waveform({ t, color, active }) {
  return (
    <span className="inline-flex items-center gap-[2px] h-3" aria-hidden>
      {[0, 1, 2, 3, 4].map((i) => {
        const h = active ? 3 + Math.abs(Math.sin(t / 140 + i * 1.7) * Math.cos(t / 330 + i)) * 9 : 2;
        return <span key={i} className="w-[2px] rounded-full transition-[height] duration-75" style={{ height: h, background: color }} />;
      })}
    </span>
  );
}

/**
 * 0 when `ref` enters at the bottom of the window, 1 once its top is `end` of
 * the way down. The site scrolls inside a panel, not the window, so this
 * listens for any scroll; framer's useScroll would stay at 0.
 */
export function useEnterProgress(ref, end = 0.35) {
  const progress = useMotionValue(0);
  useEffect(() => {
    const update = () => {
      if (!ref.current) return;
      const h = window.innerHeight;
      progress.set(clamp((h - ref.current.getBoundingClientRect().top) / (h * (1 - end))));
    };
    update();
    document.addEventListener('scroll', update, { capture: true, passive: true });
    window.addEventListener('resize', update);
    return () => {
      document.removeEventListener('scroll', update, { capture: true });
      window.removeEventListener('resize', update);
    };
  }, [ref, end, progress]);
  return progress;
}
