// Run: npm run test:boards
const test = require("node:test");
const assert = require("node:assert/strict");
const Y = require("yjs");
const { createBoardStore } = require("../../board-sync/store");

const quiet = { error() {}, warn() {}, log() {} };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function edit(doc, key) {
  let update;
  doc.once("update", (u) => (update = u));
  doc.getMap("objects").set(key, 1);
  return update;
}

function fakeDb({ failWrites = 0, code } = {}) {
  const db = { snapshot: null, rows: [], attempts: 0 };
  db.prisma = {
    board: {
      findUnique: async () => ({ snapshot: db.snapshot, deletedAt: null }),
      update: async () => {},
    },
    boardUpdate: {
      findMany: async () => [...db.rows],
      create: async ({ data }) => {
        db.attempts++;
        if (failWrites-- > 0) throw Object.assign(new Error("db down"), { code });
        db.rows.push({ data: data.data });
      },
    },
  };
  return db;
}

test("edits survive a failed database write", async () => {
  const db = fakeDb({ failWrites: 1 });
  const store = createBoardStore(db.prisma, quiet);
  await store.load("board1");
  const doc = new Y.Doc();
  store.append("board1", edit(doc, "a"), 1);
  await store.flush();
  assert.equal(db.rows.length, 0);
  store.append("board1", edit(doc, "b"), 2);
  await wait(2300);
  const saved = await store.load("board1");
  assert.deepEqual([...saved.getMap("objects").keys()].sort(), ["a", "b"]);
});

test("edits to a deleted board are not retried", async () => {
  const db = fakeDb({ failWrites: 5, code: "P2003" });
  const store = createBoardStore(db.prisma, quiet);
  store.append("board1", edit(new Y.Doc(), "a"), 1);
  await store.flush();
  await store.flush();
  assert.equal(db.attempts, 1);
});

test("loading while the log is being compacted loses nothing", async () => {
  const db = fakeDb();
  const update = edit(new Y.Doc(), "a");
  db.rows.push({ data: update });
  // Compaction commits right after the first query, whichever that is.
  const compactAfter = (obj, name) => {
    const original = obj[name];
    obj[name] = async (...args) => {
      const result = await original(...args);
      db.snapshot = update;
      db.rows = [];
      return result;
    };
  };
  compactAfter(db.prisma.board, "findUnique");
  compactAfter(db.prisma.boardUpdate, "findMany");
  const doc = await createBoardStore(db.prisma, quiet).load("board1");
  assert.equal(doc.getMap("objects").get("a"), 1);
});

test("single-query load: snapshot then updates, and deleted boards are null", async () => {
  const snap = edit(new Y.Doc(), "a");
  const upd = edit(new Y.Doc(), "b");
  const rows = [
    { k: 0, id: null, data: Buffer.from(snap), deleted: false, title: "T", workspaceId: "w", createdById: "u", workspaceName: "W" },
    { k: 1, id: 1n, data: Buffer.from(upd), deleted: false },
  ];
  const prisma = { $queryRaw: async () => rows };
  const store = createBoardStore(prisma, quiet);
  const doc = await store.load("board1");
  assert.deepEqual([...doc.getMap("objects").keys()].sort(), ["a", "b"]);
  assert.equal(store.metaOf("board1").title, "T");

  rows[0].deleted = true;
  assert.equal(await createBoardStore(prisma, quiet).load("board1"), null);
  assert.equal(await createBoardStore({ $queryRaw: async () => [] }, quiet).load("nope"), null);
});
