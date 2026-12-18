'use client';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/*
 * Confetti + flowers bursting out of the screen corners when every test
 * passes. Pure canvas, no dependency. Re-fires whenever `fireKey` changes;
 * `big` (an accepted submission) adds a second volley and a shower from the
 * top corners. Skipped entirely for users who prefer reduced motion.
 */

const COLORS = ['#22c55e', '#10b981', '#6366f1', '#a855f7', '#f59e0b', '#ec4899', '#38bdf8', '#facc15'];
const EMOJI = ['🌸', '🌼', '🌺', '🌷', '✨', '🎉', '⭐'];

const rand = (min, max) => min + Math.random() * (max - min);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

function particle(x, y, angleDeg, speed) {
  const roll = Math.random();
  const kind = roll < 0.22 ? 'emoji' : roll < 0.37 ? 'circle' : 'rect';
  const a = (angleDeg * Math.PI) / 180;
  return {
    kind,
    x,
    y,
    vx: Math.cos(a) * speed,
    vy: Math.sin(a) * speed,
    gravity: kind === 'emoji' ? 0.22 : 0.32,
    drag: kind === 'emoji' ? 0.978 : 0.986,
    rot: rand(0, Math.PI * 2),
    vrot: rand(-0.25, 0.25),
    tilt: rand(0, Math.PI * 2),
    vtilt: rand(0.08, 0.2),
    w: rand(7, 12),
    h: rand(4, 7),
    size: rand(18, 28),
    color: pick(COLORS),
    emoji: pick(EMOJI),
    life: 0,
    maxLife: rand(150, 230),
  };
}

// A cone of particles from one corner. `dir` 1 = shoots right, -1 = shoots left.
function cannon(list, x, y, dir, count, scale, down = false) {
  for (let i = 0; i < count; i++) {
    const spread = down ? rand(20, 70) : rand(-82, -38);
    const angle = dir === 1 ? spread : 180 - spread;
    list.push(particle(x, y, angle, rand(down ? 4 : 13, down ? 10 : 25) * scale));
  }
}

export default function Celebration({ fireKey, big = false }) {
  const canvasRef = useRef(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!fireKey || !mounted) return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const W = () => window.innerWidth;
    const H = () => window.innerHeight;
    const scale = Math.max(0.7, Math.min(1.3, H() / 900));
    const particles = [];
    let pendingVolleys = big ? 1 : 0;

    cannon(particles, 0, H(), 1, big ? 110 : 80, scale);
    cannon(particles, W(), H(), -1, big ? 110 : 80, scale);
    const volley = big
      ? setTimeout(() => {
          cannon(particles, 0, H(), 1, 70, scale * 0.9);
          cannon(particles, W(), H(), -1, 70, scale * 0.9);
          cannon(particles, 0, 0, 1, 45, scale, true);
          cannon(particles, W(), 0, -1, 45, scale, true);
          pendingVolleys = 0;
        }, 450)
      : null;

    let raf;
    const frame = () => {
      ctx.clearRect(0, 0, W(), H());
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life++;
        p.vx *= p.drag;
        p.vy = p.vy * p.drag + p.gravity;
        p.x += p.vx + Math.sin(p.tilt) * 0.6;
        p.y += p.vy;
        p.rot += p.vrot;
        p.tilt += p.vtilt;
        if (p.life > p.maxLife || p.y > H() + 60) {
          particles.splice(i, 1);
          continue;
        }
        const remaining = 1 - p.life / p.maxLife;
        ctx.globalAlpha = remaining < 0.3 ? remaining / 0.3 : 1;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        if (p.kind === 'emoji') {
          ctx.font = `${p.size}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(p.emoji, 0, 0);
        } else {
          ctx.fillStyle = p.color;
          ctx.scale(1, Math.cos(p.tilt)); // flip as it tumbles
          if (p.kind === 'circle') {
            ctx.beginPath();
            ctx.arc(0, 0, p.h * 0.7, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          }
        }
        ctx.restore();
      }
      ctx.globalAlpha = 1;
      if (particles.length || pendingVolleys) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(volley);
      window.removeEventListener('resize', resize);
      ctx.clearRect(0, 0, W(), H());
    };
  }, [fireKey, big, mounted]);

  if (!mounted) return null;
  return createPortal(
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 w-screen h-screen pointer-events-none"
      style={{ zIndex: 9999 }}
    />,
    document.body,
  );
}
