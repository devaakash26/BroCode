'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion, useReducedMotion, useSpring, useTransform, useVelocity } from 'framer-motion';
import './glass.css';

const MOUSE_SLOP = 6; // px of travel before a press becomes a slide
const TOUCH_HOLD = 220; // ms to hold on touch, so a swipe still scrolls
const CANCEL_X = 140; // px outside the bar where letting go does nothing

/**
 * One drop of glass that slides between the items of a vertical bar.
 * It rests on `active`, glides to whatever the mouse is over, and can be held
 * and dragged; letting go clicks the item under it.
 *
 * Items are the elements with `data-slide="<id>"` inside `listRef`, which must
 * be positioned. Spread `listProps` on it, and render `drop` inside it.
 */
export default function useLiquidSlider({ active, onDragChange }) {
  const still = useReducedMotion();
  const listRef = useRef(null);
  const press = useRef(null);
  const placed = useRef(false);
  const swallowClick = useRef(false);
  const [held, setHeld] = useState(null); // id under the drop while dragging
  const [hover, setHover] = useState(null);
  const [height, setHeight] = useState(44);
  const dragging = held !== null;
  const shown = held ?? hover ?? active ?? null;

  const y = useSpring(0, { stiffness: 420, damping: 30, mass: 0.8 });
  const speed = useVelocity(y);
  const scaleY = useTransform(speed, [-2200, 0, 2200], still ? [1, 1, 1] : [1.3, 1, 1.3]);
  const scaleX = useTransform(speed, [-2200, 0, 2200], still ? [1, 1, 1] : [0.88, 1, 0.88]);

  const items = () => [...(listRef.current?.querySelectorAll('[data-slide]') || [])];
  const moveTo = (top, h) => {
    setHeight(h);
    if (still || !placed.current) y.jump(top);
    else y.set(top);
    placed.current = true;
  };

  const rest = () => {
    if (press.current?.on) return;
    const el = items().find((i) => i.dataset.slide === shown);
    if (el) moveTo(el.offsetTop, el.offsetHeight);
  };
  const live = useRef({});
  useLayoutEffect(rest, [shown, dragging]); // eslint-disable-line react-hooks/exhaustive-deps
  // Items appear, go away and change height with the window.
  useEffect(() => {
    const ro = new ResizeObserver(() => live.current.rest());
    ro.observe(listRef.current);
    return () => ro.disconnect();
  }, []);

  const follow = (clientY) => {
    const els = items();
    if (!els.length) return;
    const at = clientY - listRef.current.getBoundingClientRect().top;
    const away = (el) => Math.abs(el.offsetTop + el.offsetHeight / 2 - at);
    const near = els.reduce((a, b) => (away(b) < away(a) ? b : a));
    const last = els[els.length - 1];
    moveTo(Math.min(Math.max(at - near.offsetHeight / 2, els[0].offsetTop), last.offsetTop), near.offsetHeight);
    near.scrollIntoView({ block: 'nearest' });
    press.current.el = near;
    setHeld(near.dataset.slide);
  };

  const begin = () => {
    const p = press.current;
    if (!p || p.on) return;
    p.on = true;
    try {
      listRef.current.setPointerCapture(p.id);
    } catch {
      // The pointer is already up; pointerup or pointercancel ends the slide.
    }
    onDragChange?.(true);
    follow(p.y);
  };

  const finish = (e, commit) => {
    const p = press.current;
    if (!p || (e && e.pointerId !== p.id)) return;
    clearTimeout(p.timer);
    press.current = null;
    if (!p.on) return;
    const box = listRef.current.getBoundingClientRect();
    const inside = e && e.clientX > box.left - CANCEL_X && e.clientX < box.right + CANCEL_X;
    if (commit && inside && p.el && p.el.dataset.slide !== active) p.el.click();
    // The browser's own click for this press comes next; it isn't a choice.
    swallowClick.current = true;
    setTimeout(() => { swallowClick.current = false; }, 0);
    setHeld(null);
    setHover(null);
    onDragChange?.(false, e);
  };
  live.current = { rest, finish };

  useEffect(() => {
    const list = listRef.current;
    // Non-passive: once a hold has begun, the list must not scroll.
    const hold = (e) => press.current?.on && e.preventDefault();
    const esc = (e) => {
      if (e.key !== 'Escape' || !press.current?.on) return;
      e.stopImmediatePropagation();
      live.current.finish(null, false);
    };
    list.addEventListener('touchmove', hold, { passive: false });
    window.addEventListener('keydown', esc, true);
    return () => {
      clearTimeout(press.current?.timer);
      list.removeEventListener('touchmove', hold);
      window.removeEventListener('keydown', esc, true);
    };
  }, []);

  const listProps = {
    'data-dragging': dragging || undefined,
    onPointerDown: (e) => {
      if (e.button !== 0 || !e.isPrimary || !e.target.closest('[data-slide]')) return;
      const touch = e.pointerType === 'touch';
      press.current = { id: e.pointerId, y: e.clientY, startY: e.clientY, touch, on: false };
      if (touch) press.current.timer = setTimeout(begin, TOUCH_HOLD);
    },
    onPointerMove: (e) => {
      const p = press.current;
      if (!p) {
        const el = e.pointerType !== 'touch' && e.target.closest('[data-slide]');
        if (el && !el.disabled) setHover(el.dataset.slide);
        return;
      }
      if (e.pointerId !== p.id) return;
      p.y = e.clientY;
      if (p.on) follow(e.clientY);
      else if (Math.abs(e.clientY - p.startY) > MOUSE_SLOP) {
        if (p.touch) finish(e, false); // a swipe: let it scroll
        else begin();
      }
    },
    onPointerUp: (e) => finish(e, true),
    onPointerCancel: (e) => finish(e, false),
    onPointerLeave: (e) => {
      setHover(null);
      if (!press.current?.on) finish(e, false);
    },
    onDragStart: (e) => e.preventDefault(),
    onContextMenu: (e) => press.current?.on && e.preventDefault(),
    onClickCapture: (e) => {
      if (!swallowClick.current) return;
      e.preventDefault();
      e.stopPropagation();
    },
  };

  const drop = shown !== null && (
    <motion.span aria-hidden="true" data-testid="liquid-drop" className="liquid-drop" style={{ y, scaleX, scaleY, height }} />
  );

  // Put on each item, so it knows whether the drop is over it.
  const itemProps = useCallback(
    (id) => ({ 'data-slide': id, 'data-on': id === shown || undefined, 'data-active': id === active || undefined }),
    [shown, active],
  );

  return { listRef, listProps, itemProps, drop, dragging };
}
