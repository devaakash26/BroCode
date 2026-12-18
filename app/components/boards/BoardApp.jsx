'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import * as Y from 'yjs';
import toast from 'react-hot-toast';
import {
  ArrowLeft, MousePointer2, Hand, StickyNote, Square, Circle, Type, Spline, Frame, Undo2, Redo2,
  Mic, MicOff, LayoutTemplate, Sparkles, MessageSquare, History, Share2, Download, ZoomIn, ZoomOut,
  Maximize, Trash2, Copy, Loader2, WifiOff, Eye, MessageSquarePlus, BringToFront,
} from 'lucide-react';
import { createDocHelpers } from '@/lib/boards/doc';
import { canEdit as roleCanEdit, canComment as roleCanComment, STICKY_COLORS } from '@/lib/boards/model';
import { TEMPLATES, templateList } from '@/lib/boards/templates';
import useBoardSync, { LOCAL, MyAiEdit, b64 } from './useBoardSync';
import { createObjectStore } from './objectStore';
import { contentBounds } from './render';
import BoardCanvas from './BoardCanvas';
import AiPanel from './AiPanel';
import CommentsPanel from './CommentsPanel';
import HistoryPanel from './HistoryPanel';
import ShareDialog from './ShareDialog';
import { exportPNG, exportSVG, exportPDF } from './exporters';

const helpers = createDocHelpers(Y);

const TOOLS = [
  { id: 'select', icon: MousePointer2, label: 'Select', key: 'V' },
  { id: 'hand', icon: Hand, label: 'Pan', key: 'H' },
  { id: 'sticky', icon: StickyNote, label: 'Sticky note', key: 'S', edit: true },
  { id: 'rect', icon: Square, label: 'Rectangle', key: 'R', edit: true },
  { id: 'ellipse', icon: Circle, label: 'Ellipse', key: 'O', edit: true },
  { id: 'text', icon: Type, label: 'Text', key: 'T', edit: true },
  { id: 'connector', icon: Spline, label: 'Connector (drag between shapes)', key: 'C', edit: true },
  { id: 'frame', icon: Frame, label: 'Frame', key: 'F', edit: true },
];
const SHAPE_COLORS = ['#ffffff', '#e0e7ff', '#dcfce7', '#fee2e2', '#fef9c3', '#e2e8f0'];
const LINE_COLORS = ['#475569', '#6366f1', '#16a34a', '#dc2626', '#f59e0b', '#111827'];

const ERRORS = {
  not_found: ['Board not found', 'It may have been deleted, or the link is wrong.'],
  forbidden: ["You don't have access", 'Ask the owner to share this board with you.'],
};

function useStoreVersion(store) {
  const [v, setV] = useState(0);
  useEffect(() => {
    let raf = null;
    const off = store.subscribe(() => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = null;
        setV((n) => n + 1);
      });
    });
    return () => {
      off();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [store]);
  return v;
}

function IconBtn({ active, disabled, onClick, label, children, className = '' }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`grid place-items-center w-9 h-9 rounded-lg transition-colors disabled:opacity-30 ${
        active ? 'bg-indigo-600 text-white shadow' : 'text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800'
      } ${className}`}
    >
      {children}
    </button>
  );
}

function LivePeople({ people, me, onJump }) {
  const [open, setOpen] = useState(false);
  if (!people.length) return null;
  return (
    <div className="relative mr-1">
      <button onClick={() => setOpen((v) => !v)} className="flex items-center gap-1.5 rounded-lg px-1 py-0.5 hover:bg-gray-100 dark:hover:bg-gray-800" aria-label="People on this board" data-testid="presence">
        <div className="flex -space-x-2">
          {people.slice(0, 5).map((p) => (
            <div
              key={p.userId}
              title={`${p.name}${p.userId === me?.id ? ' (you)' : ''}`}
              className="w-7 h-7 rounded-full grid place-items-center text-[11px] font-bold text-white ring-2 ring-white dark:ring-gray-900"
              style={{ background: p.color }}
            >
              {(p.name || '?').slice(0, 1).toUpperCase()}
            </div>
          ))}
          {people.length > 5 && <div className="w-7 h-7 rounded-full grid place-items-center text-[10px] font-semibold bg-gray-200 text-gray-700 ring-2 ring-white">+{people.length - 5}</div>}
        </div>
        <span className="text-xs font-medium text-gray-600 dark:text-gray-300 tabular-nums">{people.length}</span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-full mt-2 z-40 w-64 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-lg py-1.5">
            <div className="flex items-center gap-1.5 px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> Live now · {people.length}
            </div>
            <ul className="max-h-72 overflow-y-auto">
              {people.map((p) => (
                <li key={p.userId} className="flex items-center gap-2.5 px-3 py-1.5">
                  <span className="w-7 h-7 shrink-0 rounded-full grid place-items-center text-[11px] font-bold text-white" style={{ background: p.color }}>
                    {(p.name || '?').slice(0, 1).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm text-gray-900 dark:text-gray-100">{p.name}{p.userId === me?.id ? ' (you)' : ''}</div>
                    <div className="text-[11px] text-gray-500">{String(p.role || '').toLowerCase()}</div>
                  </div>
                  {p.userId !== me?.id && (
                    <button
                      onClick={() => {
                        onJump(p);
                        setOpen(false);
                      }}
                      className="rounded-md px-2 py-1 text-[11px] font-medium text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-500/10"
                    >
                      Go to
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </div>
  );
}

function StatusPill({ status }) {
  const map = {
    loading: ['bg-gray-100 text-gray-600', 'Loading…'],
    connecting: ['bg-amber-50 text-amber-700', 'Connecting…'],
    synced: ['bg-emerald-50 text-emerald-700', 'Live'],
    offline: ['bg-gray-100 text-gray-700', 'Offline: edits saved locally'],
    degraded: ['bg-amber-50 text-amber-700', 'Sync server error, retrying (edits saved locally)'],
    error: ['bg-rose-50 text-rose-700', 'Error'],
  };
  const [cls, text] = map[status] || map.loading;
  return (
    <span data-testid="sync-status" data-status={status} className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium ${cls}`}>
      {status === 'synced' ? <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" /> : status === 'offline' || status === 'degraded' ? <WifiOff className="w-3 h-3" /> : <Loader2 className="w-3 h-3 animate-spin" />}
      {text}
    </span>
  );
}

/** Voice → sticky notes via the browser's speech recognition. */
function useVoiceNotes(onPhrase) {
  const [listening, setListening] = useState(false);
  const rec = useRef(null);
  const cb = useRef(onPhrase);
  cb.current = onPhrase;
  const toggle = useCallback(() => {
    if (listening) {
      rec.current?.stop();
      return;
    }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      toast.error('Voice input needs Chrome, Edge or Safari.');
      return;
    }
    const r = new SR();
    r.continuous = true;
    r.interimResults = false;
    r.lang = navigator.language || 'en-US';
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) {
          const text = e.results[i][0].transcript.trim();
          if (text) cb.current(text.charAt(0).toUpperCase() + text.slice(1));
        }
      }
    };
    r.onend = () => setListening(false);
    r.onerror = (e) => {
      if (e.error !== 'no-speech' && e.error !== 'aborted') toast.error(`Voice input: ${e.error}`);
    };
    rec.current = r;
    r.start();
    setListening(true);
    toast('Listening: each sentence becomes a sticky note', { icon: '🎙️' });
  }, [listening]);
  useEffect(() => () => rec.current?.stop(), []);
  return { listening, toggle };
}

export default function BoardApp({ boardId }) {
  const search = useSearchParams();
  const token = search.get('token') || null;
  const sync = useBoardSync({ boardId, token });
  const { doc, status, error, role, me, board, peers, api } = sync;
  const editable = roleCanEdit(role);
  const commentable = roleCanComment(role);

  // Store and UndoManager live as long as the doc. They are not torn down in an
  // effect cleanup: React Strict Mode runs cleanups on a fake unmount and would
  // leave the memoized instances dead.
  const store = useMemo(() => createObjectStore(doc, helpers), [doc]);
  const version = useStoreVersion(store);

  const undo = useMemo(
    () => new Y.UndoManager(helpers.objectsOf(doc), { trackedOrigins: new Set([LOCAL, MyAiEdit]), captureTimeout: 500 }),
    [doc],
  );
  const [undoState, setUndoState] = useState({ undo: false, redo: false });
  useEffect(() => {
    const upd = () => setUndoState({ undo: undo.canUndo(), redo: undo.canRedo() });
    undo.on('stack-item-added', upd);
    undo.on('stack-item-popped', upd);
    undo.on('stack-cleared', upd);
    return () => {
      undo.off('stack-item-added', upd);
      undo.off('stack-item-popped', upd);
      undo.off('stack-cleared', upd);
    };
  }, [undo]);

  const canvasApi = useRef(null);
  const [tool, setTool] = useState('select');
  const [selection, setSelection] = useState([]);
  const [stickyColor, setStickyColor] = useState(STICKY_COLORS[0]);
  const [panel, setPanel] = useState(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [menu, setMenu] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [title, setTitle] = useState('');
  const [editingTitle, setEditingTitle] = useState(false);
  const [jobs, setJobs] = useState([]);
  const [comments, setComments] = useState([]);
  const [members, setMembers] = useState([]);
  const [focusObjectId, setFocusObjectId] = useState(null);
  const [highlightComment, setHighlightComment] = useState(search.get('comment'));
  const [versionsKey, setVersionsKey] = useState(0);
  const [aiUndone, setAiUndone] = useState(() => new Set());

  useEffect(() => {
    if (board?.title) setTitle(board.title);
  }, [board?.title]);

  // AI jobs reverted by anyone are recorded in the doc, so every client knows.
  useEffect(() => {
    const m = doc.getMap('aiUndone');
    const upd = () => setAiUndone(new Set([...m.keys()].filter((k) => m.get(k))));
    upd();
    m.observe(upd);
    return () => m.unobserve(upd);
  }, [doc]);

  // ── Loaders ────────────────────────────────────────────────────────────────
  const loadComments = useCallback(async () => {
    try {
      setComments((await api(`/api/boards/${boardId}/comments`)).comments);
    } catch {}
  }, [api, boardId]);
  const loadMembers = useCallback(async () => {
    try {
      setMembers((await api(`/api/boards/${boardId}/members`)).members);
    } catch {}
  }, [api, boardId]);
  const loadJobs = useCallback(async () => {
    try {
      setJobs((await api(`/api/boards/${boardId}/ai`)).jobs);
    } catch {}
  }, [api, boardId]);

  useEffect(() => {
    if (!role) return;
    loadComments();
    loadMembers();
    loadJobs();
  }, [role, loadComments, loadMembers, loadJobs]);

  const fitted = useRef(false);
  useEffect(() => {
    if (status === 'synced' && !fitted.current) {
      fitted.current = true;
      requestAnimationFrame(() => canvasApi.current?.zoomToFit());
    }
  }, [status]);

  // Deep link from a mention notification: open the thread and show its object.
  const deepLinked = useRef(false);
  useEffect(() => {
    if (deepLinked.current || !highlightComment || !comments.length || status !== 'synced') return;
    deepLinked.current = true;
    const c = comments.find((x) => x.id === highlightComment);
    setPanel('comments');
    if (c?.objectId) {
      setFocusObjectId(c.objectId);
      canvasApi.current?.focusObject(c.objectId);
    }
  }, [highlightComment, comments, status]);

  // ── Realtime events ────────────────────────────────────────────────────────
  useEffect(() => {
    const offEvent = sync.on('event', (e) => {
      if (e.type === 'comments') {
        loadComments();
        if (me && e.notify?.includes(me.id)) toast(`${e.byName || 'Someone'} mentioned you: “${e.snippet}”`, { icon: '💬', duration: 6000 });
      } else if (e.type === 'versions') setVersionsKey((k) => k + 1);
      else if (e.type === 'meta' && e.title) setTitle(e.title);
      else if (e.type === 'role') {
        toast(`Your access changed to ${String(e.role).toLowerCase()}`);
        loadMembers();
      }
    });
    const offAi = sync.on('ai', (job) => {
      setJobs((cur) => {
        const i = cur.findIndex((j) => j.id === job.id);
        if (i === -1) return [job, ...cur];
        const next = [...cur];
        next[i] = { ...next[i], ...job };
        return next;
      });
      if (job.userId === me?.id && job.status === 'DONE') {
        toast.success(job.message || 'AI result added to the board');
        if (job.result?.focus) canvasApi.current?.zoomToRect(job.result.focus, 1);
        if (job.kind === 'critique') setPanel('comments');
      }
      if (job.userId === me?.id && job.status === 'FAILED') toast.error(job.error || 'AI request failed');
    });
    return () => {
      offEvent();
      offAi();
    };
  }, [sync, me, loadComments, loadMembers]);

  useEffect(() => {
    if (error === 'read_only') toast.error("You can't edit this board.");
  }, [error]);

  // ── Actions ────────────────────────────────────────────────────────────────
  const selectedObjs = useMemo(
    () => selection.map((id) => store.map.get(id)).filter(Boolean),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selection, version, store],
  );
  const selectedNotes = selectedObjs.filter((o) => o.type === 'sticky' || o.type === 'text' || o.type === 'rect' || o.type === 'ellipse').map((o) => o.id);

  const commentCounts = useMemo(() => {
    const m = new Map();
    for (const c of comments) if (!c.parentId && !c.resolved && c.objectId) m.set(c.objectId, (m.get(c.objectId) || 0) + 1);
    return m;
  }, [comments]);

  const objectLabel = useCallback(
    (id) => {
      const o = store.map.get(id);
      if (!o) return 'deleted object';
      const t = (o.text || '').split('\n')[0].trim();
      return t ? (t.length > 28 ? `${t.slice(0, 26)}…` : t) : o.type;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store, version],
  );

  const runAi = async (kind, extra = {}) => {
    try {
      const c = canvasApi.current?.center() || { x: 0, y: 0 };
      const { job } = await api(`/api/boards/${boardId}/ai`, { method: 'POST', body: { kind, ...extra, x: Math.round(c.x), y: Math.round(c.y) } });
      setJobs((cur) => [job, ...cur.filter((j) => j.id !== job.id)]);
      setPanel('ai');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const undoJob = (job) => {
    doc.transact(() => {
      helpers.revertChangeSet(doc, job.result?.changes, { origin: LOCAL });
      doc.getMap('aiUndone').set(job.id, true);
    }, LOCAL);
    toast.success('AI change undone for everyone (Ctrl+Z to bring it back)');
  };

  const restoreVersion = async (v) => {
    if (!window.confirm(`Restore “${v.label || 'this version'}”? Current content is saved as a version first.`)) return;
    try {
      await api(`/api/boards/${boardId}/versions`, { method: 'POST', body: { label: `Before restoring ${v.label || 'a version'}` } });
      const data = await api(`/api/boards/${boardId}/versions/${v.id}`);
      undo.stopCapturing();
      const n = helpers.restoreState(doc, b64.dec(data.state), { origin: LOCAL });
      toast.success(`Restored (${n} changes). Press Ctrl+Z to undo.`);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const addSticky = (text) => {
    const c = canvasApi.current?.center() || { x: 0, y: 0 };
    const n = store.size % 12;
    const res = helpers.createObjects(
      doc,
      [{ type: 'sticky', x: Math.round(c.x - 100 + (n % 4) * 30), y: Math.round(c.y - 100 + Math.floor(n / 4) * 30), text, color: stickyColor }],
      { origin: LOCAL, createdBy: me?.id },
    );
    if (res.ids) setSelection(res.ids);
  };
  const voice = useVoiceNotes(addSticky);

  const insertTemplate = (id) => {
    setMenu(null);
    const objs = TEMPLATES[id]?.build() || [];
    if (!objs.length) return;
    const b = contentBounds(objs, new Map());
    const c = canvasApi.current?.center() || { x: 0, y: 0 };
    const dx = Math.round(c.x - (b.x + b.w / 2));
    const dy = Math.round(c.y - (b.y + b.h / 2));
    undo.stopCapturing();
    const res = helpers.createObjects(doc, objs.map((o) => ({ ...o, x: o.x + dx, y: o.y + dy })), { origin: LOCAL, createdBy: me?.id });
    if (res.ids) {
      setSelection(res.ids);
      canvasApi.current?.zoomToRect({ x: b.x + dx, y: b.y + dy, w: b.w, h: b.h }, 1);
    }
  };

  const recolor = (color) => {
    doc.transact(() => {
      for (const o of selectedObjs) {
        const m = helpers.objectsOf(doc).get(o.id);
        if (m) helpers.applyFields(m, { color });
      }
    }, LOCAL);
    if (selectedObjs.every((o) => o.type === 'sticky')) setStickyColor(color);
  };

  const bringToFront = () => {
    let z = helpers.maxZ(doc);
    doc.transact(() => {
      for (const o of selectedObjs) helpers.objectsOf(doc).get(o.id)?.set('z', ++z);
    }, LOCAL);
  };

  const saveTitle = async () => {
    setEditingTitle(false);
    const t = title.trim();
    if (!t || t === board?.title) return setTitle(board?.title || '');
    try {
      await api(`/api/boards/${boardId}`, { method: 'PATCH', body: { title: t } });
    } catch (err) {
      toast.error(err.message);
    }
  };

  const doExport = async (kind) => {
    setMenu(null);
    const list = store.list();
    if (!list.length) return toast.error('The board is empty');
    const t = toast.loading(`Exporting ${kind.toUpperCase()}…`);
    try {
      if (kind === 'png') await exportPNG(list, title);
      else if (kind === 'svg') exportSVG(list, title);
      else await exportPDF(list, title);
      toast.success('Exported', { id: t });
    } catch (err) {
      toast.error(`Export failed: ${err.message}`, { id: t });
    }
  };

  const openComments = useCallback((objectId) => {
    setFocusObjectId(objectId || null);
    setPanel('comments');
  }, []);

  // ── Render ─────────────────────────────────────────────────────────────────
  if (status === 'error' && error !== 'read_only') {
    const [h, p] = ERRORS[error] || ['Something went wrong', String(error || 'Please refresh the page.')];
    return (
      <div className="fixed inset-0 z-40 grid place-items-center bg-slate-50 dark:bg-gray-950 p-6">
        <div className="max-w-sm text-center">
          <h1 className="text-xl font-semibold text-gray-900 dark:text-gray-100">{h}</h1>
          <p className="mt-2 text-sm text-gray-500">{p}</p>
          <Link href="/boards" className="mt-5 inline-flex items-center gap-2 rounded-lg bg-indigo-600 text-white px-4 py-2 text-sm">
            <ArrowLeft className="w-4 h-4" /> All boards
          </Link>
        </div>
      </div>
    );
  }

  const uniquePeers = [...new Map(peers.map((p) => [p.userId, p])).values()];
  const openThreads = comments.filter((c) => !c.parentId && !c.resolved).length;
  const colors = selectedObjs.some((o) => o.type === 'connector' || o.type === 'text')
    ? LINE_COLORS
    : selectedObjs.every((o) => o.type === 'sticky')
      ? STICKY_COLORS
      : SHAPE_COLORS;

  return (
    <div className="fixed inset-0 z-40 bg-slate-50 text-gray-900 overflow-hidden" data-testid="board-app" data-role={role || ''}>
      {status === 'loading' ? (
        <div className="absolute inset-0 grid place-items-center text-sm text-gray-500">
          <Loader2 className="w-5 h-5 animate-spin" />
        </div>
      ) : (
        <BoardCanvas
          store={store}
          doc={doc}
          helpers={helpers}
          editable={editable}
          canComment={commentable}
          me={me}
          peers={peers}
          sync={sync}
          tool={tool}
          setTool={setTool}
          selection={selection}
          setSelection={setSelection}
          undo={editable ? undo : null}
          commentCounts={commentCounts}
          onOpenComments={openComments}
          stickyColor={stickyColor}
          onViewChange={setZoom}
          apiRef={canvasApi}
        />
      )}

      {/* Top bar */}
      <div className="absolute top-3 left-3 right-3 z-20 flex items-center gap-2 pointer-events-none">
        <div className="pointer-events-auto flex items-center gap-2 rounded-xl bg-white/95 dark:bg-gray-900/95 border border-gray-200 dark:border-gray-800 shadow-sm px-2 py-1.5">
          <Link href="/boards" className="p-1.5 rounded-md hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-600 dark:text-gray-300" aria-label="All boards">
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <span className="grid place-items-center w-6 h-6 rounded-md bg-indigo-600 text-white text-[11px] font-bold">M</span>
          {editingTitle ? (
            <input
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={saveTitle}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              className="w-56 bg-transparent text-sm font-semibold outline-none border-b border-indigo-400 text-gray-900 dark:text-gray-100"
            />
          ) : (
            <button
              onClick={() => editable && setEditingTitle(true)}
              className="max-w-[260px] truncate text-sm font-semibold text-gray-900 dark:text-gray-100"
              title={editable ? 'Rename board' : title}
            >
              {title || 'Untitled board'}
            </button>
          )}
          <StatusPill status={status} />
          {role && !editable && (
            <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 text-sky-700 px-2 py-1 text-[11px] font-medium">
              <Eye className="w-3 h-3" /> {role === 'COMMENTER' ? 'Can comment' : 'View only'}
            </span>
          )}
        </div>

        <div className="flex-1" />

        <div className="pointer-events-auto flex items-center gap-1 rounded-xl bg-white/95 dark:bg-gray-900/95 border border-gray-200 dark:border-gray-800 shadow-sm px-2 py-1.5">
          <LivePeople
            people={uniquePeers}
            me={me}
            onJump={(p) => {
              // A person may have several tabs open: take their most recent cursor.
              const tabs = new Set(peers.filter((x) => x.userId === p.userId).map((x) => x.peerId));
              const c = [...sync.cursors.current.values()].filter((x) => tabs.has(x.peerId) && Number.isFinite(x.x)).sort((a, b) => b.at - a.at)[0];
              if (c) canvasApi.current?.panTo(c.x, c.y);
              else toast(`${p.name} hasn't moved their cursor yet`);
            }}
          />
          <IconBtn label="AI facilitator" active={panel === 'ai'} onClick={() => setPanel(panel === 'ai' ? null : 'ai')}>
            <Sparkles className="w-4 h-4" />
          </IconBtn>
          <div className="relative">
            <IconBtn label="Comments" active={panel === 'comments'} onClick={() => (panel === 'comments' ? setPanel(null) : openComments(selection.length === 1 ? selection[0] : null))}>
              <MessageSquare className="w-4 h-4" />
            </IconBtn>
            {openThreads > 0 && <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-white text-[10px] font-bold grid place-items-center">{openThreads}</span>}
          </div>
          <IconBtn label="Version history" active={panel === 'history'} onClick={() => setPanel(panel === 'history' ? null : 'history')}>
            <History className="w-4 h-4" />
          </IconBtn>
          <div className="relative">
            <IconBtn label="Export" active={menu === 'export'} onClick={() => setMenu(menu === 'export' ? null : 'export')}>
              <Download className="w-4 h-4" />
            </IconBtn>
            {menu === 'export' && (
              <div className="absolute right-0 mt-2 w-40 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 shadow-xl py-1 text-sm">
                {['png', 'svg', 'pdf'].map((k) => (
                  <button key={k} onClick={() => doExport(k)} className="w-full text-left px-3 py-1.5 hover:bg-gray-100 dark:hover:bg-gray-800">
                    Export as {k.toUpperCase()}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button onClick={() => setShareOpen(true)} className="ml-1 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium px-3 py-1.5">
            <Share2 className="w-4 h-4" /> Share
          </button>
        </div>
      </div>

      {/* Left toolbar */}
      <div className="absolute left-3 top-1/2 -translate-y-1/2 z-20 flex flex-col gap-1 rounded-xl bg-white/95 dark:bg-gray-900/95 border border-gray-200 dark:border-gray-800 shadow-sm p-1.5">
        {TOOLS.filter((t) => editable || !t.edit).map((t) => (
          <IconBtn key={t.id} label={`${t.label} (${t.key})`} active={tool === t.id} onClick={() => setTool(t.id)}>
            <t.icon className="w-4 h-4" />
          </IconBtn>
        ))}
        {editable && (
          <>
            <div className="h-px bg-gray-200 dark:bg-gray-700 my-1" />
            <IconBtn label={voice.listening ? 'Stop voice notes' : 'Voice → sticky notes'} active={voice.listening} onClick={voice.toggle}>
              {voice.listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </IconBtn>
            <div className="relative">
              <IconBtn label="Insert template" active={menu === 'templates'} onClick={() => setMenu(menu === 'templates' ? null : 'templates')}>
                <LayoutTemplate className="w-4 h-4" />
              </IconBtn>
              {menu === 'templates' && (
                <div className="absolute left-full ml-2 top-0 w-56 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 shadow-xl py-1 text-sm">
                  {templateList().filter((t) => t.id !== 'blank').map((t) => (
                    <button key={t.id} onClick={() => insertTemplate(t.id)} className="w-full text-left px-3 py-2 hover:bg-gray-100 dark:hover:bg-gray-800">
                      <div className="font-medium">{t.name}</div>
                      <div className="text-[11px] text-gray-500">{t.description}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="h-px bg-gray-200 dark:bg-gray-700 my-1" />
            <IconBtn label="Undo (Ctrl+Z)" disabled={!undoState.undo} onClick={() => undo.undo()}>
              <Undo2 className="w-4 h-4" />
            </IconBtn>
            <IconBtn label="Redo (Ctrl+Shift+Z)" disabled={!undoState.redo} onClick={() => undo.redo()}>
              <Redo2 className="w-4 h-4" />
            </IconBtn>
          </>
        )}
      </div>

      {tool === 'sticky' && editable && (
        <div className="absolute left-16 top-1/2 -translate-y-1/2 z-20 flex flex-col gap-1 rounded-xl bg-white/95 dark:bg-gray-900/95 border border-gray-200 dark:border-gray-800 shadow-sm p-1.5">
          {STICKY_COLORS.map((c) => (
            <button key={c} onClick={() => setStickyColor(c)} className={`w-6 h-6 rounded-md border ${stickyColor === c ? 'ring-2 ring-indigo-500' : 'border-gray-300'}`} style={{ background: c }} aria-label="Sticky colour" />
          ))}
        </div>
      )}

      {/* Selection toolbar */}
      {selectedObjs.length > 0 && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1 rounded-xl bg-white/95 dark:bg-gray-900/95 border border-gray-200 dark:border-gray-800 shadow-lg px-2 py-1.5">
          <span className="text-xs text-gray-500 px-1">{selectedObjs.length} selected</span>
          {editable && (
            <>
              <div className="w-px h-5 bg-gray-200 dark:bg-gray-700 mx-1" />
              {colors.map((c) => (
                <button key={c} onClick={() => recolor(c)} className="w-5 h-5 rounded-full border border-gray-300" style={{ background: c }} aria-label={`Colour ${c}`} />
              ))}
              <div className="w-px h-5 bg-gray-200 dark:bg-gray-700 mx-1" />
            </>
          )}
          {commentable && selectedObjs.length === 1 && (
            <IconBtn label="Comment" onClick={() => openComments(selectedObjs[0].id)}>
              <MessageSquarePlus className="w-4 h-4" />
            </IconBtn>
          )}
          {editable && selectedNotes.length >= 2 && (
            <button onClick={() => runAi('cluster', { ids: selectedNotes })} className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium px-2.5 py-1.5">
              <Sparkles className="w-3.5 h-3.5" /> Cluster with AI
            </button>
          )}
          {editable && (
            <>
              <IconBtn label="Bring to front" onClick={bringToFront}>
                <BringToFront className="w-4 h-4" />
              </IconBtn>
              <IconBtn label="Duplicate (Ctrl+D)" onClick={() => canvasApi.current?.duplicateSelection()}>
                <Copy className="w-4 h-4" />
              </IconBtn>
              <IconBtn label="Delete (Del)" onClick={() => canvasApi.current?.deleteSelection()}>
                <Trash2 className="w-4 h-4 text-rose-600" />
              </IconBtn>
            </>
          )}
        </div>
      )}

      {/* Zoom */}
      <div className="absolute bottom-4 left-3 z-20 flex items-center gap-0.5 rounded-xl bg-white/95 dark:bg-gray-900/95 border border-gray-200 dark:border-gray-800 shadow-sm p-1">
        <IconBtn label="Zoom out" onClick={() => canvasApi.current?.zoomBy(1 / 1.25)}>
          <ZoomOut className="w-4 h-4" />
        </IconBtn>
        <button onClick={() => canvasApi.current?.setZoom(1)} className="w-14 text-xs tabular-nums text-gray-600 dark:text-gray-300" title="Reset to 100%" data-testid="zoom-level">
          {Math.round(zoom * 100)}%
        </button>
        <IconBtn label="Zoom in" onClick={() => canvasApi.current?.zoomBy(1.25)}>
          <ZoomIn className="w-4 h-4" />
        </IconBtn>
        <IconBtn label="Fit to content (Shift+1)" onClick={() => canvasApi.current?.zoomToFit()}>
          <Maximize className="w-4 h-4" />
        </IconBtn>
        <span className="px-2 text-[11px] text-gray-400 tabular-nums" data-testid="object-count">{store.size} objects</span>
      </div>

      {panel === 'ai' && (
        <AiPanel
          jobs={jobs.map((j) => ({ ...j, undone: aiUndone.has(j.id) }))}
          selectedNotes={selectedNotes}
          editable={editable}
          canComment={commentable}
          me={me}
          onRun={runAi}
          onUndoJob={undoJob}
          onFocus={(r) => canvasApi.current?.zoomToRect(r, 1)}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === 'comments' && (
        <CommentsPanel
          comments={comments}
          members={members}
          me={me}
          role={role}
          api={api}
          boardId={boardId}
          focusObjectId={focusObjectId}
          highlightId={highlightComment}
          objectLabel={objectLabel}
          onFocusObject={(id) => {
            setSelection([id]);
            canvasApi.current?.focusObject(id);
          }}
          onClearFocus={() => setFocusObjectId(null)}
          onChanged={loadComments}
          onClose={() => {
            setPanel(null);
            setHighlightComment(null);
          }}
        />
      )}
      {panel === 'history' && (
        <HistoryPanel api={api} boardId={boardId} editable={editable} onRestore={restoreVersion} onClose={() => setPanel(null)} refreshKey={versionsKey} />
      )}
      {shareOpen && <ShareDialog api={api} boardId={boardId} role={role} me={me} live={uniquePeers} onClose={() => { setShareOpen(false); loadMembers(); }} />}
      {menu && <div className="fixed inset-0 z-10" onClick={() => setMenu(null)} />}
    </div>
  );
}
