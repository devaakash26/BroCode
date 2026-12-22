"use client";

import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { setText } from "@/lib/boards/doc";
import { DEFAULTS, MAX_POINTS } from "@/lib/boards/model";
import {
  drawObject,
  drawGrid,
  drawSelectionBox,
  connectorEnds,
  connectorPath,
  labelPoint,
  distToPath,
  bboxOf,
  contentBounds,
  HANDLE_PX,
  SEL_COLOR,
  FONT,
  layoutText,
  textPad,
  distToPen,
  drawStroke,
} from "./render";
import { LOCAL } from "./useBoardSync";

const MIN_Z = 0.05;
const MAX_Z = 4;
const CURSOR_TTL = 15000;
const CREATE_TOOLS = new Set([
  "sticky",
  "rect",
  "ellipse",
  "diamond",
  "cylinder",
  "text",
  "frame",
]);
const DRAW_TOOLS = new Set(["pen", "marker"]);
const FIT = { top: 96, right: 48, bottom: 92, left: 112 }; // room taken by the floating toolbars
const ERASER_PX = 9;
const IS_MAC =
  typeof navigator !== "undefined" && /Mac/i.test(navigator.platform || "");
const TOOL_KEYS = {
  v: "select",
  h: "hand",
  p: "pen",
  m: "marker",
  e: "eraser",
  s: "sticky",
  r: "rect",
  o: "ellipse",
  d: "diamond",
  b: "cylinder",
  t: "text",
  c: "connector",
  a: "connector",
  f: "frame",
};

const clampZ = (z) => Math.min(MAX_Z, Math.max(MIN_Z, z));
const isTyping = (el) =>
  el &&
  (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
const inside = (p, b) =>
  p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
const normRect = (a, b) => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(b.x - a.x),
  h: Math.abs(b.y - a.y),
});
const intersects = (a, b) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const contains = (outer, o) =>
  o.x >= outer.x &&
  o.y >= outer.y &&
  o.x + o.w <= outer.x + outer.w &&
  o.y + o.h <= outer.y + outer.h;

/** Drops points that don't change the line's shape (Ramer–Douglas–Peucker). */
function simplify(pts, eps) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let far = -1;
    let max = eps;
    for (let i = a + 1; i < b; i++) {
      const d = distToPath(pts[i], [pts[a], pts[b]]);
      if (d > max) {
        max = d;
        far = i;
      }
    }
    if (far > 0) {
      keep[far] = 1;
      stack.push([a, far], [far, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** A finished stroke as object fields: a box plus its path normalised to that box. */
function strokeFields(raw, z, style) {
  let eps = 0.6 / z;
  let pts = simplify(raw, eps);
  while (pts.length * 2 > MAX_POINTS) pts = simplify(raw, (eps *= 1.6));
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const w = Math.max(1, Math.max(...xs) - x);
  const h = Math.max(1, Math.max(...ys) - y);
  return {
    type: "pen",
    x,
    y,
    w,
    h,
    points: pts.flatMap((p) => [(p.x - x) / w, (p.y - y) / h]),
    color: style.color,
    stroke: style.width,
    opacity: style.opacity,
  };
}

function editFont(o, z, ctx) {
  if (o.type === "text") return (o.fontSize || 20) * z;
  if (o.type === "frame" || o.type === "connector") return 15;
  if (o.type === "sticky") {
    const { fs } = layoutText(ctx, o, {
      maxFs: Math.max(12, Math.min(28, o.w / 8)),
      pad: 14,
      fit: true,
    });
    return fs * z;
  }
  return 18 * z;
}

export default function BoardCanvas({
  store,
  doc,
  helpers,
  editable,
  canComment,
  me,
  peers,
  sync,
  tool,
  setTool,
  selection,
  setSelection,
  undo,
  commentCounts,
  onOpenComments,
  stickyColor,
  penStyle,
  onContextMenu,
  onViewChange,
  apiRef,
}) {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const view = useRef({ ox: 0, oy: 0, z: 1 });
  const size = useRef({ w: 0, h: 0, dpr: 1 });
  const dirty = useRef(true);
  const sel = useRef(new Set());
  const mode = useRef(null);
  const space = useRef(false);
  const pointer = useRef(null);
  const editingRef = useRef(null);
  const peerMap = useRef(new Map());
  const counts = useRef(new Map());
  const [editing, setEditing] = useState(null);
  const [, setTick] = useState(0);
  const [cursorStyle, setCursorStyle] = useState("default");

  const redraw = useCallback(() => {
    dirty.current = true;
  }, []);

  useEffect(() => {
    sel.current = new Set(selection);
    redraw();
  }, [selection, redraw]);
  useEffect(() => {
    peerMap.current = new Map(peers.map((p) => [p.peerId, p]));
    redraw();
  }, [peers, redraw]);
  useEffect(() => {
    counts.current = commentCounts || new Map();
    redraw();
  }, [commentCounts, redraw]);
  useEffect(() => store.subscribe(redraw), [store, redraw]);
  useEffect(() => {
    const offs = [sync.on("cursor", redraw), sync.on("peerLeft", redraw)];
    return () => offs.forEach((f) => f());
  }, [sync, redraw]);
  useEffect(() => {
    editingRef.current = editing;
    redraw();
  }, [editing, redraw]);

  const viewChanged = useCallback(() => {
    dirty.current = true;
    setTick((t) => t + 1);
    onViewChange?.(view.current.z);
  }, [onViewChange]);

  // ── Geometry helpers ───────────────────────────────────────────────────────
  const toWorld = useCallback((e) => {
    const r = canvasRef.current.getBoundingClientRect();
    const { ox, oy, z } = view.current;
    return {
      x: (e.clientX - r.left - ox) / z,
      y: (e.clientY - r.top - oy) / z,
    };
  }, []);

  const hitBadge = (p) => {
    const z = view.current.z;
    for (const [id, n] of counts.current) {
      const o = store.map.get(id);
      if (!o || !n) continue;
      const b = bboxOf(o, store.map);
      if (Math.hypot(p.x - (b.x + b.w), p.y - b.y) <= 13 / z) return id;
    }
    return null;
  };

  const hitObject = (p) => {
    const list = store.list();
    const z = view.current.z;
    const tol = 7 / z;
    for (let i = list.length - 1; i >= 0; i--) {
      const o = list[i];
      if (o.type === "connector") {
        if (distToPath(p, connectorPath(o, store.map)) <= tol) return o;
      } else if (o.type === "pen") {
        if (distToPen(p, o) <= tol + (o.stroke || 4) / 2) return o;
      } else if (o.type === "frame") {
        const title = {
          x: o.x,
          y: o.y - 32 / z,
          w: Math.max(160 / z, Math.min(o.w, 400)),
          h: 32 / z,
        };
        const nearEdge =
          inside(p, {
            x: o.x - tol,
            y: o.y - tol,
            w: o.w + tol * 2,
            h: o.h + tol * 2,
          }) &&
          !inside(p, {
            x: o.x + tol,
            y: o.y + tol,
            w: o.w - tol * 2,
            h: o.h - tol * 2,
          });
        if (inside(p, title) || nearEdge) return o;
      } else if (inside(p, o)) return o;
    }
    return null;
  };

  // Dragging the eraser rubs out strokes and arrows. Shapes and notes need a
  // direct click, so erasing a line drawn over a shape never takes the shape.
  const eraseAlong = (m, p) => {
    const r = ERASER_PX / view.current.z;
    const steps = Math.min(
      200,
      Math.max(1, Math.ceil(Math.hypot(p.x - m.cur.x, p.y - m.cur.y) / r)),
    );
    for (let s = 1; s <= steps; s++) {
      const q = {
        x: m.cur.x + ((p.x - m.cur.x) * s) / steps,
        y: m.cur.y + ((p.y - m.cur.y) * s) / steps,
      };
      for (const o of store.map.values()) {
        if (m.hits.has(o.id)) continue;
        if (
          o.type === "pen"
            ? distToPen(q, o) <= r + (o.stroke || 4) / 2
            : o.type === "connector" &&
              distToPath(q, connectorPath(o, store.map)) <= r
        )
          m.hits.add(o.id);
      }
    }
    m.cur = p;
  };

  const handleAt = (p) => {
    if (sel.current.size !== 1 || !editable) return null;
    const o = store.map.get([...sel.current][0]);
    if (!o) return null;
    const r = (HANDLE_PX + 4) / view.current.z;
    if (o.type === "connector") {
      const [a, b] = connectorEnds(o, store.map);
      if (Math.hypot(p.x - a.x, p.y - a.y) <= r) return { o, h: "a" };
      if (Math.hypot(p.x - b.x, p.y - b.y) <= r) return { o, h: "b" };
      return null;
    }
    const pad = 4 / view.current.z;
    const corners = {
      nw: { x: o.x - pad, y: o.y - pad },
      ne: { x: o.x + o.w + pad, y: o.y - pad },
      sw: { x: o.x - pad, y: o.y + o.h + pad },
      se: { x: o.x + o.w + pad, y: o.y + o.h + pad },
    };
    for (const [h, c] of Object.entries(corners))
      if (Math.abs(p.x - c.x) <= r && Math.abs(p.y - c.y) <= r) return { o, h };
    return null;
  };

  // ── Edits (all LOCAL so they're mine to undo) ──────────────────────────────
  const ymap = (id) => helpers.objectsOf(doc).get(id);
  const patch = (changes) => {
    doc.transact(() => {
      for (const [id, f] of changes) {
        const m = ymap(id);
        if (m) helpers.applyFields(m, f);
      }
    }, LOCAL);
  };

  const createAt = (fields) => {
    const res = helpers.createObjects(doc, [fields], {
      origin: LOCAL,
      createdBy: me?.id,
    });
    return res.ids?.[0];
  };

  const deleteSelection = () => {
    if (!editable || !sel.current.size) return;
    helpers.deleteObjects(doc, [...sel.current], { origin: LOCAL });
    setSelection([]);
  };

  const cancelDraft = () => {
    if (!["draw", "erase", "create", "connect"].includes(mode.current?.kind))
      return false;
    mode.current = null;
    redraw();
    return true;
  };

  const duplicateSelection = () => {
    if (!editable || !sel.current.size) return;
    const src = [...sel.current]
      .map((id) => store.map.get(id))
      .filter((o) => o && o.type !== "connector");
    const z0 = helpers.maxZ(doc);
    const res = helpers.createObjects(
      doc,
      src.map((o, i) => ({
        ...o,
        id: undefined,
        x: o.x + 30,
        y: o.y + 30,
        z: z0 + 1 + i,
      })),
      { origin: LOCAL, createdBy: me?.id },
    );
    if (res.ids) setSelection(res.ids);
  };

  // ── Camera ─────────────────────────────────────────────────────────────────
  const zoomAt = useCallback(
    (sx, sy, nz) => {
      const v = view.current;
      const z = clampZ(nz);
      const wx = (sx - v.ox) / v.z;
      const wy = (sy - v.oy) / v.z;
      view.current = { z, ox: sx - wx * z, oy: sy - wy * z };
      viewChanged();
    },
    [viewChanged],
  );

  const zoomToRect = useCallback(
    (b, maxZ = 1.25) => {
      const { w, h } = size.current;
      if (!b || !w) return;
      // Fit between the toolbars that float over the canvas, not under them.
      const fw = Math.max(80, w - FIT.left - FIT.right);
      const fh = Math.max(80, h - FIT.top - FIT.bottom);
      const z = clampZ(
        Math.min(maxZ, fw / Math.max(1, b.w), fh / Math.max(1, b.h)),
      );
      view.current = {
        z,
        ox: FIT.left + fw / 2 - (b.x + b.w / 2) * z,
        oy: FIT.top + fh / 2 - (b.y + b.h / 2) * z,
      };
      viewChanged();
    },
    [viewChanged],
  );

  useImperativeHandle(apiRef, () => ({
    zoomToFit: () => {
      const b = contentBounds(store.list(), store.map);
      if (b) zoomToRect(b, 1);
      else {
        view.current = { z: 1, ox: size.current.w / 2, oy: size.current.h / 2 };
        viewChanged();
      }
    },
    zoomToRect,
    zoomBy: (f) =>
      zoomAt(size.current.w / 2, size.current.h / 2, view.current.z * f),
    setZoom: (z) => zoomAt(size.current.w / 2, size.current.h / 2, z),
    center: () => {
      const { ox, oy, z } = view.current;
      return {
        x: (size.current.w / 2 - ox) / z,
        y: (size.current.h / 2 - oy) / z,
      };
    },
    panTo: (x, y) => {
      const { z } = view.current;
      view.current = {
        z,
        ox: size.current.w / 2 - x * z,
        oy: size.current.h / 2 - y * z,
      };
      viewChanged();
    },
    edit: (id) => setEditing(id),
    focusObject: (id) => {
      const o = store.map.get(id);
      if (o) zoomToRect(bboxOf(o, store.map), 1);
    },
    deleteSelection,
    duplicateSelection,
    selectAll: () => setSelection([...store.map.keys()]),
  }));

  // ── Rendering ──────────────────────────────────────────────────────────────
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    const resize = () => {
      const r = wrap.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      size.current = { w: r.width, h: r.height, dpr };
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
      canvas.style.width = `${r.width}px`;
      canvas.style.height = `${r.height}px`;
      dirty.current = true;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let raf;
    let lastSweep = 0;
    const frame = (t) => {
      raf = requestAnimationFrame(frame);
      if (t - lastSweep > 1000) {
        lastSweep = t;
        const now = Date.now();
        for (const [id, c] of sync.cursors.current)
          if (now - c.at > CURSOR_TTL) sync.cursors.current.delete(id);
        dirty.current = true;
      }
      if (!dirty.current) return;
      dirty.current = false;
      paint();
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function paint() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const { w, h, dpr } = size.current;
    const { ox, oy, z } = view.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#f4f4f3";
    ctx.fillRect(0, 0, w, h);
    drawGrid(ctx, { ox, oy, z, width: w, height: h });
    ctx.setTransform(dpr * z, 0, 0, dpr * z, ox * dpr, oy * dpr);

    const list = store.list();
    const byId = store.map;
    const vx0 = -ox / z;
    const vy0 = -oy / z;
    const vx1 = (w - ox) / z;
    const vy1 = (h - oy) / z;
    const env = {
      z,
      byId,
      editingId: editingRef.current,
      shadows: z > 0.45 && list.length < 1500,
    };
    const visible = (b, extra = 0) =>
      !(
        b.x > vx1 ||
        b.y - extra > vy1 ||
        b.x + b.w < vx0 ||
        b.y + b.h < vy0 - extra
      );
    const erasing = mode.current?.kind === "erase" ? mode.current.hits : null;
    for (const o of list) {
      const b = o.type === "connector" ? bboxOf(o, byId) : o;
      if (!visible(b, o.type === "frame" ? 40 / z : 8 + (o.stroke || 0)))
        continue;
      if (erasing?.has(o.id)) ctx.globalAlpha = 0.2;
      drawObject(ctx, o, env);
      ctx.globalAlpha = 1;
    }

    // Comment badges
    for (const [id, n] of counts.current) {
      const o = byId.get(id);
      if (!o || !n) continue;
      const b = bboxOf(o, byId);
      const cx = b.x + b.w;
      const cy = b.y;
      const r = 11 / z;
      ctx.fillStyle = "#f59e0b";
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.font = `700 ${11 / z}px ${FONT}`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(n), cx, cy + 0.5 / z);
      ctx.textAlign = "left";
    }

    // Other people's selections
    for (const [peerId, c] of sync.cursors.current) {
      const p = peerMap.current.get(peerId);
      if (!p || !c.sel?.length) continue;
      for (const id of c.sel) {
        const o = byId.get(id);
        if (o) drawSelectionBox(ctx, bboxOf(o, byId), z, p.color);
      }
    }

    // My selection
    for (const id of sel.current) {
      const o = byId.get(id);
      if (!o) continue;
      if (o.type === "connector") {
        const [a, b] = connectorEnds(o, byId);
        ctx.fillStyle = "#fff";
        ctx.strokeStyle = SEL_COLOR;
        ctx.lineWidth = 2 / z;
        for (const pt of [a, b]) {
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, HANDLE_PX / 2 / z + 1 / z, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        continue;
      }
      drawSelectionBox(ctx, o, z);
      if (sel.current.size === 1 && editable) {
        const hs = HANDLE_PX / z;
        const pad = 4 / z;
        ctx.fillStyle = "#fff";
        ctx.strokeStyle = SEL_COLOR;
        ctx.lineWidth = 1.5 / z;
        for (const [hx, hy] of [
          [o.x - pad, o.y - pad],
          [o.x + o.w + pad, o.y - pad],
          [o.x - pad, o.y + o.h + pad],
          [o.x + o.w + pad, o.y + o.h + pad],
        ]) {
          ctx.fillRect(hx - hs / 2, hy - hs / 2, hs, hs);
          ctx.strokeRect(hx - hs / 2, hy - hs / 2, hs, hs);
        }
      }
    }

    const m = mode.current;
    if (m?.kind === "draw") drawStroke(ctx, m.pts, m.style);
    if (m?.kind === "erase") {
      ctx.fillStyle = "rgba(100,116,139,0.25)";
      ctx.strokeStyle = "#64748b";
      ctx.lineWidth = 1.5 / z;
      ctx.beginPath();
      ctx.arc(m.cur.x, m.cur.y, ERASER_PX / z, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    if (m?.kind === "marquee" && m.rect) {
      ctx.fillStyle = "rgba(234,88,12,0.08)";
      ctx.strokeStyle = SEL_COLOR;
      ctx.lineWidth = 1 / z;
      ctx.fillRect(m.rect.x, m.rect.y, m.rect.w, m.rect.h);
      ctx.strokeRect(m.rect.x, m.rect.y, m.rect.w, m.rect.h);
    }
    if (m?.kind === "create" && m.rect) {
      ctx.setLineDash([6 / z, 4 / z]);
      ctx.strokeStyle = SEL_COLOR;
      ctx.lineWidth = 1.5 / z;
      ctx.strokeRect(m.rect.x, m.rect.y, m.rect.w, m.rect.h);
      ctx.setLineDash([]);
    }
    if ((m?.kind === "connect" || m?.kind === "endpoint") && m.cur) {
      ctx.strokeStyle = SEL_COLOR;
      ctx.lineWidth = 2 / z;
      ctx.setLineDash([6 / z, 4 / z]);
      ctx.beginPath();
      ctx.moveTo(m.anchor.x, m.anchor.y);
      ctx.lineTo(m.cur.x, m.cur.y);
      ctx.stroke();
      ctx.setLineDash([]);
      if (m.target) drawSelectionBox(ctx, m.target, z, "#22c55e");
    }

    // Live cursors with names
    for (const [peerId, c] of sync.cursors.current) {
      const p = peerMap.current.get(peerId);
      if (!p || c.x == null || c.y == null) continue;
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.scale(1 / z, 1 / z);
      ctx.fillStyle = p.color;
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, 17);
      ctx.lineTo(4.5, 13);
      ctx.lineTo(8, 20.5);
      ctx.lineTo(10.5, 19.3);
      ctx.lineTo(7, 12);
      ctx.lineTo(12.5, 12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.font = `600 12px ${FONT}`;
      const label = p.name || "Guest";
      const tw = ctx.measureText(label).width;
      ctx.fillRect(13, 17, tw + 12, 20);
      ctx.fillStyle = "#fff";
      ctx.textBaseline = "middle";
      ctx.fillText(label, 19, 27.5);
      ctx.restore();
    }
  }

  // ── Wheel: pan, pinch/ctrl-wheel zoom ─────────────────────────────────────
  useEffect(() => {
    const el = canvasRef.current;
    const onWheel = (e) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        zoomAt(
          e.clientX - r.left,
          e.clientY - r.top,
          view.current.z * Math.exp(-e.deltaY * 0.0085),
        );
      } else {
        const k = e.deltaMode === 1 ? 16 : 1;
        view.current = {
          ...view.current,
          ox: view.current.ox - e.deltaX * k,
          oy: view.current.oy - e.deltaY * k,
        };
        viewChanged();
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt, viewChanged]);

  // ── Pointer interactions ───────────────────────────────────────────────────
  const sendSel = () =>
    sync.sendCursor(
      {
        x: pointer.current?.x ?? null,
        y: pointer.current?.y ?? null,
        sel: [...sel.current],
      },
      true,
    );

  const onPointerDown = (e) => {
    if (editing) setEditing(null);
    // Right-click (and Ctrl+click on a Mac) opens the tool menu, see onContextMenu.
    if (e.button === 2 || (IS_MAC && e.button === 0 && e.ctrlKey)) return;
    canvasRef.current.setPointerCapture(e.pointerId);
    const p = toWorld(e);
    const panning = e.button === 1 || tool === "hand" || space.current;
    if (panning) {
      mode.current = {
        kind: "pan",
        sx: e.clientX,
        sy: e.clientY,
        ox: view.current.ox,
        oy: view.current.oy,
      };
      setCursorStyle("grabbing");
      return;
    }
    if (e.button !== 0) return;
    undo?.stopCapturing();

    if (editable && DRAW_TOOLS.has(tool)) {
      mode.current = { kind: "draw", pts: [p], style: penStyle };
      redraw();
      return;
    }
    if (editable && tool === "eraser") {
      mode.current = { kind: "erase", start: p, cur: p, hits: new Set() };
      eraseAlong(mode.current, p);
      redraw();
      return;
    }

    const badge = hitBadge(p);
    if (badge) {
      onOpenComments?.(badge);
      return;
    }

    if (editable && CREATE_TOOLS.has(tool)) {
      mode.current = { kind: "create", type: tool, start: p, rect: null };
      return;
    }
    if (editable && tool === "connector") {
      const from = hitObject(p);
      const src = from && from.type !== "connector" ? from : null;
      mode.current = {
        kind: "connect",
        from: src,
        anchor: src ? { x: src.x + src.w / 2, y: src.y + src.h / 2 } : p,
        cur: p,
        target: null,
      };
      return;
    }

    const handle = handleAt(p);
    if (handle) {
      if (handle.o.type === "connector") {
        const [a, b] = connectorEnds(handle.o, store.map);
        mode.current = {
          kind: "endpoint",
          id: handle.o.id,
          end: handle.h,
          anchor: handle.h === "a" ? b : a,
          cur: p,
          target: null,
        };
      } else {
        mode.current = {
          kind: "resize",
          id: handle.o.id,
          h: handle.h,
          start: p,
          box: { x: handle.o.x, y: handle.o.y, w: handle.o.w, h: handle.o.h },
        };
      }
      return;
    }

    const hit = hitObject(p);
    if (hit) {
      let next = new Set(sel.current);
      if (e.shiftKey) {
        if (next.has(hit.id)) next.delete(hit.id);
        else next.add(hit.id);
      } else if (!next.has(hit.id)) next = new Set([hit.id]);
      sel.current = next;
      setSelection([...next]);
      sendSel();
      if (!editable || e.shiftKey) return;
      // Moving a frame carries everything inside it.
      const ids = new Set([...next].filter((id) => store.map.get(id)));
      for (const id of [...ids]) {
        const o = store.map.get(id);
        if (o.type === "frame")
          for (const c of store.map.values())
            if (c.type !== "connector" && c.id !== id && contains(o, c))
              ids.add(c.id);
      }
      const origins = new Map();
      for (const id of ids) {
        const o = store.map.get(id);
        if (o.type === "connector" && (o.from || o.to)) continue;
        origins.set(id, { x: o.x, y: o.y });
      }
      mode.current = { kind: "move", start: p, origins, moved: false };
      return;
    }

    if (!e.shiftKey && sel.current.size) {
      sel.current = new Set();
      setSelection([]);
      sendSel();
    }
    mode.current = {
      kind: "marquee",
      start: p,
      rect: null,
      base: new Set(sel.current),
    };
  };

  const onPointerMove = (e) => {
    const p = toWorld(e);
    pointer.current = p;
    sync.sendCursor({ x: p.x, y: p.y, sel: [...sel.current] });
    const m = mode.current;
    if (!m) {
      if (tool === "hand" || space.current) setCursorStyle("grab");
      else if (
        CREATE_TOOLS.has(tool) ||
        DRAW_TOOLS.has(tool) ||
        tool === "connector"
      )
        setCursorStyle("crosshair");
      else if (tool === "eraser") setCursorStyle("cell");
      else {
        const h = handleAt(p);
        if (h)
          setCursorStyle(
            h.h === "nw" || h.h === "se"
              ? "nwse-resize"
              : h.h === "ne" || h.h === "sw"
                ? "nesw-resize"
                : "move",
          );
        else
          setCursorStyle(
            hitBadge(p)
              ? "pointer"
              : hitObject(p)
                ? editable
                  ? "move"
                  : "pointer"
                : "default",
          );
      }
      return;
    }
    if (m.kind === "draw") {
      // Coalesced events keep fast strokes smooth.
      const batch = e.nativeEvent.getCoalescedEvents?.() || [];
      for (const ev of batch.length ? batch : [e]) {
        const q = toWorld(ev);
        const last = m.pts[m.pts.length - 1];
        if (Math.hypot(q.x - last.x, q.y - last.y) * view.current.z >= 1.5)
          m.pts.push(q);
      }
      redraw();
      return;
    }
    if (m.kind === "erase") {
      eraseAlong(m, p);
      redraw();
      return;
    }
    if (m.kind === "pan") {
      view.current = {
        ...view.current,
        ox: m.ox + e.clientX - m.sx,
        oy: m.oy + e.clientY - m.sy,
      };
      viewChanged();
      return;
    }
    if (m.kind === "move") {
      const dx = p.x - m.start.x;
      const dy = p.y - m.start.y;
      if (!m.moved && Math.hypot(dx, dy) * view.current.z < 3) return;
      m.moved = true;
      const changes = [];
      for (const [id, o] of m.origins)
        changes.push([
          id,
          { x: Math.round(o.x + dx), y: Math.round(o.y + dy) },
        ]);
      patch(changes);
      return;
    }
    if (m.kind === "resize") {
      const dx = p.x - m.start.x;
      const dy = p.y - m.start.y;
      let { x, y, w, h } = m.box;
      if (m.h.includes("e")) w = m.box.w + dx;
      if (m.h.includes("s")) h = m.box.h + dy;
      if (m.h.includes("w")) {
        w = m.box.w - dx;
        x = m.box.x + dx;
      }
      if (m.h.includes("n")) {
        h = m.box.h - dy;
        y = m.box.y + dy;
      }
      if (e.shiftKey) {
        const r = m.box.w / m.box.h;
        if (w / h > r) w = h * r;
        else h = w / r;
      }
      if (w < 20) {
        if (m.h.includes("w")) x -= 20 - w;
        w = 20;
      }
      if (h < 20) {
        if (m.h.includes("n")) y -= 20 - h;
        h = 20;
      }
      patch([
        [
          m.id,
          {
            x: Math.round(x),
            y: Math.round(y),
            w: Math.round(w),
            h: Math.round(h),
          },
        ],
      ]);
      return;
    }
    if (m.kind === "marquee") {
      m.rect = normRect(m.start, p);
      const next = new Set(m.base);
      for (const o of store.map.values()) {
        const b = bboxOf(o, store.map);
        if (o.type === "frame" ? contains(m.rect, b) : intersects(m.rect, b))
          next.add(o.id);
      }
      sel.current = next;
      redraw();
      return;
    }
    if (m.kind === "create") {
      m.rect = normRect(m.start, p);
      redraw();
      return;
    }
    if (m.kind === "connect" || m.kind === "endpoint") {
      m.cur = p;
      const t = hitObject(p);
      m.target =
        t && t.type !== "connector" && t.id !== m.from?.id && t.id !== m.id
          ? t
          : null;
      redraw();
    }
  };

  const onPointerUp = (e) => {
    const m = mode.current;
    mode.current = null;
    if (!m) return;
    if (m.kind === "pan") {
      setCursorStyle(tool === "hand" ? "grab" : "default");
      return;
    }
    const p = toWorld(e);
    if (m.kind === "draw") {
      createAt(strokeFields(m.pts, view.current.z, m.style));
    } else if (m.kind === "erase") {
      if (
        !m.hits.size &&
        Math.hypot(p.x - m.start.x, p.y - m.start.y) * view.current.z < 4
      ) {
        const o = hitObject(p);
        if (o && o.type !== "frame") m.hits.add(o.id);
      }
      if (m.hits.size) {
        helpers.deleteObjects(doc, [...m.hits], { origin: LOCAL });
        setSelection(selection.filter((id) => !m.hits.has(id)));
      }
    } else if (m.kind === "marquee") {
      setSelection([...sel.current]);
      sendSel();
    } else if (m.kind === "move" && m.moved) {
      // Dropping onto a frame doesn't reparent anything (membership is geometric).
    } else if (m.kind === "create") {
      const d = DEFAULTS[m.type];
      const dragged =
        m.rect &&
        m.rect.w * view.current.z > 8 &&
        m.rect.h * view.current.z > 8;
      const box = dragged
        ? m.rect
        : { x: m.start.x - d.w / 2, y: m.start.y - d.h / 2, w: d.w, h: d.h };
      const fields = {
        type: m.type,
        x: Math.round(box.x),
        y: Math.round(box.y),
        w: Math.round(box.w),
        h: Math.round(box.h),
        text: "",
      };
      if (m.type === "sticky") fields.color = stickyColor;
      if (m.type === "frame") fields.text = "Frame";
      const id = createAt(fields);
      if (id) {
        setSelection([id]);
        if (m.type !== "frame") setEditing(id);
      }
      setTool("select");
    } else if (m.kind === "connect") {
      const to = m.target;
      const start = m.anchor;
      if (
        Math.hypot(p.x - start.x, p.y - start.y) * view.current.z > 10 ||
        to
      ) {
        const id = createAt({
          type: "connector",
          from: m.from?.id || null,
          to: to?.id || null,
          x: Math.round(start.x),
          y: Math.round(start.y),
          w: Math.round(p.x - start.x) || 1,
          h: Math.round(p.y - start.y),
          text: "",
        });
        if (id) setSelection([id]);
      }
      setTool("select");
    } else if (m.kind === "endpoint") {
      const o = store.map.get(m.id);
      if (o) {
        const t = m.target;
        if (m.end === "b") {
          const [a] = connectorEnds(o, store.map);
          patch([
            [
              m.id,
              {
                to: t?.id || null,
                ...(o.from ? {} : { x: Math.round(a.x), y: Math.round(a.y) }),
                w: Math.round(p.x - a.x) || 1,
                h: Math.round(p.y - a.y),
              },
            ],
          ]);
        } else {
          const [, b] = connectorEnds(o, store.map);
          patch([
            [
              m.id,
              {
                from: t?.id || null,
                x: Math.round(p.x),
                y: Math.round(p.y),
                w: Math.round(b.x - p.x) || 1,
                h: Math.round(b.y - p.y),
              },
            ],
          ]);
        }
      }
    }
    redraw();
  };

  const onDoubleClick = (e) => {
    if (tool !== "select") return;
    const p = toWorld(e);
    const hit = hitObject(p);
    if (!editable) {
      if (hit && canComment) onOpenComments?.(hit.id, true);
      return;
    }
    if (hit?.type === "pen") return;
    if (hit) {
      setSelection([hit.id]);
      setEditing(hit.id);
      return;
    }
    const d = DEFAULTS.sticky;
    const id = createAt({
      type: "sticky",
      x: Math.round(p.x - d.w / 2),
      y: Math.round(p.y - d.h / 2),
      color: stickyColor,
      text: "",
    });
    if (id) {
      setSelection([id]);
      setEditing(id);
    }
  };

  const openContextMenu = (e) => {
    e.preventDefault();
    if (editing) setEditing(null);
    cancelDraft();
    const hit = hitObject(toWorld(e));
    let ids = [...sel.current];
    if (hit && !sel.current.has(hit.id)) ids = [hit.id];
    else if (!hit) ids = [];
    sel.current = new Set(ids);
    setSelection(ids);
    sendSel();
    onContextMenu?.({ x: e.clientX, y: e.clientY, ids });
  };

  const onPointerLeave = () =>
    sync.sendCursor({ x: null, y: null, sel: [...sel.current] }, true);

  // ── Keyboard ───────────────────────────────────────────────────────────────
  useEffect(() => {
    const down = (e) => {
      if (e.code === "Space" && !isTyping(document.activeElement)) {
        if (!space.current) {
          space.current = true;
          setCursorStyle("grab");
        }
        e.preventDefault();
        return;
      }
      if (isTyping(document.activeElement) || e.defaultPrevented) return;
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && key === "z") {
        e.preventDefault();
        if (e.shiftKey) undo?.redo();
        else undo?.undo();
        return;
      }
      if (mod && key === "y") {
        e.preventDefault();
        undo?.redo();
        return;
      }
      if (mod && key === "a") {
        e.preventDefault();
        setSelection([...store.map.keys()]);
        return;
      }
      if (mod && key === "d") {
        e.preventDefault();
        duplicateSelection();
        return;
      }
      if (mod && (key === "=" || key === "+")) {
        e.preventDefault();
        zoomAt(size.current.w / 2, size.current.h / 2, view.current.z * 1.2);
        return;
      }
      if (mod && key === "-") {
        e.preventDefault();
        zoomAt(size.current.w / 2, size.current.h / 2, view.current.z / 1.2);
        return;
      }
      if (mod) return;
      if (key === "delete" || key === "backspace") {
        e.preventDefault();
        deleteSelection();
      } else if (key === "escape") {
        if (cancelDraft()) return;
        setSelection([]);
        setTool("select");
      } else if (key === "enter" && sel.current.size === 1 && editable) {
        if (store.map.get([...sel.current][0])?.type === "pen") return;
        e.preventDefault();
        setEditing([...sel.current][0]);
      } else if (e.shiftKey && key === "!") {
        apiRef.current?.zoomToFit();
      } else if (key.startsWith("arrow") && editable && sel.current.size) {
        e.preventDefault();
        const step = e.shiftKey ? 20 : 2;
        const dx =
          key === "arrowleft" ? -step : key === "arrowright" ? step : 0;
        const dy = key === "arrowup" ? -step : key === "arrowdown" ? step : 0;
        patch(
          [...sel.current]
            .map((id) => store.map.get(id))
            .filter(Boolean)
            .map((o) => [o.id, { x: o.x + dx, y: o.y + dy }]),
        );
      } else {
        if (TOOL_KEYS[key] && (editable || key === "v" || key === "h"))
          setTool(TOOL_KEYS[key]);
      }
    };
    const up = (e) => {
      if (e.code === "Space") {
        space.current = false;
        setCursorStyle(tool === "hand" ? "grab" : "default");
      }
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  });

  // ── Text editing overlay ───────────────────────────────────────────────────
  const editObj = editing ? store.map.get(editing) : null;
  useEffect(() => {
    if (editing && !store.map.get(editing)) setEditing(null);
  });

  return (
    <div
      ref={wrapRef}
      className="absolute inset-0 overflow-hidden select-none"
      style={{ touchAction: "none" }}
    >
      <canvas
        ref={canvasRef}
        data-testid="board-canvas"
        className="block"
        style={{ cursor: cursorStyle }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={onPointerLeave}
        onDoubleClick={onDoubleClick}
        onContextMenu={openContextMenu}
      />
      {editObj && editable && (
        <TextEditor
          key={editObj.id}
          o={editObj}
          ytext={ymap(editObj.id)?.get("text")}
          doc={doc}
          view={view.current}
          byId={store.map}
          canvas={canvasRef.current}
          onGrow={(h) => patch([[editObj.id, { h }]])}
          onDone={() => setEditing(null)}
        />
      )}
    </div>
  );
}

function TextEditor({ o, ytext, doc, view, byId, canvas, onGrow, onDone }) {
  const ref = useRef(null);
  const [value, setValue] = useState(() => ytext?.toString() || "");

  useEffect(() => {
    if (!ytext) return undefined;
    const sync = (event, tx) => {
      if (tx.origin === LOCAL) return;
      setValue(ytext.toString());
    };
    ytext.observe(sync);
    return () => ytext.unobserve(sync);
  }, [ytext]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);

  if (!ytext) return null;
  const { ox, oy, z } = view;
  const ctx = canvas?.getContext("2d");
  const fs = ctx ? editFont(o, z, ctx) : 16;
  let style;
  if (o.type === "connector") {
    const m = labelPoint(connectorPath(o, byId));
    style = {
      left: m.x * z + ox - 90,
      top: m.y * z + oy - 16,
      width: 180,
      height: 32,
      textAlign: "center",
      background: "#fff",
    };
  } else if (o.type === "frame") {
    style = {
      left: o.x * z + ox,
      top: o.y * z + oy - 34,
      width: Math.max(200, o.w * z),
      height: 30,
      background: "#fff",
    };
  } else {
    const pad = textPad(o);
    style = {
      left: (o.x + pad) * z + ox,
      top: (o.y + pad) * z + oy,
      width: Math.max(40, (o.w - pad * 2) * z),
      height: Math.max(24, (o.h - pad * 2) * z),
      textAlign: o.type === "text" ? "left" : "center",
      color: o.type === "text" ? o.color : "#1f2937",
      background: "transparent",
    };
  }

  const onChange = (e) => {
    const next = e.target.value.slice(0, 5000);
    setValue(next);
    doc.transact(() => setText(ytext, next), LOCAL);
    if (o.type === "text") {
      const need = Math.ceil(e.target.scrollHeight / z);
      if (need > o.h + 2) onGrow(need);
    }
  };

  return (
    <textarea
      ref={ref}
      value={value}
      onChange={onChange}
      onBlur={onDone}
      onKeyDown={(e) => {
        if (
          e.key === "Escape" ||
          (e.key === "Enter" && (e.metaKey || e.ctrlKey))
        ) {
          e.preventDefault();
          onDone();
        }
        if (
          e.key === "Enter" &&
          (o.type === "frame" || o.type === "connector")
        ) {
          e.preventDefault();
          onDone();
        }
      }}
      spellCheck={false}
      placeholder={o.type === "frame" ? "Frame title" : "Type…"}
      className="absolute resize-none outline-none border-0 p-0 m-0 overflow-hidden rounded-sm ring-2 ring-orange-500/60"
      style={{
        ...style,
        fontSize: fs,
        lineHeight: 1.3,
        fontFamily: FONT,
        zIndex: 5,
      }}
    />
  );
}
