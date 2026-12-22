const MAX_PREVIEW_OBJECTS = 400;
const MAX_PREVIEW_POINTS = 120; // x/y pairs per pen stroke
const KEEP = ["id", "type", "x", "y", "w", "h", "color", "z", "from", "to", "route", "fromAt", "toAt", "bendA", "bendB", "lane", "ends", "dash", "stroke", "opacity", "fontSize"];

/** The first part of a board, cut down to what a thumbnail can show. */
function previewObjects(objects) {
  return objects.slice(0, MAX_PREVIEW_OBJECTS).map((o) => {
    const out = {};
    for (const k of KEEP) if (o[k] !== undefined && o[k] !== null) out[k] = o[k];
    if (o.text) out.text = o.text.slice(0, 140);
    if (Array.isArray(o.points)) {
      const pairs = Math.floor(o.points.length / 2);
      const step = Math.max(1, Math.ceil(pairs / MAX_PREVIEW_POINTS));
      out.points = [];
      for (let i = 0; i < pairs; i += step) out.points.push(o.points[i * 2], o.points[i * 2 + 1]);
    }
    return out;
  });
}

module.exports = { previewObjects, MAX_PREVIEW_OBJECTS, MAX_PREVIEW_POINTS };
