#!/usr/bin/env node
// End-to-end check of a running Mirro deployment (needs MIRRO_EVAL_ENABLED=true).
//   BASE=http://localhost:3000 npm run board-e2e
//   SOCKET_URLS=http://localhost:4100,http://localhost:4101  → clients alternate between sync instances
const Y = require("yjs");
const { io } = require("socket.io-client");
const { createDocHelpers } = require("../lib/boards/doc");

const H = createDocHelpers(Y);
const BASE = (process.env.BASE || "http://localhost:3000").replace(/\/$/, "");
// Comma-separated list to spread clients over several sync instances (Redis adapter test).
const SOCKETS = (process.env.SOCKET_URLS || process.env.SOCKET_URL || BASE).split(",").map((u) => u.trim().replace(/\/$/, ""));
let nextSocket = 0;
let failures = 0;

const ok = (cond, msg) => {
  console.log(`${cond ? "✓" : "✗"} ${msg}`);
  if (!cond) failures++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(path, { token, method = "GET", body } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {}
  return { status: res.status, data };
}

/** A headless board client: same protocol as the browser. */
async function client(boardId, token, name) {
  const { data } = await api(`/api/boards/${boardId}`, { token });
  const doc = new Y.Doc();
  const url = SOCKETS[nextSocket++ % SOCKETS.length];
  const socket = io(`${url}/boards`, { path: "/socket.io", transports: ["websocket"], auth: { token: data.syncToken }, reconnection: false });
  const REMOTE = {};
  let joined = false;
  const join = () =>
    new Promise((resolve, reject) => {
      socket.emit("board:join", { boardId }, (res) => {
        if (res?.error) return reject(new Error(`${name}: ${res.error}`));
        const state = new Uint8Array(res.state);
        Y.applyUpdate(doc, state, REMOTE);
        const missing = Y.encodeStateAsUpdate(doc, Y.encodeStateVectorFromUpdate(state));
        if (missing.byteLength > 2 && ["OWNER", "EDITOR"].includes(res.role)) socket.emit("board:update", missing);
        joined = true;
        resolve(res);
      });
    });
  doc.on("update", (u, origin) => {
    if (origin !== REMOTE && joined && socket.connected) socket.emit("board:update", u);
  });
  socket.on("board:update", (u) => Y.applyUpdate(doc, new Uint8Array(u), REMOTE));
  await new Promise((resolve, reject) => {
    socket.once("connect", resolve);
    socket.once("connect_error", reject);
  });
  const res = await join();
  return {
    doc,
    socket,
    role: res.role,
    offline() {
      joined = false;
      socket.disconnect();
    },
    async online() {
      socket.connect();
      await new Promise((r) => socket.once("connect", r));
      await join();
    },
    close: () => socket.disconnect(),
  };
}

async function waitFor(fn, ms = 10000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await sleep(150);
  }
  return false;
}

(async () => {
  console.log(`Mirro e2e against ${BASE} (sync: ${SOCKETS.join(", ")})\n`);
  const s = await api("/api/eval/session", { method: "POST" });
  ok(s.status === 201 && s.data.board_id, "POST /api/eval/session creates a board with four users");
  const { board_id: id, owner_token: owner, editor_token: editor, commenter_token: commenter, viewer_token: viewer } = s.data;
  const sticky = (i) => ({ type: "sticky", x: (i % 20) * 220, y: Math.floor(i / 20) * 220, w: 200, h: 200, text: `note ${i}` });

  // ── Permissions (server-side) ─────────────────────────────────────────────
  ok((await api(`/api/boards/${id}/objects`)).status === 401, "no token → 401");
  ok((await api(`/api/boards/${id}/objects`, { token: viewer })).status === 200, "viewer can read objects");
  ok((await api(`/api/boards/${id}/objects`, { token: viewer, method: "POST", body: sticky(0) })).status === 403, "viewer cannot create (403)");
  ok((await api(`/api/boards/${id}/objects`, { token: commenter, method: "POST", body: sticky(0) })).status === 403, "commenter cannot create (403)");
  ok((await api(`/api/boards/${id}/share-links`, { token: editor, method: "POST", body: { role: "viewer" } })).status === 403, "editor cannot create share links (owner only)");
  ok((await api(`/api/boards/${id}/share-links`, { token: owner, method: "POST", body: { role: "viewer" } })).status === 201, "owner can create share links");
  const vClient = await client(id, viewer, "viewer");
  const rejected = await new Promise((r) => vClient.socket.emit("board:update", Y.encodeStateAsUpdate((() => { const d = new Y.Doc(); H.createObjects(d, [sticky(1)]); return d; })()), r));
  ok(rejected?.error === "read_only", "viewer's CRDT update over the socket is rejected");
  vClient.close();

  // ── REST through the CRDT, many users at once ─────────────────────────────
  const watchers = await Promise.all([client(id, owner, "w1"), client(id, editor, "w2")]);
  const posts = await Promise.all(
    Array.from({ length: 120 }, (_, i) => api(`/api/boards/${id}/objects`, { token: i % 2 ? owner : editor, method: "POST", body: sticky(i) })),
  );
  ok(posts.every((p) => p.status === 201 && p.data.id), "120 concurrent POSTs from two users all return {id}");
  const ids = posts.map((p) => p.data.id);
  const patches = await Promise.all(ids.slice(0, 60).map((oid, i) => api(`/api/boards/${id}/objects/${oid}`, { token: i % 2 ? owner : editor, method: "PATCH", body: { text: `edited ${i}`, x: 5000 + i } })));
  ok(patches.every((p) => p.status === 200), "60 concurrent PATCHes succeed");
  const list = await api(`/api/boards/${id}/objects`, { token: viewer });
  ok(list.data.objects.length === 120, `GET returns all 120 objects (got ${list.data.objects.length})`);
  ok(list.data.objects.filter((o) => o.text.startsWith("edited")).length === 60, "all 60 patches are visible");
  ok(
    await waitFor(() => watchers.every((w) => H.objectsOf(w.doc).size === 120 && H.listObjects(w.doc).filter((o) => o.text.startsWith("edited")).length === 60)),
    "connected browsers received every REST change live",
  );

  // ── 6 concurrent socket editors ───────────────────────────────────────────
  const six = await Promise.all(Array.from({ length: 6 }, (_, i) => client(id, i % 2 ? owner : editor, `c${i}`)));
  six.forEach((c, i) => {
    for (let k = 0; k < 40; k++) H.createObjects(c.doc, [{ ...sticky(k), x: 10000 + i * 300, text: `c${i}-${k}` }]);
  });
  // everyone edits the same sticky's text and position at once
  const shared = ids[100];
  six.forEach((c, i) => H.updateObject(c.doc, shared, { x: 7000 + i, color: "#bbf7d0" }));
  const expected = 120 + 6 * 40;
  ok(
    await waitFor(async () => {
      const g = await api(`/api/boards/${id}/objects`, { token: viewer });
      return g.data.objects.length === expected && six.every((c) => H.objectsOf(c.doc).size === expected);
    }, 15000),
    `6 browsers × 40 edits: server and all clients have ${expected} objects (no lost edits)`,
  );
  const states = six.map((c) => JSON.stringify(H.listObjects(c.doc)));
  ok(states.every((st) => st === states[0]), "all 6 replicas converged to identical state");

  // ── Offline edits merge on reconnect ──────────────────────────────────────
  const off = six[0];
  off.offline();
  H.createObjects(off.doc, [{ ...sticky(0), text: "written offline" }]);
  H.updateObject(off.doc, ids[1], { text: "offline edit" });
  await api(`/api/boards/${id}/objects/${ids[2]}`, { token: owner, method: "PATCH", body: { text: "online edit meanwhile" } });
  await off.online();
  ok(
    await waitFor(async () => {
      const g = (await api(`/api/boards/${id}/objects`, { token: viewer })).data.objects;
      return g.some((o) => o.text === "written offline") && g.find((o) => o.id === ids[1])?.text === "offline edit" && H.listObjects(off.doc).find((o) => o.id === ids[2])?.text === "online edit meanwhile";
    }),
    "offline edits reach the server and the offline client gets edits it missed",
  );
  six.forEach((c) => c.close());
  watchers.forEach((c) => c.close());

  // ── Versions ──────────────────────────────────────────────────────────────
  const v = await api(`/api/boards/${id}/versions`, { token: editor, method: "POST", body: { label: "e2e" } });
  ok(v.status === 201 && v.data.version.objectCount >= expected, "editor saves a version from the live doc");
  ok((await api(`/api/boards/${id}/versions/${v.data.version.id}`, { token: viewer })).data.state?.length > 100, "version state downloadable for restore");

  // ── Comments + mentions ───────────────────────────────────────────────────
  const members = (await api(`/api/boards/${id}/members`, { token: commenter })).data.members;
  const ownerUser = members.find((m) => m.role === "OWNER");
  const c = await api(`/api/boards/${id}/comments`, { token: commenter, method: "POST", body: { objectId: ids[0], body: `@${ownerUser.name} look at this`, mentions: [ownerUser.id] } });
  ok(c.status === 201 && c.data.comment.mentions.includes(ownerUser.id), "commenter comments on an object with a mention");
  ok((await api(`/api/boards/${id}/comments`, { token: viewer, method: "POST", body: { body: "hi" } })).status === 403, "viewer cannot comment (403)");
  const reply = await api(`/api/boards/${id}/comments`, { token: owner, method: "POST", body: { parentId: c.data.comment.id, body: "on it" } });
  ok(reply.status === 201 && reply.data.comment.objectId === ids[0], "threaded reply inherits the object");

  // ── AI facilitator ────────────────────────────────────────────────────────
  const aiWatcher = await client(id, viewer, "ai-watch");
  const job = async (body) => {
    const r = await api(`/api/boards/${id}/ai`, { token: editor, method: "POST", body });
    if (r.status !== 202) return { status: "HTTP " + r.status, error: r.data?.error };
    let j;
    await waitFor(async () => {
      j = (await api(`/api/boards/${id}/ai`, { token: viewer })).data.jobs.find((x) => x.id === r.data.job.id);
      return j && (j.status === "DONE" || j.status === "FAILED");
    }, 60000);
    return j;
  };
  const before = H.objectsOf(aiWatcher.doc).size;
  const cl = await job({ kind: "cluster", ids: ids.slice(0, 12) });
  ok(cl?.status === "DONE" && cl.result.changes.created.length >= 1 && cl.result.changes.moved.length === 12, `cluster: ${cl?.message || cl?.error}`);
  const dg = await job({ kind: "diagram", prompt: "draw the architecture of a URL shortener", x: 0, y: -3000 });
  ok(dg?.status === "DONE" && dg.result.changes.created.length >= 8, `diagram: ${dg?.message || dg?.error}`);
  const sm = await job({ kind: "summary" });
  ok(sm?.status === "DONE", `summary: ${sm?.message || sm?.error}`);
  const after = before + cl.result.changes.created.length + dg.result.changes.created.length + sm.result.changes.created.length;
  ok(await waitFor(() => H.objectsOf(aiWatcher.doc).size === after), "AI results arrived at a connected browser as CRDT updates");
  // Any editor can revert an AI change as their own edit.
  const undoer = await client(id, owner, "undoer");
  H.revertChangeSet(undoer.doc, dg.result.changes);
  ok(await waitFor(() => H.objectsOf(aiWatcher.doc).size === after - dg.result.changes.created.length), "reverting the diagram removed it for everyone");
  aiWatcher.close();
  undoer.close();

  // ── 2,000-object board load ───────────────────────────────────────────────
  const s2 = (await api("/api/eval/session", { method: "POST" })).data;
  const big = Array.from({ length: 2000 }, (_, i) => sticky(i));
  const b1 = await api(`/api/boards/${s2.board_id}/objects`, { token: s2.owner_token, method: "POST", body: { objects: big } });
  ok(b1.status === 201 && b1.data.ids.length === 2000, "batch-created a 2,000-object board");
  await sleep(1500);
  const t0 = Date.now();
  const bigClient = await client(s2.board_id, s2.viewer_token, "big");
  const ms = Date.now() - t0;
  ok(H.objectsOf(bigClient.doc).size === 2000 && ms < 2000, `2,000-object board synced to a new client in ${ms} ms`);
  bigClient.close();

  console.log(`\n${failures ? `${failures} check(s) failed` : "All checks passed"}`);
  process.exit(failures ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
