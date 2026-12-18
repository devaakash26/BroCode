// Run: npm run test:boards
const test = require("node:test");
const assert = require("node:assert/strict");
const Y = require("yjs");
const { createDocHelpers } = require("../../lib/boards/doc");
const { sanitizeFields, canEdit, canComment, higherRole } = require("../../lib/boards/model");

const H = createDocHelpers(Y);

/** Two-way sync, as the server does on (re)connect. */
function sync(a, b) {
  const ua = Y.encodeStateAsUpdate(a, Y.encodeStateVector(b));
  const ub = Y.encodeStateAsUpdate(b, Y.encodeStateVector(a));
  Y.applyUpdate(b, ua);
  Y.applyUpdate(a, ub);
}

const plain = (doc) => JSON.stringify(H.listObjects(doc));

test("concurrent edits to different fields of one object both survive", () => {
  const a = new Y.Doc();
  const b = new Y.Doc();
  const { ids } = H.createObjects(a, [{ type: "sticky", x: 0, y: 0, text: "idea" }]);
  sync(a, b);
  H.updateObject(a, ids[0], { x: 500, y: 300 }); // A moves it
  H.updateObject(b, ids[0], { color: "#bbf7d0" }); // B recolours it, at the same time
  sync(a, b);
  const o = H.listObjects(a)[0];
  assert.equal(o.x, 500);
  assert.equal(o.color, "#bbf7d0");
  assert.equal(plain(a), plain(b));
});

test("concurrent writes to the same field converge to one value on every replica", () => {
  const a = new Y.Doc();
  const b = new Y.Doc();
  const { ids } = H.createObjects(a, [{ type: "rect", x: 0, y: 0 }]);
  sync(a, b);
  H.updateObject(a, ids[0], { x: 111 });
  H.updateObject(b, ids[0], { x: 222 });
  sync(a, b);
  const xa = H.listObjects(a)[0].x;
  assert.ok(xa === 111 || xa === 222);
  assert.equal(plain(a), plain(b));
});

test("two people typing in the same sticky merge character-wise", () => {
  const a = new Y.Doc();
  const b = new Y.Doc();
  const { ids } = H.createObjects(a, [{ type: "sticky", text: "ship it" }]);
  sync(a, b);
  H.updateObject(a, ids[0], { text: "ship it now" });
  H.updateObject(b, ids[0], { text: "we ship it" });
  sync(a, b);
  assert.equal(H.listObjects(a)[0].text, "we ship it now");
  assert.equal(plain(a), plain(b));
});

test("offline edits from several replicas merge with no lost objects", () => {
  const server = new Y.Doc();
  const clients = Array.from({ length: 6 }, () => new Y.Doc());
  clients.forEach((c, i) => {
    for (let k = 0; k < 50; k++) H.createObjects(c, [{ type: "sticky", x: i * 300, y: k * 220, text: `c${i}-${k}` }]);
  });
  for (const c of clients) sync(c, server); // each reconnects, in turn
  for (const c of clients) sync(c, server);
  assert.equal(H.objectsOf(server).size, 300);
  for (const c of clients) assert.equal(plain(c), plain(server));
});

test("delete wins over a concurrent move (no resurrection)", () => {
  const a = new Y.Doc();
  const b = new Y.Doc();
  const { ids } = H.createObjects(a, [{ type: "sticky" }]);
  sync(a, b);
  H.deleteObjects(a, ids);
  H.updateObject(b, ids[0], { x: 99 });
  sync(a, b);
  assert.equal(H.objectsOf(a).size, 0);
  assert.equal(plain(a), plain(b));
});

test("deleting a shape removes connectors attached to it", () => {
  const d = new Y.Doc();
  const { ids } = H.createObjects(d, [{ type: "rect" }, { type: "rect", x: 400 }]);
  H.createObjects(d, [{ type: "connector", from: ids[0], to: ids[1] }]);
  assert.equal(H.deleteObjects(d, [ids[0]]), 2);
  assert.equal(H.objectsOf(d).size, 1);
});

test("UndoManager undoes only the local user's changes", () => {
  const a = new Y.Doc();
  const b = new Y.Doc();
  const LOCAL = { local: true };
  const um = new Y.UndoManager(H.objectsOf(a), { trackedOrigins: new Set([LOCAL]) });
  H.createObjects(a, [{ type: "sticky", text: "mine" }], { origin: LOCAL });
  H.createObjects(b, [{ type: "sticky", text: "theirs" }]);
  sync(a, b);
  um.undo();
  assert.deepEqual(H.listObjects(a).map((o) => o.text), ["theirs"]);
});

test("an AI change applied with its own origin can be undone by the requester and reverted by anyone", () => {
  class MyAi { constructor(id) { this.ai = id; } }
  const server = new Y.Doc();
  const requester = new Y.Doc();
  const other = new Y.Doc();
  H.createObjects(server, [{ type: "sticky", id: "note1", x: 0, y: 0, text: "a" }]);
  sync(server, requester);
  sync(server, other);

  // Worker applies the result on the server as one transaction.
  const before = Y.encodeStateVector(server);
  const changes = { created: [], moved: [{ id: "note1", before: { x: 0, y: 0 } }] };
  server.transact(() => {
    changes.created.push(...H.createObjects(server, [{ type: "frame", text: "Theme" }]).ids);
    H.applyFields(H.objectsOf(server).get("note1"), { x: 40, y: 60 });
  });
  const aiUpdate = Y.encodeStateAsUpdate(server, before);

  const um = new Y.UndoManager(H.objectsOf(requester), { trackedOrigins: new Set([MyAi]) });
  Y.applyUpdate(requester, aiUpdate, new MyAi("job1"));
  Y.applyUpdate(other, aiUpdate, { remote: true });
  assert.equal(H.objectsOf(requester).size, 2);
  um.undo();
  assert.equal(H.objectsOf(requester).size, 1);
  assert.equal(H.listObjects(requester)[0].x, 0);

  // Anyone else: revert from the stored change set, as a normal edit.
  H.revertChangeSet(other, changes);
  assert.equal(H.objectsOf(other).size, 1);
  assert.equal(H.listObjects(other)[0].x, 0);
});

test("restoreState turns the doc into an older version as ordinary edits", () => {
  const d = new Y.Doc();
  H.createObjects(d, [{ type: "sticky", id: "keep", text: "v1" }]);
  const v1 = Y.encodeStateAsUpdate(d);
  H.updateObject(d, "keep", { text: "v2", x: 50 });
  H.createObjects(d, [{ type: "rect", id: "added" }]);
  const LOCAL = {};
  const um = new Y.UndoManager(H.objectsOf(d), { trackedOrigins: new Set([LOCAL]) });
  H.restoreState(d, v1, { origin: LOCAL });
  assert.deepEqual(H.listObjects(d).map((o) => [o.id, o.text, o.x]), [["keep", "v1", 0]]);
  um.undo();
  assert.equal(H.objectsOf(d).size, 2);
});

test("sanitizeFields validates input", () => {
  assert.ok(sanitizeFields({ type: "nope" }, { create: true }).error);
  assert.ok(sanitizeFields({ type: "sticky", x: "abc" }, { create: true }).error);
  const { fields } = sanitizeFields({ type: "sticky", x: 10, text: 123, color: "javascript:" }, { create: true });
  assert.equal(fields.text, "123");
  assert.equal(fields.color, "#fde68a");
  assert.equal(fields.w, 200);
});

test("roles", () => {
  assert.ok(canEdit("OWNER") && canEdit("EDITOR") && !canEdit("COMMENTER") && !canEdit("VIEWER"));
  assert.ok(canComment("COMMENTER") && !canComment("VIEWER"));
  assert.equal(higherRole("VIEWER", "EDITOR"), "EDITOR");
});
