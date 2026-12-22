'use client';

import { useEffect, useRef } from 'react';

// Call sound, shared by the playground and the boards.

export function RemoteAudio({ stream, onBlocked }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!ref.current) return;
    ref.current.srcObject = stream;
    // Browsers (Safari especially) can refuse to start audio without a tap.
    // Report it instead of failing silently, so we can ask for one.
    ref.current.play().catch((err) => err?.name === 'NotAllowedError' && onBlocked?.());
  }, [stream, onBlocked]);
  return <audio ref={ref} autoPlay playsInline data-pg-remote-audio="" />;
}

export function unlockRemoteAudio() {
  document.querySelectorAll('audio[data-pg-remote-audio]').forEach((a) => a.play().catch(() => {}));
}

/** Short two-tone ring, built with WebAudio so there is no asset to load. */
export function playRing() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const t0 = ctx.currentTime;
    [[0, 660], [0.18, 880], [0.75, 660], [0.93, 880]].forEach(([d, f]) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + d);
      g.gain.exponentialRampToValueAtTime(0.12, t0 + d + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.3);
      o.connect(g).connect(ctx.destination);
      o.start(t0 + d);
      o.stop(t0 + d + 0.32);
    });
    setTimeout(() => ctx.close().catch(() => {}), 1600);
  } catch {
    // No audio (autoplay blocked, old browser) — the popup still shows.
  }
}
