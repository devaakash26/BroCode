const express = require("express");
const { Adapter: InMemoryAdapter } = require("socket.io-adapter");
const Y = require("yjs");
const { createDocHelpers } = require("../lib/boards/doc");
const { verifyBoardToken, checkInternalSecret, hasSecret } = require("../lib/boards/token");
const { resolveBoardAccess } = require("../lib/boards/access");
const { canEdit, MAX_OBJECTS } = require("../lib/boards/model");
const { createBoardStore } = require("./store");
const { createAiWorker } = require("./ai-worker");
const { createLive } = require("./live");
const { dbErrorReason } = require("./db");

const helpers = createDocHelpers(Y);
const MAX_UPDATE_BYTES = 2 * 1024 * 1024;
// Boards stay in memory this long after the last person leaves, so coming back
// doesn't pay a database load (they are flushed and compacted on eviction).
const IDLE_EVICT_MS = 30 * 60 * 1000;
const MAX_IDLE_DOCS = 200; // beyond this, idle boards are evicted early, oldest first
// How long the role signed into a board token (by the Next.js app, next to the
// database) is trusted. Older tokens, or any role change on the board since the
// token was issued, mean the role is read from the database instead.
const ROLE_TRUST_MS = 2 * 60 * 1000;
const KEEPALIVE_MS = 60 * 1000;
const LOAD_RETRY_MS = 1000;
const LOAD_RETRY_MAX_MS = 15_000;
// A browser that doesn't have the saved board yet waits this long for it.
const LOAD_WAIT_MS = 3000;
const PEER = Symbol("peer-instance");
const LOADED = Symbol("loaded"); // saved state merged into a doc people may already be using
const CURSOR_COLORS = ["#ef4444", "#f97316", "#eab308", "#22c55e", "#14b8a6", "#3b82f6", "#8b5cf6", "#ec4899", "#06b6d4", "#84cc16"];

const room = (boardId) => `board:${boardId}`;
const isBoardId = (id) => typeof id === "string" && /^[A-Za-z0-9_-]{6,40}$/.test(id);

function colorFor(userId) {
  let h = 0;
  for (const c of String(userId)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return CURSOR_COLORS[h % CURSOR_COLORS.length];
}

function toUint8(data) {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return null;
}

/**
 * Mirro realtime sync service, mounted on an existing socket.io server.
 *
 * - Namespace `/boards`; clients authenticate with a signed board token and
 *   their role is read from the database on join (and refreshed on change).
 * - One Y.Doc per open board is kept in memory. Every change — from a socket,
 *   the REST API or the AI worker — is applied to that doc, and a single
 *   doc "update" listener persists it, broadcasts it to the room and forwards
 *   it to other sync instances (socket.io Redis adapter → serverSideEmit).
 * - Internal HTTP API (`/internal/boards/*`, shared secret) lets the Next.js
 *   API read and write objects through the same CRDT.
 */
function registerBoards(io, { prisma, app, getOnlineUsers = async () => [], log = console, aiWorker = process.env.BOARD_AI_WORKER !== "off" }) {
  if (!prisma?.board) {
    log.warn("[board-sync] Prisma board models missing — run `prisma generate` and apply the migration. Boards disabled.");
    return null;
  }
  const nsp = io.of("/boards");
  const store = createBoardStore(prisma, log, { onWrite: (boardId, ok) => setFailing(boardId, docs.get(boardId), !ok) });
  const docs = new Map(); // boardId → { doc, ready, failing, loading, retry, attempts, lastUsed }
  // Forward updates to other sync instances only when the adapter can (e.g.
  // the Redis adapter). The default in-memory adapter can't: it would log an
  // error per call and never answer peer-state requests.
  let peerSync = null;
  const peers = () => {
    if (peerSync === null) peerSync = !!nsp.adapter && nsp.adapter.serverSideEmit !== InMemoryAdapter.prototype.serverSideEmit;
    return peerSync;
  };

  function emitToBoard(boardId, event, payload) {
    nsp.to(room(boardId)).emit(event, payload);
  }

  function toPeers(event, ...args) {
    if (!peers()) return;
    try {
      nsp.serverSideEmit(event, ...args);
    } catch (err) {
      peerSync = false; // in-memory adapter: single instance, nothing to forward
      log.log?.(`[board-sync] single-instance mode (${err.message})`);
    }
  }

  function attach(boardId, entry) {
    const { doc } = entry;
    doc.on("update", (update, origin) => {
      entry.lastUsed = Date.now();
      if (origin === PEER) return; // the instance that made it already persisted + broadcast
      if (origin === LOADED) {
        nsp.local.to(room(boardId)).emit("board:update", update, null);
        return;
      }
      // Until the saved board is loaded, hydrate() saves the difference instead.
      if (entry.ready) store.append(boardId, update, doc.getMap("objects").size);
      const meta = origin && origin.ai ? { ai: origin.ai, by: origin.by } : null;
      const target = origin && origin.socketId ? nsp.to(room(boardId)).except(origin.socketId) : nsp.to(room(boardId));
      target.emit("board:update", update, meta);
      // base64: adapters re-encode binary arguments of serverSideEmit inconsistently
      toPeers("board:peer-update", boardId, Buffer.from(update).toString("base64"));
    });
  }

  function mergePeerState(boardId, doc) {
    if (!peers()) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, 1500); // don't let a slow peer block the join
      try {
        nsp.serverSideEmit("board:peer-state", boardId, (err, responses) => {
          for (const r of responses || []) {
            if (typeof r !== "string") continue;
            try {
              Y.applyUpdate(doc, new Uint8Array(Buffer.from(r, "base64")), LOADED);
            } catch {}
          }
          clearTimeout(timer);
          resolve();
        });
      } catch (err) {
        clearTimeout(timer);
        peerSync = false;
        log.log?.(`[board-sync] single-instance mode (${err.message})`);
        resolve();
      }
    });
  }

  /**
   * The live doc, usable at once. The saved board is merged in behind it (Yjs
   * merges in any order), so neither joining nor editing waits for the database.
   */
  function openDoc(boardId) {
    let entry = docs.get(boardId);
    if (!entry) {
      entry = { doc: new Y.Doc(), ready: false, failing: false, attempts: 0, loading: null, retry: null, lastUsed: Date.now() };
      docs.set(boardId, entry);
      attach(boardId, entry);
      load(boardId, entry);
    }
    entry.lastUsed = Date.now();
    return entry;
  }

  function load(boardId, entry) {
    clearTimeout(entry.retry);
    entry.retry = null;
    entry.loading = hydrate(boardId, entry);
    entry.loading.catch((err) => {
      if (docs.get(boardId) !== entry) return;
      setFailing(boardId, entry, true);
      const delay = Math.min(LOAD_RETRY_MS * 2 ** entry.attempts++, LOAD_RETRY_MAX_MS);
      log.error(`[board-sync] loading ${boardId} failed, retrying in ${delay}ms: ${dbErrorReason(err)}`);
      entry.retry = setTimeout(() => load(boardId, entry), delay);
      entry.retry.unref?.();
    });
    return entry.loading;
  }

  async function hydrate(boardId, entry) {
    const saved = await store.load(boardId);
    if (docs.get(boardId) !== entry) return null; // closed meanwhile
    if (!saved) {
      closeDoc(boardId);
      emitToBoard(boardId, "board:kicked", { reason: "This board was deleted." });
      nsp.in(room(boardId)).disconnectSockets(true);
      return null;
    }
    const { doc } = entry;
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(saved), LOADED);
    // Whatever people did (or brought along) before the load finished.
    if (!Y.equalSnapshots(Y.snapshot(doc), Y.snapshot(saved)))
      store.append(boardId, Y.encodeStateAsUpdate(doc, Y.encodeStateVector(saved)), doc.getMap("objects").size);
    saved.destroy();
    entry.ready = true; // from here on every update is saved as it happens
    entry.attempts = 0;
    setFailing(boardId, entry, false);
    // Another instance may hold updates it hasn't flushed to the database yet.
    await mergePeerState(boardId, doc);
    return doc;
  }

  function setFailing(boardId, entry, failing) {
    if (!entry || entry.failing === failing) return;
    entry.failing = failing;
    nsp.local.to(room(boardId)).emit("board:storage", { ok: !failing });
  }

  function closeDoc(boardId) {
    const entry = docs.get(boardId);
    if (!entry) return;
    docs.delete(boardId);
    clearTimeout(entry.retry);
    entry.doc.destroy();
  }

  /** The doc with everything saved in it, for REST and AI. Throws if the database is down. */
  async function getDoc(boardId) {
    const entry = openDoc(boardId);
    if (!entry.ready && entry.retry) return load(boardId, entry); // between retries: try now
    await entry.loading;
    return docs.get(boardId) === entry ? entry.doc : null;
  }

  async function evictIdle() {
    const now = Date.now();
    const idle = [...docs].filter(([boardId, e]) => (e.ready || !e.doc.store.clients.size) && !nsp.adapter.rooms.get(room(boardId))?.size);
    idle.sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    // Oldest first: evict everything idle for too long, and, if there are still
    // more than MAX_IDLE_DOCS idle boards, the oldest of the rest too.
    let keep = idle.length;
    for (const [boardId, entry] of idle) {
      const expired = now - entry.lastUsed >= IDLE_EVICT_MS;
      if (!expired && keep <= MAX_IDLE_DOCS) continue;
      keep--;
      docs.delete(boardId);
      await store.flush();
      if (store.needsCompaction(boardId)) await store.compact(boardId);
      store.forget(boardId);
      clearTimeout(entry.retry);
      entry.doc.destroy();
    }
  }
  const evictTimer = setInterval(() => evictIdle().catch(() => {}), 60_000);
  evictTimer.unref?.();

  async function peersOf(boardId) {
    const sockets = await nsp.in(room(boardId)).fetchSockets().catch((err) => {
      log.warn("[board-sync] peers from other instances:", err.message);
      return nsp.in(room(boardId)).local.fetchSockets();
    });
    return sockets.map((s) => ({
      peerId: s.id,
      userId: s.data.user.id,
      name: s.data.user.name,
      image: s.data.user.image,
      color: s.data.color,
      role: s.data.role,
      voice: !!s.data.voice,
      muted: !!s.data.muted,
      camera: !!s.data.camera,
    }));
  }
  const broadcastPeers = async (boardId) => emitToBoard(boardId, "board:peers", await peersOf(boardId));
  const live = createLive({ io, nsp, prisma, getOnlineUsers, peersOf, broadcastPeers, room, log });

  const rolesChangedAt = new Map(); // boardId → ms; tokens issued before this re-check the database
  async function refreshRoles(boardId) {
    rolesChangedAt.set(boardId, Date.now());
    const sockets = await nsp.in(room(boardId)).local.fetchSockets();
    for (const s of sockets) {
      const access = await resolveBoardAccess(prisma, boardId, s.data.user.id);
      if (!access) {
        s.emit("board:kicked", { reason: "Your access to this board was removed." });
        s.disconnect(true);
      } else if (access.role !== s.data.role) {
        s.data.role = access.role;
        s.emit("board:role", { role: access.role });
      }
    }
    await broadcastPeers(boardId);
  }

  nsp.on("board:peer-update", (boardId, encoded) => {
    const entry = docs.get(boardId);
    if (!entry?.doc || typeof encoded !== "string") return;
    try {
      Y.applyUpdate(entry.doc, new Uint8Array(Buffer.from(encoded, "base64")), PEER);
    } catch (err) {
      log.warn("[board-sync] bad peer update:", err.message);
    }
  });
  nsp.on("board:peer-state", (boardId, reply) => {
    const entry = docs.get(boardId);
    if (typeof reply === "function") reply(entry?.doc ? Buffer.from(Y.encodeStateAsUpdate(entry.doc)).toString("base64") : null);
  });
  nsp.on("board:peer-refresh-roles", (boardId) => refreshRoles(boardId).catch(() => {}));
  nsp.on("board:peer-closed", (boardId) => closeDoc(boardId));

  // ── Sockets ──────────────────────────────────────────────────────────────────
  if (!hasSecret()) {
    log.error(
      "[board-sync] NEXTAUTH_SECRET (or BOARD_TOKEN_SECRET) is not set on this server. Board tokens are signed by the Next.js app, so this server needs the same value or every browser will fail to connect.",
    );
  }

  // Keep a database connection open: opening one costs several round trips,
  // which is most of a second when the database is in another region.
  // The result is shown on /health, so a wrong DATABASE_URL is easy to spot.
  let dbStatus = "checking";
  let keepalive = null;
  if (typeof prisma.$queryRaw === "function") {
    const ping = async () => {
      let next = "ok";
      try {
        await prisma.$queryRaw`SELECT 1`;
      } catch (err) {
        next = dbErrorReason(err);
      }
      if (next !== dbStatus && next !== "ok") log.error(`[board-sync] database check failed: ${next}. Boards stay live but can't be saved; check DATABASE_URL on this server.`);
      dbStatus = next;
    };
    ping();
    keepalive = setInterval(ping, KEEPALIVE_MS);
    keepalive.unref?.();
  }

  const roleTrusted = (tok, boardId) =>
    !!tok?.role &&
    tok.boardId === boardId &&
    Date.now() - tok.issuedAt < ROLE_TRUST_MS &&
    tok.issuedAt > (rolesChangedAt.get(boardId) || 0);

  nsp.use(async (socket, next) => {
    if (!hasSecret()) return next(new Error("sync_misconfigured"));
    try {
      const tok = verifyBoardToken(socket.handshake.auth?.token);
      if (!tok) return next(new Error("unauthorized"));
      socket.data.token = tok;
      socket.data.tokenBoard = tok.boardId;
      socket.data.color = colorFor(tok.userId);
      // Start loading the board now: the browser joins right after this.
      if (isBoardId(tok.boardId)) {
        openDoc(tok.boardId);
        if (!roleTrusted(tok, tok.boardId)) {
          const access = resolveBoardAccess(prisma, tok.boardId, tok.userId);
          access.catch(() => {});
          socket.prewarm = { boardId: tok.boardId, access, at: Date.now() };
        }
      }
      if (tok.name) {
        // Signed by the Next.js app, which read the user from the database.
        socket.data.user = { id: tok.userId, name: tok.name, image: tok.image };
        return next();
      }
      // Older tokens carry no profile.
      const user = await prisma.user.findUnique({
        where: { id: tok.userId },
        select: { id: true, name: true, email: true, image: true },
      });
      if (!user) return next(new Error("unauthorized"));
      socket.data.user = { id: user.id, name: user.name || user.email.split("@")[0], image: user.image };
      next();
    } catch (err) {
      log.error("[board-sync] auth error:", err.message);
      next(new Error("server_error"));
    }
  });

  nsp.on("connection", (socket) => {
    const user = socket.data.user;
    live.attach(socket);

    socket.on("board:join", async (payload, ack) => {
      if (typeof ack !== "function") return;
      const boardId = payload?.boardId;
      if (!isBoardId(boardId)) return ack({ error: "not_found" });
      if (socket.data.tokenBoard && socket.data.tokenBoard !== boardId) return ack({ error: "forbidden" });
      try {
        const warm = socket.prewarm;
        socket.prewarm = null; // use once: later joins must see role changes
        const tok = socket.data.token;
        let access;
        if (roleTrusted(tok, boardId)) {
          access = { role: tok.role, board: null };
        } else {
          const fresh = warm && warm.boardId === boardId && Date.now() - warm.at < 10_000;
          access = await (fresh ? warm.access : resolveBoardAccess(prisma, boardId, user.id));
        }
        if (!access) return ack({ error: "forbidden" });
        const entry = openDoc(boardId);
        // `seeded`: the browser already got the saved board from the app.
        if (!entry.ready && !payload.seeded) {
          let timer;
          await Promise.race([entry.loading.catch(() => {}), new Promise((r) => (timer = setTimeout(r, LOAD_WAIT_MS)))]);
          clearTimeout(timer);
        }
        if (docs.get(boardId) !== entry) return ack({ error: "not_found" }); // deleted
        const { doc } = entry;
        // The token's role is only good for the first join of this connection.
        if (tok) socket.data.token = { ...tok, role: null };
        if (socket.data.boardId && socket.data.boardId !== boardId) socket.leave(room(socket.data.boardId));
        socket.join(room(boardId));
        socket.data.boardId = boardId;
        socket.data.role = access.role;
        // The browser usually has the saved state already (from the page load or
        // its offline copy): send only what it's missing, plus our state vector
        // so it can send back what we're missing.
        let state;
        const sv = toUint8(payload?.sv);
        try {
          state = sv && sv.byteLength ? Y.encodeStateAsUpdate(doc, sv) : Y.encodeStateAsUpdate(doc);
        } catch {
          state = Y.encodeStateAsUpdate(doc);
        }
        ack({
          ok: true,
          role: access.role,
          board: access.board || store.metaOf(boardId),
          me: { ...user, color: socket.data.color, peerId: socket.id },
          state,
          sv: Y.encodeStateVector(doc),
          stored: !entry.failing,
        });
        broadcastPeers(boardId).catch(() => {});
      } catch (err) {
        log.error("[board-sync] join error:", err);
        ack({ error: "server_error" });
      }
    });

    socket.on("board:update", (data, ack) => {
      const reply = typeof ack === "function" ? ack : () => {};
      const boardId = socket.data.boardId;
      const entry = boardId && docs.get(boardId);
      if (!entry?.doc) return reply({ error: "not_joined" });
      if (!canEdit(socket.data.role)) return reply({ error: "read_only" });
      const update = toUint8(data);
      if (!update || update.byteLength > MAX_UPDATE_BYTES) return reply({ error: "too_large" });
      if (helpers.objectsOf(entry.doc).size > MAX_OBJECTS) return reply({ error: "board_full" });
      try {
        Y.applyUpdate(entry.doc, update, { socketId: socket.id, userId: user.id });
        reply({ ok: true });
      } catch (err) {
        log.warn("[board-sync] bad update:", err.message);
        reply({ error: "bad_update" });
      }
    });

    socket.on("board:cursor", (p) => {
      const boardId = socket.data.boardId;
      if (!boardId || !p) return;
      const x = Number(p.x);
      const y = Number(p.y);
      socket.volatile.to(room(boardId)).emit("board:cursor", {
        peerId: socket.id,
        x: Number.isFinite(x) ? x : null,
        y: Number.isFinite(y) ? y : null,
        sel: Array.isArray(p.sel) ? p.sel.filter((s) => typeof s === "string").slice(0, 50) : [],
      });
    });

    socket.on("disconnect", () => {
      const boardId = socket.data.boardId;
      if (!boardId) return;
      socket.to(room(boardId)).emit("board:peerLeft", { peerId: socket.id });
      broadcastPeers(boardId).catch(() => {});
    });
  });

  // ── AI worker (runs in this process unless BOARD_AI_WORKER=off) ──────────────
  const worker = aiWorker ? createAiWorker({ prisma, getDoc, helpers, emitToBoard, log }) : null;

  // ── Internal HTTP API (Next.js API → sync service) ───────────────────────────
  if (app) {
    const r = express.Router();
    r.use(express.json({ limit: "8mb" }));
    r.use((req, res, next) => (checkInternalSecret(req.get("x-board-internal")) ? next() : res.status(401).json({ error: "unauthorized" })));

    const withDoc = (fn) => async (req, res) => {
      try {
        if (!isBoardId(req.params.id)) return res.status(404).json({ error: "board not found" });
        const doc = await getDoc(req.params.id);
        if (!doc) return res.status(404).json({ error: "board not found" });
        await fn(doc, req, res);
      } catch (err) {
        log.error("[board-sync] internal error:", err);
        res.status(500).json({ error: "sync server error" });
      }
    };
    const restOrigin = (req) => ({ rest: true, userId: req.body?.userId || null });

    r.get("/presence", async (req, res) => {
      try {
        const ids = String(req.query.ids || "").split(",").filter(isBoardId).slice(0, 100);
        const out = {};
        await Promise.all(
          ids.map(async (id) => {
            const seen = new Map();
            for (const p of await peersOf(id)) if (!seen.has(p.userId)) seen.set(p.userId, { id: p.userId, name: p.name, image: p.image, color: p.color });
            if (seen.size) out[id] = [...seen.values()];
          }),
        );
        res.json({ boards: out });
      } catch (err) {
        log.error("[board-sync] presence error:", err.message);
        res.status(500).json({ error: "sync server error" });
      }
    });

    r.get("/boards/:id/objects", withDoc((doc, req, res) => res.json({ objects: helpers.listObjects(doc) })));

    r.post("/boards/:id/objects", withDoc((doc, req, res) => {
      const list = Array.isArray(req.body?.objects) ? req.body.objects : [req.body?.object];
      if (!list.length || !list[0]) return res.status(400).json({ error: "object required" });
      if (helpers.objectsOf(doc).size + list.length > MAX_OBJECTS) return res.status(400).json({ error: "board is full" });
      const out = helpers.createObjects(doc, list, { origin: restOrigin(req), createdBy: req.body?.userId || null });
      if (out.error) return res.status(400).json({ error: out.error });
      res.status(201).json({ ids: out.ids });
    }));

    r.patch("/boards/:id/objects/:oid", withDoc((doc, req, res) => {
      const out = helpers.updateObject(doc, req.params.oid, req.body?.patch || {}, { origin: restOrigin(req) });
      if (out.error) return res.status(out.status || 400).json({ error: out.error });
      res.json({ ok: true, object: helpers.toPlain(helpers.objectsOf(doc).get(req.params.oid)) });
    }));

    r.delete("/boards/:id/objects/:oid", withDoc((doc, req, res) => {
      const n = helpers.deleteObjects(doc, [req.params.oid], { origin: restOrigin(req) });
      if (!n) return res.status(404).json({ error: "object not found" });
      res.json({ ok: true, deleted: n });
    }));

    r.post("/boards/:id/versions", withDoc(async (doc, req, res) => {
      const v = await store.createVersion(req.params.id, doc, {
        label: typeof req.body?.label === "string" ? req.body.label.slice(0, 80) : null,
        userId: req.body?.userId || null,
      });
      emitToBoard(req.params.id, "board:event", { type: "versions" });
      res.status(201).json({ version: v });
    }));

    r.post("/boards/:id/event", (req, res) => {
      if (!isBoardId(req.params.id)) return res.status(404).end();
      if (req.body?.type === "meta") store.setTitle(req.params.id, req.body.title);
      emitToBoard(req.params.id, "board:event", { ...(req.body || {}), type: String(req.body?.type || "refresh") });
      res.json({ ok: true });
    });

    r.post("/boards/:id/refresh-roles", async (req, res) => {
      if (!isBoardId(req.params.id)) return res.status(404).end();
      toPeers("board:peer-refresh-roles", req.params.id);
      await refreshRoles(req.params.id).catch(() => {});
      res.json({ ok: true });
    });

    r.post("/boards/:id/closed", async (req, res) => {
      const boardId = req.params.id;
      emitToBoard(boardId, "board:kicked", { reason: "This board was deleted." });
      nsp.in(room(boardId)).disconnectSockets(true);
      toPeers("board:peer-closed", boardId);
      closeDoc(boardId);
      res.json({ ok: true });
    });

    r.post("/ai/kick", (req, res) => {
      worker?.kick();
      res.json({ ok: true, worker: !!worker });
    });

    app.use("/internal", r);
  }

  log.log?.(`[board-sync] Mirro boards ready (namespace /boards${worker ? ", AI worker on" : ""})`);
  return {
    flush: () => store.flush(),
    getDoc,
    dbStatus: () => dbStatus,
    shutdown: async () => {
      worker?.stop();
      clearInterval(evictTimer);
      clearInterval(keepalive);
      for (const entry of docs.values()) clearTimeout(entry.retry);
      await store.flush();
    },
  };
}

module.exports = { registerBoards };
