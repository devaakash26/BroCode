'use client';

import { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion, useTransform } from 'framer-motion';
import { ArrowDown, ArrowRight, LayoutTemplate, Loader2, Plus } from 'lucide-react';
import { useEnterProgress } from '@/app/components/playground/landing/replay';
import BoardReplay from './BoardReplay';

const EASE = [0.22, 1, 0.36, 1];
const HIDE_KEY = 'brocode-boards-demo-hidden';

export default function BoardsHero({ ready, boardCount, liveCount, onCreate, onTemplates, onBrowse }) {
  const reduce = useReducedMotion();
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState(null); // null until we know what was chosen last time
  useEffect(() => {
    try {
      setDemo(localStorage.getItem(HIDE_KEY) !== '1');
    } catch {
      setDemo(true);
    }
  }, []);
  const toggleDemo = () => {
    setDemo(!demo);
    try {
      localStorage.setItem(HIDE_KEY, demo ? '1' : '0');
    } catch {
      // Private mode: the choice just isn't remembered.
    }
  };

  const stageRef = useRef(null);
  const entered = useEnterProgress(stageRef, 0.4);
  const rotateX = useTransform(entered, [0, 1], [reduce ? 0 : 16, 0]);
  const scale = useTransform(entered, [0, 1], [reduce ? 1 : 0.94, 1]);

  const rise = (delay) => (reduce ? {} : { initial: { opacity: 0, y: 16 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.7, ease: EASE, delay } });
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    if (!(await onCreate(title))) setBusy(false);
  };

  return (
    <section className="relative text-center">
      {/* The board's own dot grid, lit from above */}
      <div className="pointer-events-none absolute -top-8 left-1/2 h-[760px] w-screen max-w-[1600px] -translate-x-1/2 [mask-image:radial-gradient(ellipse_60%_62%_at_50%_18%,black,transparent)]" aria-hidden="true">
        <div className="absolute inset-0 text-black/20 dark:text-white/20" style={{ backgroundImage: 'radial-gradient(circle at 1px 1px, currentColor 1px, transparent 0)', backgroundSize: '26px 26px' }} />
      </div>

      <div className="relative mx-auto max-w-3xl pt-10 sm:pt-16">
        <motion.h1 {...rise(0)} className="text-[2.6rem] font-semibold leading-[1.05] tracking-[-0.045em] lg-ink [text-wrap:balance] sm:text-6xl">
          Think together on one endless board
        </motion.h1>
        <motion.p {...rise(0.08)} className="mx-auto mt-6 max-w-xl text-base leading-relaxed lg-soft [text-wrap:balance] sm:text-lg">
          Notes, diagrams and calls on the same canvas. Everyone edits live, and AI sorts ideas and draws the diagram for you.
        </motion.p>

        <motion.form {...rise(0.16)} onSubmit={submit} className="mx-auto mt-9 flex max-w-xl items-center gap-2 rounded-full lg-field bg-white/80 p-1.5 pl-6 backdrop-blur dark:bg-white/[0.06]">
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="Name your board" aria-label="Board name" className="h-11 min-w-0 flex-1 bg-transparent text-sm" />
          <button type="submit" disabled={!ready || busy} className="group inline-flex h-11 flex-none items-center gap-2 rounded-full px-5 text-sm font-semibold lq-btn">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Create board
          </button>
        </motion.form>

        <motion.div {...rise(0.22)} className="mt-5 flex flex-wrap items-center justify-center gap-x-2 gap-y-2 text-sm">
          <button type="button" onClick={onTemplates} disabled={!ready} className="inline-flex h-10 items-center gap-2 rounded-full px-4 font-medium lg-ink lg-hover">
            <LayoutTemplate className="h-4 w-4" /> Start from a template
          </button>
          {boardCount > 0 && (
            <button type="button" onClick={onBrowse} className="inline-flex h-10 items-center gap-2 rounded-full px-4 font-medium lg-ink lg-hover">
              <ArrowDown className="h-4 w-4" /> Your {boardCount === 1 ? 'board' : `${boardCount} boards`}
              {liveCount > 0 && <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400"><span className="h-2 w-2 rounded-full bg-emerald-500" />{liveCount} live</span>}
            </button>
          )}
        </motion.div>
      </div>

      <div ref={stageRef} className="relative mx-auto mt-12 max-w-5xl text-left [perspective:1600px] sm:mt-16">
        {demo && (
          <motion.div style={{ rotateX, scale, transformOrigin: 'center top' }}>
            <BoardReplay />
          </motion.div>
        )}
        {demo !== null && (
          <div className="mt-4 text-center">
            <button type="button" onClick={toggleDemo} className="inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-medium lg-soft lg-hover lg-hover-ink">
              {demo ? 'Hide the demo' : 'Watch the demo'} {!demo && <ArrowRight className="h-4 w-4" />}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
