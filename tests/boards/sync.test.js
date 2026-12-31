// The sync server over real sockets, with a fake database that can be down.
process.env.BOARD_TOKEN_SECRET = "test-secret";
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const Y = require("yjs");
const { Server } = require("socket.io");
const { io: connect } = require("socket.io-client");
const { registerBoards } = require("../../board-sync");
const { socketDatabaseUrl, dbErrorReason } = require("../../board-sync/db");
const { signBoardToken } = require("../../lib/boards/token");

const BOARD = "board123";
const quiet = { error() {}, warn() {}, log() {} };
const until = async (fn, ms = 4000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 20))) if (fn()) return;
  assert.fail("timed out waiting");
};
const stateWith = (key) => {
  const doc = new Y.Doc();
  doc.getMap("objects").set(key, 1);
  return Y.encodeStateAsUpdate(doc);
};
const keysOf = (updates) => {
  const doc = new Y.Doc();
  updates.forEach((u) => Y.applyUpdate(doc, new Uint8Array(u)));
  return [...doc.getMap("objects").keys()].sort();
};

async function setup(t, { down = false, slowMs = 0, snapshot = stateWith("saved"), missing = false } = {}) {
  const db = { down, rows: [] };
  const check = async () => {
    if (slowMs) await new Promise((r) => setTimeout(r, slowMs));
    if (db.down) throw Object.assign(new Error("no db"), { errorCode: "P1001" });
  };
  const prisma = {
    $queryRaw: async (sql) => {
      await check();
      if (!sql.join("").includes('"snapshot"')) return []; // ping, or access: nobody
      return missing ? [] : [
        { k: 0, data: snapshot, deleted: false, title: "T", workspaceId: "w", createdById: "u", workspaceName: "W" },
        ...db.rows.map((data, i) => ({ k: 1, id: BigInt(i), data })),
      ];
    },
    board: { findUnique: async () => (await check(), missing ? null : { snapshot, deletedAt: null }), update: async () => {} },
    boardUpdate: {
      findMany: async () => (await check(), db.rows.map((data) => ({ data }))),
      create: async ({ data }) => (await check(), db.rows.push(data.data)),
    },
  };
  const server = http.createServer();
  const io = new Server(server);
  const boards = registerBoards(io, { prisma, log: quiet, aiWorker: false });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const sockets = [];
  t.after(async () => {
    sockets.forEach((s) => s.disconnect());
    db.down = false;
    await boards.shutdown();
    io.close();
  });
  const open = async ({ role = "OWNER", seeded = true, userId = "u1", state } = {}) => {
    const doc = new Y.Doc();
    if (state) Y.applyUpdate(doc, state);
    const token = signBoardToken({ userId, boardId: BOARD, user: { name: userId }, role });
    const s = connect(`http://127.0.0.1:${server.address().port}/boards`, { auth: { token }, transports: ["websocket"], forceNew: true, reconnection: false });
    sockets.push(s);
    const storage = [];
    s.on("board:storage", (e) => storage.push(e.ok));
    s.on("board:update", (u) => Y.applyUpdate(doc, new Uint8Array(u), "remote"));
    await new Promise((resolve, reject) => s.on("connect", resolve).on("connect_error", reject));
    const at = Date.now();
    const res = await s.timeout(6000).emitWithAck("board:join", { boardId: BOARD, sv: Y.encodeStateVector(doc), seeded });
    const ms = Date.now() - at;
    if (res.state) Y.applyUpdate(doc, new Uint8Array(res.state), "remote");
    return { s, doc, res, ms, storage, keys: () => [...doc.getMap("objects").keys()].sort() };
  };
  return { db, boards, open };
}

test("people join and see each other's edits while the database is down; all of it is saved once it's back", async (t) => {
  const { db, boards, open } = await setup(t, { down: true });
  const a = await open();
  const b = await open({ userId: "u2" });
  assert.equal(a.res.ok, true);
  assert.equal(b.res.ok, true);
  await a.s.emitWithAck("board:update", stateWith("fromA"));
  await until(() => b.keys().includes("fromA"));
  await until(() => a.storage.includes(false) || a.res.stored === false);
  await assert.rejects(boards.getDoc(BOARD)); // REST and AI never see a half-loaded board
  assert.equal(db.rows.length, 0);

  db.down = false;
  await until(() => a.keys().includes("saved") && b.keys().includes("saved"), 8000);
  await until(() => db.rows.length > 0);
  assert.deepEqual(keysOf([stateWith("other"), ...db.rows]).includes("fromA"), true);
  await until(() => a.storage.at(-1) === true);
});

test("a slow database doesn't delay joining, and an unchanged board isn't saved again", async (t) => {
  const snapshot = stateWith("saved");
  const { db, boards, open } = await setup(t, { slowMs: 600, snapshot });
  const a = await open({ state: snapshot });
  assert.ok(a.ms < 300, `join took ${a.ms}ms`);
  a.s.emit("board:update", Y.encodeStateAsUpdate(a.doc)); // what the browser sends back after joining
  await boards.getDoc(BOARD);
  await new Promise((r) => setTimeout(r, 1000));
  assert.equal(db.rows.length, 0);
});

test("a browser without the saved board gets it in the join answer", async (t) => {
  const { open } = await setup(t, { slowMs: 200 });
  const a = await open({ seeded: false });
  assert.deepEqual(a.keys(), ["saved"]);
});

test("without a signed role the database still decides: no access, or an error when it is down", async (t) => {
  const { db, open } = await setup(t);
  assert.equal((await open({ role: null })).res.error, "forbidden");
  db.down = true;
  assert.equal((await open({ role: null })).res.error, "server_error");
});

test("a viewer still can't edit while the database is down", async (t) => {
  const { open } = await setup(t, { down: true });
  const v = await open({ role: "VIEWER" });
  assert.equal((await v.s.emitWithAck("board:update", stateWith("x"))).error, "read_only");
});

test("a deleted board closes for people who joined before it was loaded", async (t) => {
  const { open } = await setup(t, { slowMs: 200, missing: true });
  const a = await open();
  await until(() => !a.s.connected);
});

test("database URL: only the transaction pooler gets pgbouncer=true", () => {
  assert.match(socketDatabaseUrl("postgresql://u:p%40x@h.pooler.supabase.com:6543/postgres"), /p%40x@.*pgbouncer=true/);
  for (const url of ["postgresql://u:p@h:5432/postgres", "postgresql://u:p@h:6543/postgres?pgbouncer=true", "nonsense"])
    assert.equal(socketDatabaseUrl(url), url);
});

test("database error reasons never leak connection details", () => {
  assert.equal(dbErrorReason({ errorCode: "P1000", message: "user postgres at secret.host" }), "wrong user or password (P1000)");
  assert.equal(dbErrorReason(new Error("Can't reach database server at `secret.host:5432`")), "can't reach the database");
  assert.equal(dbErrorReason(new Error("secret.host refused")), "database error");
});
