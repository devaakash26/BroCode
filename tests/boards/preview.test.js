const test = require("node:test");
const assert = require("node:assert/strict");
const { previewObjects, MAX_PREVIEW_OBJECTS, MAX_PREVIEW_POINTS } = require("../../lib/boards/preview");

test("a preview stays small however big the board is", () => {
  const pen = { id: "p", type: "pen", x: 0, y: 0, w: 10, h: 10, points: Array.from({ length: 4000 }, (_, i) => i / 4000) };
  const notes = Array.from({ length: MAX_PREVIEW_OBJECTS + 50 }, (_, i) => ({ id: `n${i}`, type: "sticky", x: i, y: 0, w: 1, h: 1, text: "a".repeat(5000) }));
  const out = previewObjects([pen, ...notes]);
  assert.equal(out.length, MAX_PREVIEW_OBJECTS);
  assert.ok(out[0].points.length <= MAX_PREVIEW_POINTS * 2);
  assert.equal(out[0].points.length % 2, 0);
  assert.equal(out[1].text.length, 140);
});

test("a preview doesn't say who made each object", () => {
  const [o] = previewObjects([{ id: "a", type: "rect", x: 1, y: 2, w: 3, h: 4, text: "", createdBy: "user-1" }]);
  assert.deepEqual(o, { id: "a", type: "rect", x: 1, y: 2, w: 3, h: 4 });
});
