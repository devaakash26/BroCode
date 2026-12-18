import { paintOrder } from './render';

/**
 * Plain-object mirror of doc.getMap("objects"), updated incrementally from Yjs
 * events (only the objects that changed are re-read), with a cached paint
 * order. Rendering reads this instead of walking Y.Maps every frame.
 */
export function createObjectStore(doc, helpers) {
  const objects = helpers.objectsOf(doc);
  const map = new Map();
  const subs = new Set();
  let sorted = null;
  let version = 0;

  objects.forEach((m, id) => {
    const o = helpers.toPlain(m);
    if (o?.type) map.set(id, o);
  });

  const handler = (events) => {
    const touched = new Set();
    for (const e of events) {
      if (e.target === objects) e.changes.keys.forEach((_, k) => touched.add(k));
      else if (typeof e.path[0] === 'string') touched.add(e.path[0]);
    }
    for (const id of touched) {
      const m = objects.get(id);
      const o = m && helpers.toPlain(m);
      if (o?.type) map.set(id, o);
      else map.delete(id);
    }
    sorted = null;
    version++;
    subs.forEach((fn) => fn(touched));
  };
  objects.observeDeep(handler);

  return {
    map,
    get version() {
      return version;
    },
    get size() {
      return map.size;
    },
    list() {
      if (!sorted) sorted = paintOrder([...map.values()]);
      return sorted;
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    destroy() {
      objects.unobserveDeep(handler);
    },
  };
}
