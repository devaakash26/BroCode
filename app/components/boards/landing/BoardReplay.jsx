'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Check, Loader2, Mic, MousePointer2, Pause, PhoneOff, Play, Share2, Shapes, Sparkles, StickyNote, Video } from 'lucide-react';
import { clamp, easeOut, fmt, prog, useClock, Waveform } from '@/app/components/playground/landing/replay';
import Glass, { BrandTile } from '../Glass';
import { drawGrid, drawObject, paintOrder } from '../render';
import { TOOL } from '../tools';

/*
 * A scripted demo of a board. One clock `t` (ms) drives it, so it can pause,
 * seek and loop like a video. The board itself is painted by the same renderer
 * as real boards.
 */

const W = 1280;
const H = 720;
const DURATION = 28000;

const PEOPLE = {
  you: { name: 'You', short: 'A', color: '#ea580c' },
  riya: { name: 'Riya', short: 'R', color: '#db2777' },
  sam: { name: 'Sam', short: 'S', color: '#059669' },
};

const CHAPTERS = [
  { key: 'notes', start: 0, end: 7000, icon: StickyNote, title: 'Throw ideas down', text: 'Everyone adds notes at once. You see each cursor move.' },
  { key: 'group', start: 7000, end: 13500, icon: Sparkles, title: 'Let AI sort them', text: 'It reads the notes and puts them into named groups.' },
  { key: 'diagram', start: 13500, end: 21000, icon: Shapes, title: 'Ask for a diagram', text: 'Describe a flow and AI draws it with real, editable shapes.' },
  { key: 'talk', start: 21000, end: DURATION, icon: Video, title: 'Talk it through', text: 'Start a call on the board and mark it up together.' },
];

const CAPTIONS = [
  { from: 900, to: 3400, who: 'riya', text: 'Put down everything that annoys people at checkout.' },
  { from: 3700, to: 6600, who: 'sam', text: 'Payments are the big one for me.' },
  { from: 11300, to: 13200, who: 'you', text: 'Nice, three clear themes.' },
  { from: 18900, to: 20800, who: 'riya', text: 'That is the flow. Every box can still be moved.' },
  { from: 21800, to: 24400, who: 'sam', text: 'This part worries me, right here.' },
  { from: 24900, to: 27400, who: 'riya', text: 'Agreed. Let us cap the retries.' },
];

// ── The script ───────────────────────────────────────────────────────────────

const NOTE = 172;
const NOTES = [
  { who: 'riya', text: 'Checkout takes five steps', color: '#fde68a', from: [180, 130], to: [168, 172] },
  { who: 'sam', text: 'Cards fail on slow networks', color: '#fbcfe8', from: [440, 330], to: [438, 172] },
  { who: 'riya', text: 'Show the delivery date early', color: '#bfdbfe', from: [600, 110], to: [708, 172] },
  { who: 'sam', text: 'Retry failed payments', color: '#fde68a', from: [820, 350], to: [438, 360] },
  { who: 'riya', text: 'Reviews next to Buy', color: '#bbf7d0', from: [1000, 130], to: [708, 360] },
  { who: 'sam', text: 'Guests cannot save a cart', color: '#fbcfe8', from: [190, 400], to: [168, 360] },
];
const noteAt = (i) => 500 + i * 950;
const GROUPS = ['Faster checkout', 'Reliable payments', 'More trust'];
const GROUP_AT = 10100;

const FAR = 1500; // the diagram sits this far to the right of the notes
const at = (x) => FAR + x;
const DIAGRAM = [
  { id: 'cart', type: 'rect', x: at(125), y: 270, w: 150, h: 90, text: 'Cart', color: '#dbeafe' },
  { id: 'api', type: 'rect', x: at(345), y: 270, w: 170, h: 90, text: 'Checkout API', color: '#ffffff' },
  { id: 'e1', type: 'connector', from: 'cart', to: 'api', route: 'elbow' },
  { id: 'ok', type: 'diamond', x: at(585), y: 245, w: 170, h: 140, text: 'Paid?', color: '#fde68a' },
  { id: 'e2', type: 'connector', from: 'api', to: 'ok', route: 'elbow' },
  { id: 'done', type: 'rect', x: at(835), y: 270, w: 170, h: 90, text: 'Order placed', color: '#bbf7d0' },
  { id: 'e3', type: 'connector', from: 'ok', to: 'done', route: 'elbow', text: 'yes' },
  { id: 'retry', type: 'cylinder', x: at(590), y: 475, w: 160, h: 115, text: 'Retry queue', color: '#fbcfe8' },
  { id: 'e4', type: 'connector', from: 'ok', to: 'retry', route: 'elbow', text: 'no' },
  { id: 'db', type: 'cylinder', x: at(840), y: 475, w: 160, h: 115, text: 'Orders', color: '#e0e7ff' },
  { id: 'e5', type: 'connector', from: 'done', to: 'db', route: 'elbow' },
  { id: 'e6', type: 'connector', from: 'retry', to: 'api', dash: true },
].map((o, i) => ({ x: 0, y: 0, w: 0, h: 0, text: '', z: 20 + i, ...o }));
const DRAW_AT = 16500;
const DRAW_GAP = 190;

// Sam's pen: a loose ring around the retry queue.
const RING = Array.from({ length: 49 }, (_, i) => {
  const a = -2.2 + (i / 48) * Math.PI * 2.12;
  const wob = 1 + Math.sin(i * 0.7) * 0.025 + (i / 48) * 0.05;
  return [0.5 + Math.cos(a) * 0.45 * wob, 0.5 + Math.sin(a) * 0.45 * wob];
});
const RING_BOX = { x: at(550), y: 440, w: 240, h: 185 };
const ringAt = (p) => RING[Math.min(RING.length - 1, Math.round(p * (RING.length - 1)))];

const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const mix = (a, b, p) => a + (b - a) * p;
const typed = (text, p) => text.slice(0, Math.round(text.length * p));
const camera = (t) => FAR * ease(prog(t, 13500, 14700));

/** Everything on the board at time t, each with how far it has popped in (0..1). */
function sceneAt(t) {
  const out = [];
  const add = (o, pop = 1) => pop > 0 && out.push({ o, pop });
  if (t < 14800) {
    GROUPS.forEach((text, i) => {
      const x = 135 + i * 270;
      add({ id: `g${i}`, type: 'frame', x, y: 145, w: 240, h: 415, text, color: '#fcfcfb', z: i }, prog(t, GROUP_AT + 500 + i * 160, GROUP_AT + 1000 + i * 160));
    });
    NOTES.forEach((n, i) => {
      const start = noteAt(i);
      const p = ease(prog(t, GROUP_AT + i * 90, GROUP_AT + 1000 + i * 90));
      add(
        {
          id: `n${i}`, type: 'sticky', w: NOTE, h: NOTE, color: n.color, z: 10 + i,
          x: mix(n.from[0], n.to[0], p), y: mix(n.from[1], n.to[1], p),
          text: typed(n.text, prog(t, start + 250, start + 1150)),
        },
        prog(t, start, start + 260),
      );
    });
  }
  if (t > 13500) {
    DIAGRAM.forEach((o, i) => add(o, prog(t, DRAW_AT + i * DRAW_GAP, DRAW_AT + i * DRAW_GAP + 320)));
    const ring = prog(t, 22300, 23900);
    if (ring > 0) add({ id: 'ring', type: 'pen', ...RING_BOX, z: 90, color: '#ea580c', stroke: 5, points: RING.slice(0, Math.max(2, Math.round(ring * RING.length))).flat() });
    add(
      { id: 'cap', type: 'sticky', x: at(330), y: 470, w: 160, h: 160, z: 91, color: '#fde68a', text: typed('Stop after 3 tries, then email', prog(t, 25200, 26500)) },
      prog(t, 24900, 25160),
    );
  }
  return out;
}

/** Pointer path: [time, x, y] stops in board coordinates. */
const PATHS = {
  riya: [
    [0, 60, 300],
    ...[0, 2, 4].flatMap((i) => [[noteAt(i), NOTES[i].from[0] + 126, NOTES[i].from[1] + 132], [noteAt(i) + 1200, NOTES[i].from[0] + 150, NOTES[i].from[1] + 150]]),
    [9000, 900, 480], [13400, 860, 600], [14700, at(700), 640], [20000, at(700), 420], [23800, at(300), 640], [24900, at(455), 598], [27000, at(480), 640],
  ],
  sam: [
    [0, 700, 660],
    ...[1, 3, 5].flatMap((i) => [[noteAt(i), NOTES[i].from[0] + 126, NOTES[i].from[1] + 132], [noteAt(i) + 1200, NOTES[i].from[0] + 150, NOTES[i].from[1] + 150]]),
    [9000, 330, 620], [13400, 420, 620], [14700, at(900), 200], [20500, at(860), 420], [22200, RING_BOX.x + ringAt(0)[0] * 240, RING_BOX.y + ringAt(0)[1] * 185],
  ],
};
function pointerAt(who, t) {
  if (who === 'sam' && t > 22200) {
    const [x, y] = ringAt(prog(t, 22300, 23900));
    return { x: RING_BOX.x + x * RING_BOX.w, y: RING_BOX.y + y * RING_BOX.h };
  }
  const path = PATHS[who];
  let i = 0;
  while (i < path.length - 1 && path[i + 1][0] <= t) i++;
  const a = path[i];
  const b = path[i + 1] || a;
  const p = b === a ? 0 : ease(clamp((t - Math.max(a[0], b[0] - 700)) / Math.min(700, b[0] - a[0])));
  return { x: mix(a[1], b[1], p), y: mix(a[2], b[2], p) };
}

// ── Pieces ───────────────────────────────────────────────────────────────────

function Canvas({ t, scale }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const canvas = ref.current;
    const k = Math.max(0.5, scale) * Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(W * k);
    const h = Math.round(H * k);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    const cam = camera(t);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.fillStyle = '#f4f4f3';
    ctx.fillRect(0, 0, W, H);
    drawGrid(ctx, { ox: -cam, oy: 0, z: 1, width: W, height: H });
    const scene = sceneAt(t);
    const pops = new Map(scene.map((s) => [s.o.id, s.pop]));
    const byId = new Map(scene.map((s) => [s.o.id, s.o]));
    for (const o of paintOrder(scene.map((s) => s.o))) {
      const pop = pops.get(o.id);
      const c = o.type === 'connector' || o.type === 'pen' ? null : 0.8 + 0.2 * easeOut(pop);
      ctx.save();
      ctx.translate(-cam, 0);
      ctx.globalAlpha = pop;
      if (c) {
        ctx.translate(o.x + o.w / 2, o.y + o.h / 2);
        ctx.scale(c, c);
        ctx.translate(-o.x - o.w / 2, -o.y - o.h / 2);
      }
      drawObject(ctx, o, { z: 1, byId, editingId: null, shadows: true });
      ctx.restore();
    }
  }, [t, scale]);
  return <canvas ref={ref} className="absolute inset-0 h-full w-full" />;
}

function Pointer({ who, t }) {
  const p = PEOPLE[who];
  const { x, y } = pointerAt(who, t);
  return (
    <div className="absolute left-0 top-0 z-10" style={{ transform: `translate(${x - camera(t)}px, ${y}px)` }}>
      <MousePointer2 className="h-5 w-5 -translate-x-0.5 -translate-y-0.5" style={{ color: p.color, fill: p.color }} />
      <span className="absolute left-4 top-4 rounded-md px-2 py-0.5 text-xs font-semibold text-white" style={{ background: p.color }}>{p.name}</span>
    </div>
  );
}

const RAIL = ['select', 'pen', 'sticky', 'text', 'connector', 'frame'];
const TOOL_H = 48;
function Rail({ t }) {
  const active = t < 6600 ? 'sticky' : t > 22000 && t < 24400 ? 'pen' : t > 24700 ? 'sticky' : 'select';
  return (
    <Glass className="absolute left-5 top-1/2 z-20 flex -translate-y-1/2 flex-col rounded-[24px] p-1.5" style={{ position: 'absolute' }}>
      <motion.span className="liquid-drop" style={{ height: TOOL_H, top: 6 }} animate={{ y: RAIL.indexOf(active) * TOOL_H }} transition={{ type: 'spring', stiffness: 380, damping: 28 }} />
      {RAIL.map((id) => {
        const Icon = TOOL[id].icon;
        return <span key={id} className="relative z-[1] grid w-12 place-items-center" style={{ height: TOOL_H }}><Icon className="h-5 w-5" strokeWidth={1.9} /></span>;
      })}
    </Glass>
  );
}

function AiCard({ t }) {
  const grouping = t < 13500;
  const [from, to] = grouping ? [7300, 13000] : [14300, 17350];
  const ask = grouping ? 'Group these notes by theme' : 'Draw our checkout flow with a retry when payment fails';
  const steps = grouping ? ['Read 6 notes', 'Found 3 themes', 'Moved them into groups'] : ['Planned 6 shapes', 'Laid them out', 'Connected the steps'];
  const sent = from + 1500;
  const every = grouping ? 650 : 440;
  return (
    <AnimatePresence>
      {t >= from && t < to && (
        <motion.div key={ask} className="absolute right-5 top-[96px] z-20 w-[300px]" initial={{ x: 340 }} animate={{ x: 0 }} exit={{ x: 340 }} transition={{ type: 'spring', stiffness: 260, damping: 30 }}>
          <Glass deep className="rounded-[26px] p-5">
            <p className="flex items-center gap-2 text-sm font-semibold"><Sparkles className="h-4 w-4" /> AI facilitator</p>
            <p className="mt-4 min-h-[62px] rounded-2xl lg-fill px-4 py-3 text-sm leading-snug">
              {typed(ask, prog(t, from + 300, sent - 100))}
              {t < sent && <span className="ml-0.5 inline-block h-4 w-px animate-pulse bg-current align-middle" />}
            </p>
            <ul className="mt-4 space-y-2.5 text-sm">
              {steps.map((s, i) => {
                const start = sent + i * every;
                const done = t >= start + every;
                return (
                  <li key={s} className={`flex items-center gap-2.5 transition-opacity duration-300 ${t >= start ? '' : 'opacity-30'}`}>
                    {done ? <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400" strokeWidth={3} /> : t >= start ? <Loader2 className="h-4 w-4 animate-spin" /> : <span className="h-4 w-4 rounded-full border lg-bd" />}
                    {s}
                  </li>
                );
              })}
            </ul>
          </Glass>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function CallTiles({ t, speaker, playing }) {
  return (
    <AnimatePresence>
      {t >= 21200 && (
        <motion.div className="absolute right-5 top-[96px] z-20 w-[196px]" initial={{ x: 240 }} animate={{ x: 0 }} exit={{ x: 240 }} transition={{ type: 'spring', stiffness: 260, damping: 28 }}>
          <Glass className="space-y-2 rounded-[26px] p-2.5">
            {['riya', 'sam', 'you'].map((who) => {
              const p = PEOPLE[who];
              const on = speaker === who;
              return (
                <div key={who} className="relative h-[112px] overflow-hidden rounded-[18px] transition-shadow duration-200" style={{ background: `radial-gradient(circle at 50% 120%, ${p.color}, #1c1c1f 75%)`, boxShadow: on ? `0 0 0 2.5px ${p.color}` : 'none' }}>
                  <span className="absolute left-1/2 top-[44%] grid h-14 w-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full text-xl font-bold text-white" style={{ background: p.color }}>{p.short}</span>
                  <span className="absolute bottom-2 left-2 rounded-full bg-black/55 px-2 py-0.5 text-[11px] font-medium text-white">{p.name}</span>
                  <span className="absolute bottom-2.5 right-3"><Waveform t={t} color="#fff" active={on && playing} /></span>
                </div>
              );
            })}
          </Glass>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function TopBars({ t }) {
  const inCall = t >= 21000;
  return (
    <>
      <Glass className="flex h-14 items-center gap-3 rounded-full pl-3 pr-3" style={{ position: 'absolute', left: 20, top: 20, zIndex: 20 }}>
        <BrandTile />
        <span className="text-sm font-semibold">Checkout ideas</span>
        <span className="flex items-center gap-1.5 rounded-full lg-fill px-3 py-1 text-xs font-medium"><span className="h-2 w-2 rounded-full bg-emerald-500" /> Live</span>
      </Glass>
      <Glass className="flex h-14 items-center gap-2 rounded-full pl-4 pr-2" style={{ position: 'absolute', right: 20, top: 20, zIndex: 20 }}>
        <span className="mr-1 flex -space-x-2">
          {Object.values(PEOPLE).map((p) => <span key={p.name} className="grid h-8 w-8 place-items-center rounded-full text-xs font-bold text-white ring-2 ring-white dark:ring-neutral-700" style={{ background: p.color }}>{p.short}</span>)}
        </span>
        <span className={`grid h-9 w-9 place-items-center rounded-full ${inCall ? 'lg-fill' : ''}`}><Mic className="h-4 w-4" /></span>
        <span className={`grid h-9 w-9 place-items-center rounded-full ${inCall ? 'lg-fill' : ''}`}><Video className="h-4 w-4" /></span>
        {inCall && <span className="grid h-9 w-9 place-items-center rounded-full bg-rose-600 text-white"><PhoneOff className="h-4 w-4" /></span>}
        <span className="ml-1 flex h-10 items-center gap-2 rounded-full lg-on px-5 text-sm font-semibold"><Share2 className="h-4 w-4" /> Share</span>
      </Glass>
    </>
  );
}

// ── Player ───────────────────────────────────────────────────────────────────

export default function BoardReplay() {
  const reduce = useReducedMotion();
  const rootRef = useRef(null);
  const stageRef = useRef(null);
  const [playing, setPlaying] = useState(true);
  const [inView, setInView] = useState(false);
  const [scale, setScale] = useState(1);
  const [t, seek] = useClock(playing && inView, DURATION);

  // Reduced motion: hold on a finished frame until someone presses play.
  useEffect(() => {
    if (!reduce) return;
    setPlaying(false);
    seek(DURATION - 900);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduce]);

  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setInView(e.isIntersecting), { threshold: 0.2 });
    io.observe(stageRef.current);
    const ro = new ResizeObserver(([e]) => setScale(e.contentRect.width / W));
    ro.observe(stageRef.current);
    return () => {
      io.disconnect();
      ro.disconnect();
    };
  }, []);

  const idx = Math.max(0, CHAPTERS.findIndex((c) => t >= c.start && t < c.end));
  const caption = CAPTIONS.find((c) => t >= c.from && t < c.to);
  const stageStyle = useMemo(() => ({ width: W, height: H, transform: `scale(${scale})`, transformOrigin: '0 0' }), [scale]);

  return (
    <div ref={rootRef} data-testid="board-replay">
      <div className="overflow-hidden rounded-[22px] border border-black/10 bg-[#141416] shadow-lg sm:shadow-[0_50px_120px_-40px_rgba(0,0,0,0.55)] dark:border-white/[0.12] sm:rounded-[30px]">
        <div ref={stageRef} className="lg-flat relative aspect-video select-none overflow-hidden bg-[#f4f4f3]" aria-hidden="true">
          <div className="absolute left-0 top-0" style={stageStyle}>
            <Canvas t={t} scale={scale} />
            <Pointer who="riya" t={t} />
            <Pointer who="sam" t={t} />
            <TopBars t={t} />
            <Rail t={t} />
            <AiCard t={t} />
            <CallTiles t={t} speaker={caption?.who} playing={playing} />
          </div>
          <div className="pointer-events-none absolute inset-x-0 bottom-3 z-30 flex justify-center px-4 sm:bottom-6">
            <AnimatePresence mode="wait">
              {caption && (
                <motion.p key={caption.from} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.22 }} className="rounded-full bg-[#161617]/90 px-4 py-2 text-center text-[11px] leading-snug text-white sm:text-sm">
                  <span className="font-semibold">{PEOPLE[caption.who].name}:</span> {caption.text}
                </motion.p>
              )}
            </AnimatePresence>
          </div>
        </div>

        <div className="flex h-14 items-center gap-4 px-4 text-white sm:px-5">
          <button type="button" onClick={() => setPlaying((p) => !p)} aria-label={playing ? 'Pause demo' : 'Play demo'} className="grid h-9 w-9 flex-none place-items-center rounded-full bg-white text-neutral-900 transition-transform hover:scale-105 active:scale-95">
            {playing ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 translate-x-px fill-current" />}
          </button>
          <span className="text-xs tabular-nums text-neutral-300">{fmt(t)} / {fmt(DURATION)}</span>
          <div
            className="group flex h-8 flex-1 cursor-pointer items-center gap-1.5 rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
            role="slider"
            tabIndex={0}
            aria-label="Seek demo"
            aria-valuemin={0}
            aria-valuemax={DURATION / 1000}
            aria-valuenow={Math.round(t / 1000)}
            aria-valuetext={`${fmt(t)}, ${CHAPTERS[idx].title}`}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              seek(((e.clientX - r.left) / r.width) * DURATION);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') seek(t + 2000);
              if (e.key === 'ArrowLeft') seek(t - 2000);
            }}
          >
            {CHAPTERS.map((c) => (
              <span key={c.key} className="relative h-1.5 overflow-hidden rounded-full bg-white/20" style={{ flexGrow: c.end - c.start }}>
                <span className="absolute inset-y-0 left-0 rounded-full bg-white" style={{ width: `${prog(t, c.start, c.end) * 100}%` }} />
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {CHAPTERS.map((c, i) => (
          <button
            key={c.key}
            type="button"
            aria-current={i === idx ? 'step' : undefined}
            onClick={() => {
              seek(c.start + 1);
              setPlaying(true);
            }}
            className={`rounded-2xl p-4 text-left ${i === idx ? 'lg-fill' : 'lg-hover'}`}
          >
            <span className="flex items-center gap-2 text-sm font-semibold lg-ink"><c.icon className="h-4 w-4" /> {c.title}</span>
            <span className="mt-1.5 block text-sm leading-relaxed lg-soft">{c.text}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
