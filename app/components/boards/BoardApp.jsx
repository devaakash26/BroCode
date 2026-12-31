"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import * as Y from "yjs";
import toast from "react-hot-toast";
import {
  ArrowLeft,
  Undo2,
  Redo2,
  MessageSquare,
  History,
  Share2,
  Download,
  ZoomIn,
  ZoomOut,
  Sparkles,
  Maximize,
  Trash2,
  Copy,
  Loader2,
  WifiOff,
  Eye,
  MessageSquarePlus,
  BringToFront,
} from "lucide-react";
import { createDocHelpers } from "@/lib/boards/doc";
import {
  canEdit as roleCanEdit,
  canComment as roleCanComment,
  STICKY_COLORS,
} from "@/lib/boards/model";
import { TEMPLATES } from "@/lib/boards/templates";
import useBoardSync, { LOCAL, MyAiEdit, b64 } from "./useBoardSync";
import { createObjectStore } from "./objectStore";
import { contentBounds } from "./render";
import BoardCanvas from "./BoardCanvas";
import BoardToolbar from "./BoardToolbar";
import BoardContextMenu from "./BoardContextMenu";
import { DEFAULT_PENS, PEN_COLORS } from "./tools";
import AiPanel from "./AiPanel";
import Glass, { BrandTile, useGlassLight } from "./Glass";
import CommentsPanel from "./CommentsPanel";
import HistoryPanel from "./HistoryPanel";
import ShareDialog from "./ShareDialog";
import BoardCall from "./BoardCall";
import { exportPNG, exportSVG, exportPDF } from "./exporters";

const helpers = createDocHelpers(Y);

const SHAPE_COLORS = [
  "#ffffff",
  "#e0e7ff",
  "#dcfce7",
  "#fee2e2",
  "#fef9c3",
  "#e2e8f0",
];
const LINE_COLORS = [
  "#475569",
  "#6366f1",
  "#16a34a",
  "#dc2626",
  "#f59e0b",
  "#111827",
];

const ERRORS = {
  not_found: [
    "Board not found",
    "It may have been deleted, or the link is wrong.",
  ],
  forbidden: [
    "You don't have access",
    "Ask the owner to share this board with you.",
  ],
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

function IconBtn({
  active,
  disabled,
  onClick,
  label,
  children,
  className = "",
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={`grid place-items-center w-9 h-9 rounded-full disabled:opacity-35 ${
        active ? "lg-on" : "lg-ink lg-hover"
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
    <div className="relative mr-2">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 rounded-full py-1 pl-1 pr-3 lg-hover"
        aria-label="People on this board"
        data-testid="presence"
      >
        <div className="flex -space-x-2">
          {people.slice(0, 5).map((p) => (
            <div
              key={p.userId}
              title={`${p.name}${p.userId === me?.id ? " (you)" : ""}`}
              className="w-7 h-7 rounded-full grid place-items-center text-[11px] font-bold text-white ring-2 ring-white dark:ring-neutral-800"
              style={{ background: p.color }}
            >
              {(p.name || "?").slice(0, 1).toUpperCase()}
            </div>
          ))}
          {people.length > 5 && (
            <div className="w-7 h-7 rounded-full grid place-items-center text-[10px] font-semibold lg-line lg-ink ring-2 ring-white">
              +{people.length - 5}
            </div>
          )}
        </div>
        <span className="text-xs font-medium lg-soft tabular-nums">
          {people.length}
        </span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <Glass
            deep
            className="lg-pop absolute right-0 top-full mt-4 z-40 w-72 rounded-3xl p-2"
          >
            <div className="flex items-center gap-2 px-3 pb-2 pt-2 text-sm font-semibold">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> Live
              now · {people.length}
            </div>
            <ul className="max-h-72 overflow-y-auto">
              {people.map((p) => (
                <li
                  key={p.userId}
                  className="flex items-center gap-3 px-3 py-2"
                >
                  <span
                    className="w-7 h-7 shrink-0 rounded-full grid place-items-center text-[11px] font-bold text-white"
                    style={{ background: p.color }}
                  >
                    {(p.name || "?").slice(0, 1).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm lg-ink">
                      {p.name}
                      {p.userId === me?.id ? " (you)" : ""}
                    </div>
                    <div className="text-[11px] lg-soft">
                      {String(p.role || "").toLowerCase()}
                    </div>
                  </div>
                  {p.userId !== me?.id && (
                    <button
                      onClick={() => {
                        onJump(p);
                        setOpen(false);
                      }}
                      className="rounded-full px-3 py-1.5 text-xs font-medium lg-ink lg-hover"
                    >
                      Go to
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </Glass>
        </>
      )}
    </div>
  );
}

function StatusPill({ status }) {
  // The board works in every state but "error"; the hint says where edits go.
  const map = {
    loading: ["bg-neutral-400", "Loading…"],
    connecting: ["bg-neutral-400", "Connecting…"],
    waking: [
      "bg-amber-500",
      "Starting live sync",
      "You can keep working. Edits are kept on this device and sync once the live server answers.",
    ],
    unreachable: [
      "bg-amber-500",
      "Live sync is down",
      "The live server isn't answering. Edits are kept on this device and sync when it's back.",
    ],
    synced: ["bg-emerald-500", "Live"],
    unsaved: [
      "bg-amber-500",
      "Live, saving delayed",
      "Everyone here sees your edits. They are also kept on this device until the server can save them.",
    ],
    offline: [
      "bg-neutral-400",
      "Offline",
      "Edits are kept on this device and sync when you reconnect.",
    ],
    degraded: [
      "bg-amber-500",
      "Sync error, retrying",
      "Edits are kept on this device until the live server recovers.",
    ],
    misconfigured: [
      "bg-rose-500",
      "Live sync isn't set up",
      "The live server needs the same NEXTAUTH_SECRET as the website. Until then, edits stay on this device and others can't see them.",
    ],
    error: ["bg-rose-500", "Error"],
  };
  const [dot, text, hint] = map[status] || map.loading;
  const busy = ["loading", "connecting", "waking"].includes(status);
  return (
    <span
      role="status"
      title={hint}
      data-testid="sync-status"
      data-status={status}
      className="inline-flex items-center gap-2 whitespace-nowrap rounded-full lg-fill px-3 py-1.5 text-xs font-medium lg-soft"
    >
      {busy ? (
        <Loader2 className="h-3 w-3 animate-spin" />
      ) : status === "offline" || status === "unreachable" ? (
        <WifiOff className="h-3 w-3" />
      ) : (
        <span className={`h-2 w-2 rounded-full ${dot}`} />
      )}
      {text}
    </span>
  );
}

export default function BoardApp({ boardId }) {
  const search = useSearchParams();
  const token = search.get("token") || null;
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
    () =>
      new Y.UndoManager(helpers.objectsOf(doc), {
        trackedOrigins: new Set([LOCAL, MyAiEdit]),
        captureTimeout: 500,
      }),
    [doc],
  );
  const [undoState, setUndoState] = useState({ undo: false, redo: false });
  useEffect(() => {
    const upd = () =>
      setUndoState({ undo: undo.canUndo(), redo: undo.canRedo() });
    undo.on("stack-item-added", upd);
    undo.on("stack-item-popped", upd);
    undo.on("stack-cleared", upd);
    return () => {
      undo.off("stack-item-added", upd);
      undo.off("stack-item-popped", upd);
      undo.off("stack-cleared", upd);
    };
  }, [undo]);

  const rootRef = useRef(null);
  useGlassLight(rootRef);
  const canvasApi = useRef(null);
  const [tool, setTool] = useState("select");
  const [selection, setSelection] = useState([]);
  const [stickyColor, setStickyColor] = useState(STICKY_COLORS[0]);
  const [panel, setPanel] = useState(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [pens, setPens] = useState(DEFAULT_PENS);
  const setPen = useCallback(
    (kind, patch) =>
      setPens((p) => ({ ...p, [kind]: { ...p[kind], ...patch } })),
    [],
  );
  const [ctxMenu, setCtxMenu] = useState(null); // { x, y, ids }
  const closeCtxMenu = useCallback(() => setCtxMenu(null), []);
  const [menu, setMenu] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [title, setTitle] = useState("");
  const [editingTitle, setEditingTitle] = useState(false);
  const [jobs, setJobs] = useState([]);
  const [comments, setComments] = useState([]);
  const [members, setMembers] = useState([]);
  const [focusObjectId, setFocusObjectId] = useState(null);
  const [highlightComment, setHighlightComment] = useState(
    search.get("comment"),
  );
  const [versionsKey, setVersionsKey] = useState(0);
  const [aiUndone, setAiUndone] = useState(() => new Set());

  useEffect(() => {
    if (board?.title) setTitle(board.title);
  }, [board?.title]);

  // AI jobs reverted by anyone are recorded in the doc, so every client knows.
  useEffect(() => {
    const m = doc.getMap("aiUndone");
    const upd = () =>
      setAiUndone(new Set([...m.keys()].filter((k) => m.get(k))));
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
  const announced = useRef(null); // finished AI jobs I've been told about; null until the first load
  const loadJobs = useCallback(async () => {
    try {
      const { jobs: list } = await api(`/api/boards/${boardId}/ai`);
      if (!announced.current)
        announced.current = new Set(
          list
            .filter((j) => j.status === "DONE" || j.status === "FAILED")
            .map((j) => j.id),
        );
      setJobs(list);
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
    if (fitted.current || status === "loading" || status === "error") return;
    // Usually the saved board is already here; an empty one waits for the server.
    if (store.size || status === "synced") {
      fitted.current = true;
      requestAnimationFrame(() => canvasApi.current?.zoomToFit());
    }
  }, [status, store, version]);

  // Deep link from a mention notification: open the thread and show its object.
  const deepLinked = useRef(false);
  useEffect(() => {
    if (
      deepLinked.current ||
      !highlightComment ||
      !comments.length ||
      !fitted.current
    )
      return;
    deepLinked.current = true;
    const c = comments.find((x) => x.id === highlightComment);
    setPanel("comments");
    if (c?.objectId) {
      setFocusObjectId(c.objectId);
      canvasApi.current?.focusObject(c.objectId);
    }
  }, [highlightComment, comments, status, version]);

  // ── Realtime events ────────────────────────────────────────────────────────
  useEffect(() => {
    const offEvent = sync.on("event", (e) => {
      if (e.type === "comments") {
        loadComments();
        if (me && e.notify?.includes(me.id))
          toast(`${e.byName || "Someone"} mentioned you: “${e.snippet}”`, {
            icon: "💬",
            duration: 6000,
          });
      } else if (e.type === "versions") setVersionsKey((k) => k + 1);
      else if (e.type === "meta" && e.title) setTitle(e.title);
      else if (e.type === "role") {
        toast(`Your access changed to ${String(e.role).toLowerCase()}`);
        loadMembers();
      }
    });
    const offAi = sync.on("ai", (job) => {
      setJobs((cur) => {
        const i = cur.findIndex((j) => j.id === job.id);
        if (i === -1) return [job, ...cur];
        const next = [...cur];
        next[i] = { ...next[i], ...job };
        return next;
      });
    });
    return () => {
      offEvent();
      offAi();
    };
  }, [sync, me, loadComments, loadMembers]);

  // Progress normally arrives over the socket. Poll as well while something is
  // running, so a dropped connection can't leave a job spinning forever.
  const aiActive = jobs.some(
    (j) => j.status === "QUEUED" || j.status === "RUNNING",
  );
  useEffect(() => {
    if (!aiActive) return undefined;
    const t = setInterval(loadJobs, status === "synced" ? 10_000 : 4000);
    return () => clearInterval(t);
  }, [aiActive, status, loadJobs]);

  // Announce my finished jobs once, however the news arrived.
  useEffect(() => {
    if (!announced.current || !me) return;
    for (const job of jobs) {
      if (
        job.userId !== me.id ||
        (job.status !== "DONE" && job.status !== "FAILED") ||
        announced.current.has(job.id)
      )
        continue;
      announced.current.add(job.id);
      if (job.status === "FAILED") {
        toast.error(job.error || "AI request failed");
        continue;
      }
      toast.success(job.message || "AI result added to the board");
      if (job.result?.focus) canvasApi.current?.zoomToRect(job.result.focus, 1);
      if (job.kind === "critique") setPanel("comments");
    }
  }, [jobs, me]);

  useEffect(() => {
    if (error === "read_only") toast.error("You can't edit this board.");
  }, [error]);

  // ── Actions ────────────────────────────────────────────────────────────────
  const selectedObjs = useMemo(
    () => selection.map((id) => store.map.get(id)).filter(Boolean),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selection, version, store],
  );
  const selectedNotes = selectedObjs
    .filter((o) => !["connector", "frame", "pen"].includes(o.type))
    .map((o) => o.id);

  const commentCounts = useMemo(() => {
    const m = new Map();
    for (const c of comments)
      if (!c.parentId && !c.resolved && c.objectId)
        m.set(c.objectId, (m.get(c.objectId) || 0) + 1);
    return m;
  }, [comments]);

  const objectLabel = useCallback(
    (id) => {
      const o = store.map.get(id);
      if (!o) return "deleted object";
      const t = (o.text || "").split("\n")[0].trim();
      return t ? (t.length > 28 ? `${t.slice(0, 26)}…` : t) : o.type;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store, version],
  );

  const runAi = async (kind, extra = {}) => {
    try {
      const c = canvasApi.current?.center() || { x: 0, y: 0 };
      const { job } = await api(`/api/boards/${boardId}/ai`, {
        method: "POST",
        body: { kind, ...extra, x: Math.round(c.x), y: Math.round(c.y) },
      });
      // The socket may already have delivered newer progress for this job.
      setJobs((cur) =>
        cur.some((j) => j.id === job.id) ? cur : [job, ...cur],
      );
      setPanel("ai");
      return true;
    } catch (err) {
      toast.error(err.message);
      return false;
    }
  };

  const undoJob = (job) => {
    doc.transact(() => {
      helpers.revertChangeSet(doc, job.result?.changes, { origin: LOCAL });
      doc.getMap("aiUndone").set(job.id, true);
    }, LOCAL);
    toast.success("AI change undone for everyone (Ctrl+Z to bring it back)");
  };

  const restoreVersion = async (v) => {
    if (
      !window.confirm(
        `Restore “${v.label || "this version"}”? Current content is saved as a version first.`,
      )
    )
      return;
    try {
      await api(`/api/boards/${boardId}/versions`, {
        method: "POST",
        body: { label: `Before restoring ${v.label || "a version"}` },
      });
      const data = await api(`/api/boards/${boardId}/versions/${v.id}`);
      undo.stopCapturing();
      const n = helpers.restoreState(doc, b64.dec(data.state), {
        origin: LOCAL,
      });
      toast.success(`Restored (${n} changes). Press Ctrl+Z to undo.`);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const insertTemplate = (id) => {
    const objs = TEMPLATES[id]?.build() || [];
    if (!objs.length) return;
    const b = contentBounds(objs, new Map());
    const c = canvasApi.current?.center() || { x: 0, y: 0 };
    const dx = Math.round(c.x - (b.x + b.w / 2));
    const dy = Math.round(c.y - (b.y + b.h / 2));
    undo.stopCapturing();
    const res = helpers.createObjects(
      doc,
      objs.map((o) => ({ ...o, x: o.x + dx, y: o.y + dy })),
      { origin: LOCAL, createdBy: me?.id },
    );
    if (res.ids) {
      setSelection(res.ids);
      canvasApi.current?.zoomToRect(
        { x: b.x + dx, y: b.y + dy, w: b.w, h: b.h },
        1,
      );
    }
  };

  const recolor = (color) => {
    doc.transact(() => {
      for (const o of selectedObjs) {
        const m = helpers.objectsOf(doc).get(o.id);
        if (m) helpers.applyFields(m, { color });
      }
    }, LOCAL);
    if (selectedObjs.every((o) => o.type === "sticky")) setStickyColor(color);
  };

  const bringToFront = () => {
    let z = helpers.maxZ(doc);
    doc.transact(() => {
      for (const o of selectedObjs)
        helpers.objectsOf(doc).get(o.id)?.set("z", ++z);
    }, LOCAL);
  };

  const saveTitle = async () => {
    setEditingTitle(false);
    const t = title.trim();
    if (!t || t === board?.title) return setTitle(board?.title || "");
    try {
      await api(`/api/boards/${boardId}`, {
        method: "PATCH",
        body: { title: t },
      });
    } catch (err) {
      toast.error(err.message);
    }
  };

  const doExport = async (kind) => {
    setMenu(null);
    const list = store.list();
    if (!list.length) return toast.error("The board is empty");
    const t = toast.loading(`Exporting ${kind.toUpperCase()}…`);
    try {
      if (kind === "png") await exportPNG(list, title);
      else if (kind === "svg") exportSVG(list, title);
      else await exportPDF(list, title);
      toast.success("Exported", { id: t });
    } catch (err) {
      toast.error(`Export failed: ${err.message}`, { id: t });
    }
  };

  const openComments = useCallback((objectId) => {
    setFocusObjectId(objectId || null);
    setPanel("comments");
  }, []);

  // ── Render ─────────────────────────────────────────────────────────────────
  if (status === "error" && error !== "read_only") {
    const [h, p] = ERRORS[error] || [
      "Something went wrong",
      String(error || "Please refresh the page."),
    ];
    return (
      <div className="lg-ui fixed inset-0 z-40 grid place-items-center bg-neutral-100 dark:bg-neutral-950 p-6">
        <div className="flex max-w-sm flex-col items-center text-center">
          <BrandTile className="mb-6 h-12 w-12 rounded-2xl text-2xl" />
          <h1 className="text-xl font-semibold lg-ink">{h}</h1>
          <p className="mt-2 text-sm lg-soft">{p}</p>
          <Link
            href="/boards"
            className="mt-5 inline-flex items-center gap-2 rounded-full lg-on px-5 py-2.5 text-sm font-medium"
          >
            <ArrowLeft className="w-4 h-4" /> All boards
          </Link>
        </div>
      </div>
    );
  }

  const uniquePeers = [...new Map(peers.map((p) => [p.userId, p])).values()];
  const openThreads = comments.filter((c) => !c.parentId && !c.resolved).length;
  const colors = selectedObjs.every((o) => o.type === "pen")
    ? PEN_COLORS
    : selectedObjs.some((o) => ["connector", "text", "pen"].includes(o.type))
      ? LINE_COLORS
      : selectedObjs.every((o) => o.type === "sticky")
        ? STICKY_COLORS
        : SHAPE_COLORS;

  return (
    <div
      ref={rootRef}
      className="lg-ui fixed inset-0 z-40 bg-neutral-100 lg-ink overflow-hidden"
      data-testid="board-app"
      data-role={role || ""}
    >
      {status === "loading" ? (
        <div className="absolute inset-0 grid place-items-center text-sm lg-soft">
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
          penStyle={pens[tool] || pens.pen}
          onContextMenu={setCtxMenu}
          onViewChange={setZoom}
          apiRef={canvasApi}
        />
      )}

      {/* Top bar */}
      <div className="absolute top-4 left-4 right-4 z-20 flex items-start gap-3 pointer-events-none">
        <Glass
          lens
          className="pointer-events-auto flex h-14 min-w-0 items-center gap-3 rounded-full pl-2.5 pr-3"
        >
          <Link
            href="/boards"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full lg-hover"
            aria-label="All boards"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <BrandTile />
          {editingTitle ? (
            <input
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={saveTitle}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              className="w-56 bg-transparent text-sm font-semibold outline-none border-b border-current lg-ink"
            />
          ) : (
            <button
              onClick={() => editable && setEditingTitle(true)}
              className="max-w-[260px] truncate text-sm font-semibold lg-ink"
              title={editable ? "Rename board" : title}
            >
              {title || "Untitled board"}
            </button>
          )}
          <StatusPill
            status={status === "synced" && !sync.stored ? "unsaved" : status}
          />
          {role && !editable && (
            <span className="inline-flex items-center gap-1 rounded-full whitespace-nowrap lg-fill lg-soft px-3 py-1.5 text-xs font-medium">
              <Eye className="w-3 h-3" />{" "}
              {role === "COMMENTER" ? "Can comment" : "View only"}
            </span>
          )}
        </Glass>

        <div className="flex-1" />

        <Glass
          lens
          className="pointer-events-auto flex h-14 shrink-0 items-center gap-1.5 rounded-full px-2.5"
        >
          <LivePeople
            people={uniquePeers}
            me={me}
            onJump={(p) => {
              // A person may have several tabs open: take their most recent cursor.
              const tabs = new Set(
                peers.filter((x) => x.userId === p.userId).map((x) => x.peerId),
              );
              const c = [...sync.cursors.current.values()]
                .filter((x) => tabs.has(x.peerId) && Number.isFinite(x.x))
                .sort((a, b) => b.at - a.at)[0];
              if (c) canvasApi.current?.panTo(c.x, c.y);
              else toast(`${p.name} hasn't moved their cursor yet`);
            }}
          />
          {sync.socket && me?.peerId && (
            <BoardCall
              socket={sync.socket}
              boardId={boardId}
              peers={peers}
              me={me}
              stageRef={rootRef}
              panelOpen={!!panel}
            />
          )}
          <div className="relative">
            <IconBtn
              label="Comments"
              active={panel === "comments"}
              onClick={() =>
                panel === "comments"
                  ? setPanel(null)
                  : openComments(selection.length === 1 ? selection[0] : null)
              }
            >
              <MessageSquare className="w-4 h-4" />
            </IconBtn>
            {openThreads > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-white text-[10px] font-bold grid place-items-center">
                {openThreads}
              </span>
            )}
          </div>
          <IconBtn
            label="Version history"
            active={panel === "history"}
            onClick={() => setPanel(panel === "history" ? null : "history")}
          >
            <History className="w-4 h-4" />
          </IconBtn>
          <div className="relative">
            <IconBtn
              label="Export"
              active={menu === "export"}
              onClick={() => setMenu(menu === "export" ? null : "export")}
            >
              <Download className="w-4 h-4" />
            </IconBtn>
            {menu === "export" && (
              <Glass
                lens
                className="lg-pop absolute right-0 top-full mt-4 w-48 rounded-3xl p-2 text-sm"
              >
                {["png", "svg", "pdf"].map((k) => (
                  <button
                    key={k}
                    onClick={() => doExport(k)}
                    className="w-full rounded-2xl text-left px-4 py-2.5 lg-hover"
                  >
                    Export as {k.toUpperCase()}
                  </button>
                ))}
              </Glass>
            )}
          </div>
          <button
            onClick={() => setShareOpen(true)}
            className="ml-1.5 inline-flex h-9 items-center gap-2 rounded-full lg-on px-5 text-sm font-medium"
          >
            <Share2 className="w-4 h-4" /> Share
          </button>
        </Glass>
      </div>

      <BoardToolbar
        tool={tool}
        setTool={setTool}
        editable={editable}
        pens={pens}
        setPen={setPen}
        stickyColor={stickyColor}
        setStickyColor={setStickyColor}
        onTemplate={insertTemplate}
        aiOpen={panel === "ai"}
        onToggleAi={() => setPanel(panel === "ai" ? null : "ai")}
      />

      {/* Selection toolbar */}
      {selectedObjs.length > 0 && (
        <Glass
          lens
          className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex h-14 max-[1200px]:bottom-20 items-center gap-1.5 whitespace-nowrap rounded-full px-3"
        >
          <span className="text-xs font-medium lg-soft pl-2 pr-1">
            {selectedObjs.length} selected
          </span>
          {editable && (
            <>
              <div className="w-px h-5 lg-line mx-1" />
              {colors.map((c) => (
                <button
                  key={c}
                  onClick={() => recolor(c)}
                  className="w-5 h-5 rounded-full border lg-bd"
                  style={{ background: c }}
                  aria-label={`Colour ${c}`}
                />
              ))}
              <div className="w-px h-5 lg-line mx-1" />
            </>
          )}
          {commentable && selectedObjs.length === 1 && (
            <IconBtn
              label="Comment"
              onClick={() => openComments(selectedObjs[0].id)}
            >
              <MessageSquarePlus className="w-4 h-4" />
            </IconBtn>
          )}
          {editable && selectedNotes.length >= 2 && (
            <button
              onClick={() => runAi("cluster", { ids: selectedNotes })}
              className="inline-flex items-center h-9 gap-1.5 rounded-full lg-on text-xs font-medium px-4"
            >
              <Sparkles className="w-3.5 h-3.5" /> Cluster with AI
            </button>
          )}
          {editable && (
            <>
              <IconBtn label="Bring to front" onClick={bringToFront}>
                <BringToFront className="w-4 h-4" />
              </IconBtn>
              <IconBtn
                label="Duplicate (Ctrl+D)"
                onClick={() => canvasApi.current?.duplicateSelection()}
              >
                <Copy className="w-4 h-4" />
              </IconBtn>
              <IconBtn
                label="Delete (Del)"
                onClick={() => canvasApi.current?.deleteSelection()}
              >
                <Trash2 className="w-4 h-4 text-rose-600 dark:text-rose-300" />
              </IconBtn>
            </>
          )}
        </Glass>
      )}

      {/* Zoom */}
      <Glass
        lens
        className="absolute bottom-4 left-4 z-20 flex h-12 items-center gap-0.5 rounded-full px-1.5"
      >
        <IconBtn
          label="Zoom out"
          onClick={() => canvasApi.current?.zoomBy(1 / 1.25)}
        >
          <ZoomOut className="w-4 h-4" />
        </IconBtn>
        <button
          onClick={() => canvasApi.current?.setZoom(1)}
          className="h-9 w-14 rounded-full text-xs font-medium tabular-nums lg-soft lg-hover"
          title="Reset to 100%"
          data-testid="zoom-level"
        >
          {Math.round(zoom * 100)}%
        </button>
        <IconBtn
          label="Zoom in"
          onClick={() => canvasApi.current?.zoomBy(1.25)}
        >
          <ZoomIn className="w-4 h-4" />
        </IconBtn>
        <IconBtn
          label="Fit to content (Shift+1)"
          onClick={() => canvasApi.current?.zoomToFit()}
        >
          <Maximize className="w-4 h-4" />
        </IconBtn>
        {editable && (
          <>
            <div className="w-px h-5 lg-line mx-1" />
            <IconBtn
              label="Undo (Ctrl+Z)"
              disabled={!undoState.undo}
              onClick={() => undo.undo()}
            >
              <Undo2 className="w-4 h-4" />
            </IconBtn>
            <IconBtn
              label="Redo (Ctrl+Shift+Z)"
              disabled={!undoState.redo}
              onClick={() => undo.redo()}
            >
              <Redo2 className="w-4 h-4" />
            </IconBtn>
          </>
        )}
        <span
          className="hidden whitespace-nowrap pl-2 pr-3 text-xs min-[1400px]:inline lg-soft tabular-nums"
          data-testid="object-count"
        >
          {store.size} objects
        </span>
      </Glass>

      {panel === "ai" && (
        <AiPanel
          jobs={jobs.map((j) => ({ ...j, undone: aiUndone.has(j.id) }))}
          selectedNotes={selectedNotes}
          hasContent={store.size > 0}
          editable={editable}
          canComment={commentable}
          me={me}
          onRun={runAi}
          onUndoJob={undoJob}
          onFocus={(r) => canvasApi.current?.zoomToRect(r, 1)}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === "comments" && (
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
      {panel === "history" && (
        <HistoryPanel
          api={api}
          boardId={boardId}
          editable={editable}
          onRestore={restoreVersion}
          onClose={() => setPanel(null)}
          refreshKey={versionsKey}
        />
      )}
      {shareOpen && (
        <ShareDialog
          api={api}
          boardId={boardId}
          role={role}
          me={me}
          live={uniquePeers}
          socket={sync.socket}
          onClose={() => {
            setShareOpen(false);
            loadMembers();
          }}
        />
      )}
      {ctxMenu && (
        <BoardContextMenu
          at={ctxMenu}
          onClose={closeCtxMenu}
          editable={editable}
          canComment={commentable}
          tool={tool}
          setTool={setTool}
          pens={pens}
          setPen={setPen}
          selected={ctxMenu.ids.map((id) => store.map.get(id)).filter(Boolean)}
          undoState={undoState}
          actions={{
            edit: () => canvasApi.current?.edit(ctxMenu.ids[0]),
            comment: () => openComments(ctxMenu.ids[0]),
            cluster:
              selectedNotes.length >= 2
                ? () => runAi("cluster", { ids: selectedNotes })
                : null,
            duplicate: () => canvasApi.current?.duplicateSelection(),
            front: bringToFront,
            remove: () => canvasApi.current?.deleteSelection(),
            ai: () => setPanel("ai"),
            undo: () => undo.undo(),
            redo: () => undo.redo(),
            selectAll: () => canvasApi.current?.selectAll(),
            fit: () => canvasApi.current?.zoomToFit(),
          }}
        />
      )}
      {menu && (
        <div className="fixed inset-0 z-10" onClick={() => setMenu(null)} />
      )}
    </div>
  );
}
