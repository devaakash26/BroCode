const { sanitizeFields, OBJECT_TYPES } = require("./model");

const FIELDS = ["type", "x", "y", "w", "h", "color", "z", "from", "to", "route", "fromAt", "toAt", "bendA", "bendB", "lane", "ends", "dash", "points", "stroke", "opacity", "fontSize", "createdBy"];

// Values are primitives except `points`, which is a list.
const same = (a, b) => a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i]));

function randomId() {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let s = "";
  for (const b of bytes) s += abc[b % abc.length];
  return s;
}

function setText(ytext, next) {
  const prev = ytext.toString();
  if (prev === next) return;
  let start = 0;
  while (start < prev.length && start < next.length && prev[start] === next[start]) start++;
  let endPrev = prev.length;
  let endNext = next.length;
  while (endPrev > start && endNext > start && prev[endPrev - 1] === next[endNext - 1]) {
    endPrev--;
    endNext--;
  }
  if (endPrev > start) ytext.delete(start, endPrev - start);
  if (endNext > start) ytext.insert(start, next.slice(start, endNext));
}

function createDocHelpers(Y) {
  const objectsOf = (doc) => doc.getMap("objects");

  function toPlain(ymap) {
    if (!ymap || typeof ymap.get !== "function") return null;
    const o = { id: ymap.get("id") };
    for (const k of FIELDS) {
      const v = ymap.get(k);
      if (v !== undefined) o[k] = v;
    }
    const t = ymap.get("text");
    o.text = t && typeof t.toString === "function" ? t.toString() : t || "";
    return o;
  }

  function listObjects(doc) {
    const out = [];
    objectsOf(doc).forEach((m) => {
      const o = toPlain(m);
      if (o && OBJECT_TYPES.includes(o.type)) out.push(o);
    });
    return out.sort((a, b) => (a.z ?? 0) - (b.z ?? 0) || (a.id < b.id ? -1 : 1));
  }

  function maxZ(doc) {
    let z = 0;
    objectsOf(doc).forEach((m) => {
      const v = m.get("z");
      if (typeof v === "number" && v > z) z = v;
    });
    return z;
  }

  /** Inserts an object built from already-sanitized fields. Call inside a transaction. */
  function insert(doc, fields, id) {
    const m = new Y.Map();
    m.set("id", id);
    for (const k of FIELDS) if (fields[k] !== undefined) m.set(k, fields[k]);
    m.set("text", new Y.Text(fields.text || ""));
    objectsOf(doc).set(id, m);
    return m;
  }

  /** Creates objects from untrusted input. Returns { ids } or { error }. */
  function createObjects(doc, inputs, { origin = null, createdBy = null } = {}) {
    const prepared = [];
    for (const input of inputs) {
      const { fields, error } = sanitizeFields(input, { create: true });
      if (error) return { error };
      const id = typeof input.id === "string" && /^[A-Za-z0-9_-]{4,64}$/.test(input.id) && !objectsOf(doc).has(input.id)
        ? input.id
        : randomId();
      prepared.push({ id, fields });
    }
    let z = maxZ(doc);
    doc.transact(() => {
      for (const { id, fields } of prepared) {
        if (fields.z === undefined) fields.z = ++z;
        if (createdBy && !fields.createdBy) fields.createdBy = createdBy;
        insert(doc, fields, id);
      }
    }, origin);
    return { ids: prepared.map((p) => p.id) };
  }

  /** Patches one object from untrusted input. Returns { ok } or { error, status }. */
  function updateObject(doc, id, patch, { origin = null } = {}) {
    const m = objectsOf(doc).get(id);
    if (!m) return { error: "object not found", status: 404 };
    const { fields, error } = sanitizeFields({ ...patch, type: m.get("type") });
    if (error) return { error, status: 400 };
    delete fields.type;
    doc.transact(() => applyFields(m, fields), origin);
    return { ok: true };
  }

  function applyFields(m, fields) {
    for (const [k, v] of Object.entries(fields)) {
      if (k === "text") {
        let t = m.get("text");
        if (!t || typeof t.insert !== "function") {
          t = new Y.Text();
          m.set("text", t);
        }
        setText(t, v);
      } else if (k !== "id" && FIELDS.includes(k) && !same(m.get(k), v)) {
        if (v === null) m.delete(k);
        else m.set(k, v);
      }
    }
  }

  /** Deletes objects plus any connectors attached to them. */
  function deleteObjects(doc, ids, { origin = null } = {}) {
    const objects = objectsOf(doc);
    const gone = new Set(ids.filter((id) => objects.has(id)));
    objects.forEach((m, id) => {
      if (m.get("type") === "connector" && (gone.has(m.get("from")) || gone.has(m.get("to")))) gone.add(id);
    });
    if (!gone.size) return 0;
    doc.transact(() => gone.forEach((id) => objects.delete(id)), origin);
    return gone.size;
  }

  /**
   * Turns the live doc into the content of an older state, as ordinary edits:
   * the restore syncs to everyone and the person who did it can undo it.
   */
  function restoreState(doc, state, { origin = null } = {}) {
    const old = new Y.Doc();
    Y.applyUpdate(old, state instanceof Uint8Array ? state : new Uint8Array(state));
    const target = new Map(listObjects(old).map((o) => [o.id, o]));
    const objects = objectsOf(doc);
    let changed = 0;
    doc.transact(() => {
      for (const id of [...objects.keys()]) {
        if (!target.has(id)) {
          objects.delete(id);
          changed++;
        }
      }
      for (const [id, o] of target) {
        const m = objects.get(id);
        if (!m) {
          insert(doc, o, id);
          changed++;
          continue;
        }
        const cur = toPlain(m);
        const diff = {};
        for (const k of [...FIELDS, "text"]) if (!same(o[k], cur[k])) diff[k] = o[k] ?? null;
        if (Object.keys(diff).length) {
          applyFields(m, diff);
          changed++;
        }
      }
    }, origin);
    old.destroy();
    return changed;
  }

  /**
   * AI results record what they did ({ created: [ids], moved: [{ id, before }] })
   * so any editor can reverse them later with a normal edit of their own.
   */
  function revertChangeSet(doc, changes, { origin = null } = {}) {
    const objects = objectsOf(doc);
    let n = 0;
    doc.transact(() => {
      n += deleteObjects(doc, changes?.created || [], { origin });
      for (const mv of changes?.moved || []) {
        const m = objects.get(mv.id);
        if (m && mv.before) {
          applyFields(m, mv.before);
          n++;
        }
      }
    }, origin);
    return n;
  }

  return {
    objectsOf,
    toPlain,
    listObjects,
    maxZ,
    createObjects,
    updateObject,
    deleteObjects,
    restoreState,
    revertChangeSet,
    applyFields,
  };
}

module.exports = { createDocHelpers, setText, randomId, FIELDS };
