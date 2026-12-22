const OBJECT_TYPES = ["sticky", "rect", "ellipse", "diamond", "cylinder", "text", "connector", "frame", "pen"];

const ROLES = ["OWNER", "EDITOR", "COMMENTER", "VIEWER"];
const ROLE_RANK = { VIEWER: 1, COMMENTER: 2, EDITOR: 3, OWNER: 4 };

const roleAtLeast = (role, min) => (ROLE_RANK[role] || 0) >= ROLE_RANK[min];
const canEdit = (role) => roleAtLeast(role, "EDITOR");
const canComment = (role) => roleAtLeast(role, "COMMENTER");
const isOwner = (role) => role === "OWNER";
const higherRole = (a, b) => ((ROLE_RANK[a] || 0) >= (ROLE_RANK[b] || 0) ? a : b);

const STICKY_COLORS = ["#fde68a", "#fbcfe8", "#bfdbfe", "#bbf7d0", "#ddd6fe", "#fed7aa"];

const DEFAULTS = {
  sticky: { w: 200, h: 200, color: "#fde68a" },
  rect: { w: 220, h: 120, color: "#ffffff" },
  ellipse: { w: 200, h: 130, color: "#ffffff" },
  diamond: { w: 200, h: 140, color: "#ffffff" },
  cylinder: { w: 180, h: 130, color: "#ffffff" },
  text: { w: 260, h: 60, color: "#111827" },
  connector: { w: 160, h: 0, color: "#475569" },
  frame: { w: 640, h: 440, color: "#f8fafc" },
  pen: { w: 1, h: 1, color: "#111827" },
};

const MAX_TEXT = 5000;
const MAX_COORD = 10_000_000;
const MAX_SIZE = 100_000;
const MAX_OBJECTS = 20_000;
const MAX_CALL = 10; // people in one call: every browser sends to every other
const MAX_POINTS = 4000; // numbers, i.e. 2000 x/y pairs per pen stroke

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function num(v, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return undefined;
  return Math.min(max, Math.max(min, Math.round(n * 100) / 100));
}

const ROUTE_HINTS = [["fromAt", 0, 1], ["toAt", 0, 1], ["bendA", 0, 5000], ["bendB", 0, 5000], ["lane", -1e6, 1e6]];

/**
 * Pen strokes store their path as a flat [x0, y0, x1, y1, …] list normalised
 * to the object's box (0..1), so moving or resizing only touches x/y/w/h.
 */
function cleanPoints(src) {
  if (!Array.isArray(src) || src.length < 2 || src.length % 2 || src.length > MAX_POINTS) return null;
  const out = [];
  for (const v of src) {
    if (typeof v !== "number" || !Number.isFinite(v)) return null;
    out.push(Math.round(Math.min(1, Math.max(0, v)) * 1e4) / 1e4);
  }
  return out;
}

/**
 * Validates a create/patch payload. Returns only the fields that are present
 * and valid; `text` is returned as a string (the doc stores it as Y.Text).
 * Connectors keep their direction in w/h, so they may be negative.
 */
function sanitizeFields(input, { create = false } = {}) {
  const src = input && typeof input === "object" ? input : {};
  const out = {};
  const type = create ? (OBJECT_TYPES.includes(src.type) ? src.type : null) : undefined;
  if (create && !type) return { error: `type must be one of ${OBJECT_TYPES.join(", ")}` };
  if (type) out.type = type;

  const connector = (type || src.type) === "connector";
  for (const k of ["x", "y"]) {
    if (src[k] !== undefined) {
      const n = num(src[k], -MAX_COORD, MAX_COORD);
      if (n === undefined) return { error: `${k} must be a number` };
      out[k] = n;
    }
  }
  for (const k of ["w", "h"]) {
    if (src[k] !== undefined) {
      const n = num(src[k], connector ? -MAX_SIZE : 1, MAX_SIZE);
      if (n === undefined) return { error: `${k} must be a number` };
      out[k] = n;
    }
  }
  if (src.text !== undefined && src.text !== null) out.text = String(src.text).slice(0, MAX_TEXT);
  if (src.color !== undefined && COLOR_RE.test(src.color)) out.color = src.color.toLowerCase();
  if (src.z !== undefined) {
    const n = num(src.z, -1e12, 1e12);
    if (n !== undefined) out.z = n;
  }
  for (const k of ["from", "to"]) {
    if (src[k] === null) out[k] = null;
    else if (typeof src[k] === "string" && ID_RE.test(src[k])) out[k] = src[k];
  }
  if (src.route === "elbow" || src.route === "straight") out.route = src.route;
  if (src.ends === "both" || src.ends === "end") out.ends = src.ends;
  // Elbow routing hints (see board-sync/ai.js layoutGraph); null clears one.
  for (const [k, lo, hi] of ROUTE_HINTS) {
    if (src[k] === null) out[k] = null;
    else if (src[k] !== undefined) {
      const n = num(src[k], lo, hi);
      if (n !== undefined) out[k] = n;
    }
  }
  if (src.dash !== undefined) out.dash = src.dash === true;
  for (const [k, lo, hi] of [["stroke", 1, 80], ["opacity", 0.05, 1]]) {
    if (src[k] === undefined) continue;
    const n = num(src[k], lo, hi);
    if (n !== undefined) out[k] = n;
  }
  if (src.points !== undefined || type === "pen") {
    const pts = cleanPoints(src.points);
    if (!pts) return { error: "points must be a list of x/y pairs between 0 and 1" };
    out.points = pts;
  }
  if (src.fontSize !== undefined) {
    const n = num(src.fontSize, 8, 160);
    if (n !== undefined) out.fontSize = n;
  }

  if (create) {
    const d = DEFAULTS[type];
    out.x ??= 0;
    out.y ??= 0;
    out.w ??= d.w;
    out.h ??= d.h;
    out.color ??= d.color;
    out.text ??= "";
  }
  return { fields: out };
}

module.exports = {
  OBJECT_TYPES,
  ROLES,
  ROLE_RANK,
  roleAtLeast,
  canEdit,
  canComment,
  isOwner,
  higherRole,
  STICKY_COLORS,
  DEFAULTS,
  MAX_TEXT,
  MAX_OBJECTS,
  MAX_CALL,
  MAX_POINTS,
  ID_RE,
  sanitizeFields,
};
