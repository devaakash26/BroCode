// Canvas renderer for BroCode boards, shared by the live canvas and the exporters.
// All drawing happens in world coordinates (the caller sets the transform).

export const FONT = 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
const SEL = '#ea580c'; // warm, so it stands out from the slate and white shapes

export const isShape = (o) => o.type !== 'connector';

export function center(o) {
  return { x: o.x + o.w / 2, y: o.y + o.h / 2 };
}

/** Point where the ray from the box centre towards `toward` leaves the box (or ellipse). */
function edgePoint(box, toward) {
  const c = center(box);
  const dx = toward.x - c.x;
  const dy = toward.y - c.y;
  if (!dx && !dy) return c;
  const rx = Math.max(1, box.w / 2);
  const ry = Math.max(1, box.h / 2);
  let t;
  if (box.type === 'ellipse') t = 1 / Math.sqrt((dx / rx) ** 2 + (dy / ry) ** 2);
  else if (box.type === 'diamond') t = 1 / (Math.abs(dx) / rx + Math.abs(dy) / ry);
  else t = Math.min(dx ? rx / Math.abs(dx) : Infinity, dy ? ry / Math.abs(dy) : Infinity);
  return { x: c.x + dx * t, y: c.y + dy * t };
}

/** Point on the left/right (or top/bottom) side of a box at fraction `t` along it. */
function sidePoint(box, side, t = 0.5) {
  const { x, y, w, h } = box;
  if (side === 'left' || side === 'right') {
    const py = y + h * t;
    let dx = w / 2;
    if (box.type === 'ellipse') dx *= Math.sqrt(Math.max(0, 1 - ((py - y - h / 2) / (h / 2)) ** 2));
    else if (box.type === 'diamond') dx *= 1 - Math.abs(2 * t - 1);
    return { x: x + w / 2 + (side === 'right' ? dx : -dx), y: py };
  }
  const px = x + w * t;
  let dy = h / 2;
  if (box.type === 'ellipse') dy *= Math.sqrt(Math.max(0, 1 - ((px - x - w / 2) / (w / 2)) ** 2));
  else if (box.type === 'diamond') dy *= 1 - Math.abs(2 * t - 1);
  return { x: px, y: y + h / 2 + (side === 'bottom' ? dy : -dy) };
}

const num = (v, d) => (Number.isFinite(v) ? v : d);

/** Orthogonal route between two attached shapes (see board-sync/ai.js layoutGraph). */
function elbowPath(o, A, B) {
  const fa = num(o.fromAt, 0.5);
  const ta = num(o.toAt, 0.5);
  if (Number.isFinite(o.lane)) {
    // Lane route: out of A's right side, along a clear horizontal lane, into B's left side.
    const a = sidePoint(A, 'right', fa);
    const b = sidePoint(B, 'left', ta);
    const x1 = A.x + A.w + num(o.bendA, 24);
    const x2 = B.x - num(o.bendB, 24);
    const ly = A.y + o.lane;
    return [a, { x: x1, y: a.y }, { x: x1, y: ly }, { x: x2, y: ly }, { x: x2, y: b.y }, b];
  }
  const gapX = Math.max(B.x - (A.x + A.w), A.x - (B.x + B.w));
  const gapY = Math.max(B.y - (A.y + A.h), A.y - (B.y + B.h));
  // A bend hint means the layout reserved the gap between the columns for this
  // edge; going out of the top or bottom could cut through other shapes.
  if (gapX > 0 && (gapX >= gapY || Number.isFinite(o.bendA))) {
    const right = B.x >= A.x + A.w;
    const a = sidePoint(A, right ? 'right' : 'left', fa);
    const b = sidePoint(B, right ? 'left' : 'right', ta);
    const mx = Number.isFinite(o.bendA) && o.bendA < gapX - 12 ? a.x + (right ? o.bendA : -o.bendA) : (a.x + b.x) / 2;
    if (Math.abs(a.y - b.y) < 0.5) return [a, b];
    return [a, { x: mx, y: a.y }, { x: mx, y: b.y }, b];
  }
  if (gapY > 0) {
    const down = B.y >= A.y + A.h;
    const a = sidePoint(A, down ? 'bottom' : 'top', fa);
    const b = sidePoint(B, down ? 'top' : 'bottom', ta);
    const my = (a.y + b.y) / 2;
    if (Math.abs(a.x - b.x) < 0.5) return [a, b];
    return [a, { x: a.x, y: my }, { x: b.x, y: my }, b];
  }
  return null; // overlapping boxes: fall back to a straight line
}

const pathCache = new WeakMap();

/**
 * Connector polyline in world coordinates. Attached ends follow their
 * objects; free ends use x/y/w/h. Cached per (connector, endpoint) object
 * identity, which the object store replaces whenever anything changes.
 */
export function connectorPath(o, byId) {
  const A = o.from ? byId.get(o.from) : null;
  const B = o.to ? byId.get(o.to) : null;
  const hit = pathCache.get(o);
  if (hit && hit.A === A && hit.B === B) return hit.pts;
  let pts = null;
  if (o.route === 'elbow' && A && B && isShape(A) && isShape(B)) pts = elbowPath(o, A, B);
  if (!pts) {
    let a = A && isShape(A) ? center(A) : { x: o.x, y: o.y };
    let b = B && isShape(B) ? center(B) : { x: o.x + o.w, y: o.y + o.h };
    const a0 = a;
    if (A && isShape(A)) a = edgePoint(A, b);
    if (B && isShape(B)) b = edgePoint(B, a0);
    pts = [a, b];
  }
  pts = pts.filter((p, i) => i === 0 || i === pts.length - 1 || Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) > 0.5);
  pathCache.set(o, { A, B, pts });
  return pts;
}

/** First and last point of the connector (its draggable ends). */
export function connectorEnds(o, byId) {
  const pts = connectorPath(o, byId);
  return [pts[0], pts[pts.length - 1]];
}

/** Where a connector's label sits: the middle of the lane, else the last long run. */
export function labelPoint(pts) {
  if (pts.length === 6) return { x: (pts[2].x + pts[3].x) / 2, y: pts[2].y };
  let best = pts.length - 2;
  for (let i = pts.length - 2; i >= 0; i--) {
    const len = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    if (len >= 70) { best = i; break; }
  }
  return { x: (pts[best].x + pts[best + 1].x) / 2, y: (pts[best].y + pts[best + 1].y) / 2 };
}

export function distToPath(p, pts) {
  let d = Infinity;
  for (let i = 0; i < pts.length - 1; i++) d = Math.min(d, distToSegment(p, pts[i], pts[i + 1]));
  return d;
}

export function bboxOf(o, byId) {
  if (o.type === 'connector') {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const pt of connectorPath(o, byId)) {
      minX = Math.min(minX, pt.x); minY = Math.min(minY, pt.y);
      maxX = Math.max(maxX, pt.x); maxY = Math.max(maxY, pt.y);
    }
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }
  return { x: o.x, y: o.y, w: o.w, h: o.h };
}

export function contentBounds(list, byId) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const o of list) {
    const b = bboxOf(o, byId);
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y - (o.type === 'frame' ? 28 : 0));
    maxX = Math.max(maxX, b.x + b.w);
    maxY = Math.max(maxY, b.y + b.h);
  }
  if (minX === Infinity) return null;
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

export function distToSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  let t = len ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

// ── Pen strokes ──────────────────────────────────────────────────────────────

const penCache = new WeakMap();

/** World-space points of a pen stroke (cached per object identity). */
export function penPoints(o) {
  let pts = penCache.get(o);
  if (!pts) {
    pts = [];
    const p = o.points || [];
    for (let i = 0; i + 1 < p.length; i += 2) pts.push({ x: o.x + p[i] * o.w, y: o.y + p[i + 1] * o.h });
    penCache.set(o, pts);
  }
  return pts;
}

export const distToPen = (p, o) => {
  const pts = penPoints(o);
  return pts.length === 1 ? Math.hypot(p.x - pts[0].x, p.y - pts[0].y) : distToPath(p, pts);
};

export function drawStroke(ctx, pts, { color, width, opacity = 1 }) {
  if (!pts.length) return;
  ctx.save();
  ctx.globalAlpha *= opacity;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (pts.length === 1) {
    ctx.arc(pts[0].x, pts[0].y, width / 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Quadratic curves through the midpoints round off the sampled corners.
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length - 1; i++) ctx.quadraticCurveTo(pts[i].x, pts[i].y, (pts[i].x + pts[i + 1].x) / 2, (pts[i].y + pts[i + 1].y) / 2);
    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    ctx.stroke();
  }
  ctx.restore();
}

function strokeSvgPath(pts) {
  const n = (v) => Math.round(v * 100) / 100;
  // A zero-length line with round caps renders as a dot.
  if (pts.length === 1) return `M${n(pts[0].x)} ${n(pts[0].y)}h0`;
  let d = `M${n(pts[0].x)} ${n(pts[0].y)}`;
  for (let i = 1; i < pts.length - 1; i++) d += `Q${n(pts[i].x)} ${n(pts[i].y)} ${n((pts[i].x + pts[i + 1].x) / 2)} ${n((pts[i].y + pts[i + 1].y) / 2)}`;
  const l = pts[pts.length - 1];
  return `${d}L${n(l.x)} ${n(l.y)}`;
}

// ── Shapes ───────────────────────────────────────────────────────────────────

const SHAPES = new Set(['rect', 'ellipse', 'diamond', 'cylinder']);
const capOf = (o) => Math.min(16, o.h * 0.16); // half height of a cylinder's lid

/** Space between a shape's box and its text. */
export function textPad(o) {
  if (o.type === 'text') return 0;
  if (o.type === 'sticky') return 14;
  if (o.type === 'ellipse') return Math.min(o.w, o.h) * 0.16 + 6;
  if (o.type === 'diamond') return Math.min(o.w, o.h) * 0.22 + 4;
  if (o.type === 'cylinder') return capOf(o) + 8;
  return 12;
}

const borderCache = new Map();
/** Border that belongs to the fill: a darker shade of it, or slate for white and greys. */
function borderFor(fill) {
  const key = fill || '#ffffff';
  let out = borderCache.get(key);
  if (!out) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(key.slice(i, i + 2), 16));
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    if (!(max - min > 12)) out = '#334155';
    else {
      // Keep the hue, raise its saturation and drop the lightness.
      const f = (c) => Math.round(45 + ((c - min) / (max - min)) * 125);
      out = `rgb(${f(r)},${f(g)},${f(b)})`;
    }
    borderCache.set(key, out);
  }
  return out;
}

// ── Text layout (cached: wrapping 2,000 stickies every frame would be too slow) ──

const layoutCache = new Map();

function wrap(ctx, text, maxW, fs) {
  ctx.font = `${fs}px ${FONT}`;
  const lines = [];
  for (const para of String(text).split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines.push('');
      continue;
    }
    let line = '';
    for (let word of words) {
      // A word wider than the box is broken by characters.
      while (word.length > 1 && ctx.measureText(word).width > maxW) {
        let i = word.length - 1;
        while (i > 1 && ctx.measureText(word.slice(0, i)).width > maxW) i--;
        if (line) lines.push(line);
        line = '';
        lines.push(word.slice(0, i));
        word = word.slice(i);
      }
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width <= maxW) line = next;
      else {
        if (line) lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  return lines;
}

/** Fits text into a box, shrinking the font for stickies/shapes. */
export function layoutText(ctx, o, { maxFs, minFs = 10, pad, fit }) {
  const key = `${o.id}|${o.text}|${Math.round(o.w)}|${Math.round(o.h)}|${maxFs}|${fit}`;
  const hit = layoutCache.get(key);
  if (hit) return hit;
  const maxW = Math.max(10, o.w - pad * 2);
  const maxH = Math.max(10, o.h - pad * 2);
  let fs = maxFs;
  let lines = wrap(ctx, o.text, maxW, fs);
  if (fit) {
    while (fs > minFs && lines.length * fs * 1.3 > maxH) {
      fs = Math.max(minFs, Math.floor(fs * 0.88));
      lines = wrap(ctx, o.text, maxW, fs);
    }
  }
  const out = { lines, fs };
  if (layoutCache.size > 6000) layoutCache.clear();
  layoutCache.set(key, out);
  return out;
}

function drawLines(ctx, lines, fs, x, y, w, h, { align = 'center', valign = 'middle', color = '#1f2937', z }) {
  const lh = fs * 1.3;
  const total = lines.length * lh;
  let ty = valign === 'middle' ? y + (h - total) / 2 : y;
  if (fs * z < 3.5) {
    // Too small to read at this zoom: draw cheap grey bars instead of glyphs.
    ctx.fillStyle = 'rgba(30,41,59,0.25)';
    for (const line of lines) {
      if (!line) {
        ty += lh;
        continue;
      }
      const lw = Math.min(w, line.length * fs * 0.5);
      const lx = align === 'center' ? x + (w - lw) / 2 : x;
      ctx.fillRect(lx, ty + lh * 0.3, lw, lh * 0.4);
      ty += lh;
    }
    return;
  }
  ctx.font = `${fs}px ${FONT}`;
  ctx.fillStyle = color;
  ctx.textBaseline = 'top';
  ctx.textAlign = align === 'center' ? 'center' : 'left';
  const tx = align === 'center' ? x + w / 2 : x;
  for (const line of lines) {
    ctx.fillText(line, tx, ty + (lh - fs) / 2);
    ty += lh;
  }
  ctx.textAlign = 'left';
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function arrowHead(ctx, a, b, size) {
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  ctx.beginPath();
  ctx.moveTo(b.x, b.y);
  ctx.lineTo(b.x - size * Math.cos(ang - 0.42), b.y - size * Math.sin(ang - 0.42));
  ctx.lineTo(b.x - size * Math.cos(ang + 0.42), b.y - size * Math.sin(ang + 0.42));
  ctx.closePath();
  ctx.fill();
}

export function drawObject(ctx, o, env) {
  const { z, byId, editingId, shadows } = env;
  const hideText = editingId === o.id;
  switch (o.type) {
    case 'frame': {
      ctx.fillStyle = o.color || '#f8fafc';
      roundRect(ctx, o.x, o.y, o.w, o.h, 10);
      ctx.fill();
      ctx.lineWidth = Math.max(1, 1 / z);
      ctx.strokeStyle = '#cbd5e1';
      ctx.stroke();
      if (!hideText && o.text) {
        const fs = Math.min(40, Math.max(14, 14 / z));
        ctx.font = `600 ${fs}px ${FONT}`;
        ctx.fillStyle = '#475569';
        ctx.textBaseline = 'bottom';
        ctx.fillText(o.text.split('\n')[0].slice(0, 80), o.x + 2, o.y - 6 / z);
      }
      break;
    }
    case 'sticky': {
      if (shadows) {
        ctx.fillStyle = 'rgba(15,23,42,0.10)';
        ctx.fillRect(o.x + 3, o.y + 5, o.w, o.h);
      }
      ctx.fillStyle = o.color || '#fde68a';
      ctx.fillRect(o.x, o.y, o.w, o.h);
      if (!hideText && o.text) {
        const { lines, fs } = layoutText(ctx, o, { maxFs: Math.max(12, Math.min(28, o.w / 8)), pad: 14, fit: true });
        drawLines(ctx, lines, fs, o.x + 14, o.y + 14, o.w - 28, o.h - 28, { z });
      }
      break;
    }
    case 'pen':
      drawStroke(ctx, penPoints(o), { color: o.color || '#111827', width: o.stroke || 4, opacity: o.opacity || 1 });
      break;
    case 'rect':
    case 'ellipse':
    case 'diamond':
    case 'cylinder': {
      ctx.fillStyle = o.color || '#ffffff';
      if (o.type === 'rect') roundRect(ctx, o.x, o.y, o.w, o.h, 8);
      else if (o.type === 'diamond') {
        ctx.beginPath();
        ctx.moveTo(o.x + o.w / 2, o.y);
        ctx.lineTo(o.x + o.w, o.y + o.h / 2);
        ctx.lineTo(o.x + o.w / 2, o.y + o.h);
        ctx.lineTo(o.x, o.y + o.h / 2);
        ctx.closePath();
      } else if (o.type === 'cylinder') {
        const c = capOf(o);
        ctx.beginPath();
        ctx.ellipse(o.x + o.w / 2, o.y + c, o.w / 2, c, 0, Math.PI, 0);
        ctx.lineTo(o.x + o.w, o.y + o.h - c);
        ctx.ellipse(o.x + o.w / 2, o.y + o.h - c, o.w / 2, c, 0, 0, Math.PI);
        ctx.closePath();
      }
      else {
        ctx.beginPath();
        ctx.ellipse(o.x + o.w / 2, o.y + o.h / 2, Math.max(1, o.w / 2), Math.max(1, o.h / 2), 0, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.lineWidth = Math.max(2, 1 / z);
      ctx.strokeStyle = borderFor(o.color);
      ctx.stroke();
      if (o.type === 'cylinder') {
        ctx.beginPath();
        ctx.ellipse(o.x + o.w / 2, o.y + capOf(o), o.w / 2, capOf(o), 0, 0, Math.PI);
        ctx.stroke();
      }
      if (!hideText && o.text) {
        const pad = textPad(o);
        const { lines, fs } = layoutText(ctx, o, { maxFs: 18, pad, fit: true });
        drawLines(ctx, lines, fs, o.x + pad, o.y + pad + (o.type === 'cylinder' ? capOf(o) / 2 : 0), o.w - pad * 2, o.h - pad * 2, { z });
      }
      break;
    }
    case 'text': {
      if (!hideText) {
        const fs = o.fontSize || 20;
        const { lines } = layoutText(ctx, o, { maxFs: fs, pad: 0, fit: false });
        drawLines(ctx, lines.length ? lines : [''], fs, o.x, o.y, o.w, o.h, { align: 'left', valign: 'top', color: o.color || '#111827', z });
      }
      if (!o.text && !hideText) {
        ctx.setLineDash([4 / z, 4 / z]);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1 / z;
        ctx.strokeRect(o.x, o.y, o.w, o.h);
        ctx.setLineDash([]);
      }
      break;
    }
    case 'connector': {
      const pts = connectorPath(o, byId);
      const color = o.color || '#475569';
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = Math.max(2, 1.2 / z);
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length - 1; i++) {
        const p = pts[i], q = pts[i + 1], r = pts[i - 1];
        const rad = Math.min(8, Math.hypot(q.x - p.x, q.y - p.y) / 2, Math.hypot(p.x - r.x, p.y - r.y) / 2);
        ctx.arcTo(p.x, p.y, q.x, q.y, rad);
      }
      ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
      if (o.dash) ctx.setLineDash([8, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
      arrowHead(ctx, pts[pts.length - 2], pts[pts.length - 1], Math.max(12, 8 / z));
      if (o.ends === 'both') arrowHead(ctx, pts[1], pts[0], Math.max(12, 8 / z));
      if (o.text && !hideText) {
        const fs = 13;
        ctx.font = `${fs}px ${FONT}`;
        const label = o.text.split('\n')[0].slice(0, 60);
        const tw = ctx.measureText(label).width;
        const { x: mx, y: my } = labelPoint(pts);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(mx - tw / 2 - 5, my - fs / 2 - 3, tw + 10, fs + 6);
        ctx.fillStyle = '#334155';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        ctx.fillText(label, mx, my);
        ctx.textAlign = 'left';
      }
      break;
    }
    default:
  }
}

/** Frames first (they're containers), then everything else by z. */
export function paintOrder(list) {
  const frames = [];
  const rest = [];
  for (const o of list) (o.type === 'frame' ? frames : rest).push(o);
  const byZ = (a, b) => (a.z ?? 0) - (b.z ?? 0) || (a.id < b.id ? -1 : 1);
  return [...frames.sort(byZ), ...rest.sort(byZ)];
}

export function drawGrid(ctx, view) {
  const { ox, oy, z, width, height } = view;
  let step = 24;
  while (step * z < 14) step *= 4;
  const r = Math.max(0.8, Math.min(1.6, z));
  ctx.fillStyle = '#cfcfcc';
  const x0 = Math.floor(-ox / z / step) * step;
  const y0 = Math.floor(-oy / z / step) * step;
  for (let x = x0; x * z + ox < width; x += step) {
    const sx = x * z + ox;
    for (let y = y0; y * z + oy < height; y += step) ctx.fillRect(sx - r / 2, y * z + oy - r / 2, r, r);
  }
}

export function drawSelectionBox(ctx, b, z, color = SEL) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 2 / z;
  ctx.strokeRect(b.x - 4 / z, b.y - 4 / z, b.w + 8 / z, b.h + 8 / z);
}

export const HANDLE_PX = 9;
export const SEL_COLOR = SEL;

/** Renders the whole board (no UI) into a canvas — used by PNG/PDF export. */
export function renderBoardToCanvas(list, { scale = 2, padding = 40, maxPx = 8192, background = '#ffffff' } = {}) {
  const byId = new Map(list.map((o) => [o.id, o]));
  const b = contentBounds(list, byId) || { x: 0, y: 0, w: 800, h: 600 };
  let s = scale;
  const W = b.w + padding * 2;
  const H = b.h + padding * 2;
  s = Math.min(s, maxPx / W, maxPx / H);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(W * s));
  canvas.height = Math.max(1, Math.ceil(H * s));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(s, 0, 0, s, (padding - b.x) * s, (padding - b.y) * s);
  const env = { z: s, byId, editingId: null, shadows: true };
  for (const o of paintOrder(list)) drawObject(ctx, o, env);
  return canvas;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Vector export. Text is wrapped with the same layout code as the canvas. */
export function boardToSVG(list) {
  const byId = new Map(list.map((o) => [o.id, o]));
  const b = contentBounds(list, byId) || { x: 0, y: 0, w: 800, h: 600 };
  const pad = 40;
  const ctx = document.createElement('canvas').getContext('2d');
  const parts = [];
  const text = (lines, fs, x, y, w, h, { align = 'middle', valign = 'middle', color = '#1f2937', weight = 400 } = {}) => {
    const lh = fs * 1.3;
    let ty = valign === 'middle' ? y + (h - lines.length * lh) / 2 : y;
    const anchor = align === 'middle' ? 'middle' : 'start';
    const tx = align === 'middle' ? x + w / 2 : x;
    for (const line of lines) {
      parts.push(`<text x="${tx}" y="${ty + lh / 2}" font-size="${fs}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}" dominant-baseline="central">${esc(line)}</text>`);
      ty += lh;
    }
  };
  for (const o of paintOrder(list)) {
    if (o.type === 'frame') {
      parts.push(`<rect x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" rx="10" fill="${o.color || '#f8fafc'}" stroke="#cbd5e1"/>`);
      if (o.text) parts.push(`<text x="${o.x + 2}" y="${o.y - 8}" font-size="16" font-weight="600" fill="#475569">${esc(o.text.split('\n')[0])}</text>`);
    } else if (o.type === 'sticky') {
      parts.push(`<rect x="${o.x + 3}" y="${o.y + 5}" width="${o.w}" height="${o.h}" fill="rgba(15,23,42,0.1)"/>`);
      parts.push(`<rect x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" fill="${o.color || '#fde68a'}"/>`);
      if (o.text) {
        const { lines, fs } = layoutText(ctx, o, { maxFs: Math.max(12, Math.min(28, o.w / 8)), pad: 14, fit: true });
        text(lines, fs, o.x + 14, o.y + 14, o.w - 28, o.h - 28);
      }
    } else if (o.type === 'pen') {
      parts.push(`<path d="${strokeSvgPath(penPoints(o))}" fill="none" stroke="${o.color || '#111827'}" stroke-width="${o.stroke || 4}" stroke-opacity="${o.opacity || 1}" stroke-linecap="round" stroke-linejoin="round"/>`);
    } else if (SHAPES.has(o.type)) {
      const paint = `fill="${o.color || '#fff'}" stroke="${borderFor(o.color)}" stroke-width="2"`;
      const cap = capOf(o);
      const lid = `${o.w / 2} ${cap} 0 0`;
      parts.push(
        o.type === 'rect'
          ? `<rect x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" rx="8" ${paint}/>`
          : o.type === 'diamond'
          ? `<path d="M${o.x + o.w / 2} ${o.y}L${o.x + o.w} ${o.y + o.h / 2}L${o.x + o.w / 2} ${o.y + o.h}L${o.x} ${o.y + o.h / 2}Z" ${paint}/>`
          : o.type === 'cylinder'
          ? `<path d="M${o.x} ${o.y + cap}A${lid} 1 ${o.x + o.w} ${o.y + cap}V${o.y + o.h - cap}A${lid} 1 ${o.x} ${o.y + o.h - cap}ZM${o.x} ${o.y + cap}A${lid} 0 ${o.x + o.w} ${o.y + cap}" ${paint}/>`
          : `<ellipse cx="${o.x + o.w / 2}" cy="${o.y + o.h / 2}" rx="${o.w / 2}" ry="${o.h / 2}" ${paint}/>`,
      );
      if (o.text) {
        const pad2 = textPad(o);
        const { lines, fs } = layoutText(ctx, o, { maxFs: 18, pad: pad2, fit: true });
        text(lines, fs, o.x + pad2, o.y + pad2 + (o.type === 'cylinder' ? cap / 2 : 0), o.w - pad2 * 2, o.h - pad2 * 2);
      }
    } else if (o.type === 'text') {
      const fs = o.fontSize || 20;
      const { lines } = layoutText(ctx, o, { maxFs: fs, pad: 0, fit: false });
      text(lines, fs, o.x, o.y, o.w, o.h, { align: 'start', valign: 'top', color: o.color || '#111827' });
    } else if (o.type === 'connector') {
      const pts = connectorPath(o, byId);
      const color = o.color || '#475569';
      parts.push(`<polyline points="${pts.map((p) => `${p.x},${p.y}`).join(' ')}" fill="none" stroke="${color}" stroke-width="2"${o.dash ? ' stroke-dasharray="8 6"' : ''} stroke-linejoin="round" marker-end="url(#arrow)"${o.ends === 'both' ? ' marker-start="url(#arrow)"' : ''}/>`);
      if (o.text) {
        const label = o.text.split('\n')[0].slice(0, 60);
        const { x: mx, y: my } = labelPoint(pts);
        parts.push(`<rect x="${mx - label.length * 3.6 - 5}" y="${my - 10}" width="${label.length * 7.2 + 10}" height="20" fill="#fff"/>`);
        parts.push(`<text x="${mx}" y="${my}" font-size="13" fill="#334155" text-anchor="middle" dominant-baseline="central">${esc(label)}</text>`);
      }
    }
  }
  const W = b.w + pad * 2;
  const H = b.h + pad * 2;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${b.x - pad} ${b.y - pad} ${W} ${H}" font-family='${FONT}'>
<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#475569"/></marker></defs>
<rect x="${b.x - pad}" y="${b.y - pad}" width="${W}" height="${H}" fill="#ffffff"/>
${parts.join('\n')}
</svg>`;
}
