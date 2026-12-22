'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BringToFront, Copy, Maximize, MessageSquarePlus, MousePointerSquareDashed, Pencil, Redo2, Sparkles, Trash2, Undo2 } from 'lucide-react';
import Glass from './Glass';
import { TOOL, PEN_COLORS } from './tools';

const EDIT_TOOLS = ['pen', 'marker', 'eraser', 'connector', 'sticky', 'text', 'rect', 'ellipse', 'diamond', 'cylinder', 'frame', 'select'];
const VIEW_TOOLS = ['select', 'hand'];

function Item({ icon: Icon, label, shortcut, onClick, disabled, danger }) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm disabled:opacity-40 ${
        danger ? 'lg-hover text-rose-600 dark:text-rose-300' : 'lg-ink lg-hover'
      }`}
    >
      <Icon className="h-4 w-4 opacity-80" />
      <span className="flex-1">{label}</span>
      {shortcut && <span className="text-xs lg-soft">{shortcut}</span>}
    </button>
  );
}

const Line = () => <div className="mx-2 my-2 h-px lg-line" />;

/** Right-click menu: every tool one click away, plus actions for what was clicked. */
export default function BoardContextMenu({ at, onClose, editable, canComment, tool, setTool, pens, setPen, selected, undoState, actions }) {
  const ref = useRef(null);
  const [pos, setPos] = useState({ left: at.x, top: at.y, ready: false });

  // Keep the whole menu on screen near the edges.
  useLayoutEffect(() => {
    const { width, height } = ref.current.getBoundingClientRect();
    setPos({
      left: Math.max(8, Math.min(at.x, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(at.y, window.innerHeight - height - 8)),
      ready: true,
    });
  }, [at]);

  useEffect(() => {
    if (pos.ready) ref.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [pos.ready]);

  // Capture phase, so Escape and arrows don't also reach the canvas shortcuts.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        const items = [...ref.current.querySelectorAll('button:not(:disabled)')];
        const i = items.indexOf(document.activeElement);
        items[(i + (e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length]?.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);

  const run = (fn) => () => {
    onClose();
    fn();
  };
  const one = selected.length === 1 ? selected[0] : null;

  return (
    <div
      className="absolute inset-0 z-50"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <Glass
        lens
        ref={ref}
        role="menu"
        aria-label="Board menu"
        data-testid="context-menu"
        className="fixed w-72 rounded-[26px] p-2.5"
        style={{ left: pos.left, top: pos.top, opacity: pos.ready ? 1 : 0 }}
      >
        <div className="grid grid-cols-4 gap-1">
          {(editable ? EDIT_TOOLS : VIEW_TOOLS).map((id) => {
            const t = TOOL[id];
            return (
              <button
                key={id}
                type="button"
                role="menuitem"
                title={`${t.label} (${t.key})`}
                onClick={run(() => setTool(id))}
                className={`flex flex-col items-center gap-1.5 rounded-2xl px-1 py-2.5 ${
                  tool === id ? 'lg-on' : 'lg-ink lg-hover'
                }`}
              >
                <t.icon className="h-5 w-5" strokeWidth={1.9} />
                <span className="text-[10px] font-medium leading-3">{t.label}</span>
              </button>
            );
          })}
        </div>
        {editable && !selected.length && (
          <div className="mt-3 flex items-center justify-between px-3 pb-1" role="group" aria-label="Pencil colours">
            {PEN_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Draw in ${c}`}
                onClick={run(() => {
                  setPen('pen', { color: c });
                  setTool('pen');
                })}
                className={`h-6 w-6 rounded-full border border-black/10 transition-transform hover:scale-110 ${pens.pen.color === c ? 'lg-ring' : ''}`}
                style={{ background: c }}
              />
            ))}
          </div>
        )}
        <Line />
        {selected.length > 0 ? (
          <>
            {editable && one && one.type !== 'pen' && <Item icon={Pencil} label="Edit text" shortcut="Enter" onClick={run(actions.edit)} />}
            {canComment && one && <Item icon={MessageSquarePlus} label="Comment" onClick={run(actions.comment)} />}
            {editable && actions.cluster && <Item icon={Sparkles} label="Cluster with AI" onClick={run(actions.cluster)} />}
            {editable && (
              <>
                <Item icon={Copy} label="Duplicate" shortcut="Ctrl D" onClick={run(actions.duplicate)} />
                <Item icon={BringToFront} label="Bring to front" onClick={run(actions.front)} />
                <Line />
                <Item icon={Trash2} label={one ? 'Delete' : `Delete ${selected.length} objects`} shortcut="Del" danger onClick={run(actions.remove)} />
              </>
            )}
          </>
        ) : (
          <>
            {editable && (
              <>
                <Item icon={Sparkles} label="Generate with AI" onClick={run(actions.ai)} />
                <Item icon={Undo2} label="Undo" shortcut="Ctrl Z" disabled={!undoState.undo} onClick={run(actions.undo)} />
                <Item icon={Redo2} label="Redo" shortcut="Ctrl ⇧ Z" disabled={!undoState.redo} onClick={run(actions.redo)} />
              </>
            )}
            <Item icon={MousePointerSquareDashed} label="Select all" shortcut="Ctrl A" onClick={run(actions.selectAll)} />
            <Item icon={Maximize} label="Fit to screen" shortcut="⇧ 1" onClick={run(actions.fit)} />
          </>
        )}
      </Glass>
    </div>
  );
}
