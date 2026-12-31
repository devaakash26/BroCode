const Y = require("yjs");
const { loadBoardParts } = require("../lib/boards/access");

const FLUSH_MS = 250;
const RETRY_MS = 2000; // after a failed write
const BOARD_GONE = ["P2003", "P2025"]; // Prisma: the board row no longer exists
const COMPACT_AFTER_ROWS = 100;
const COMPACT_AFTER_MS = 2 * 60 * 1000; // …or this long after the last compaction, if anything changed
const AUTO_VERSION_MS = 10 * 60 * 1000;
const TOUCH_MS = 30_000;

function createBoardStore(prisma, log = console, { onWrite = () => {} } = {}) {
  const pending = new Map(); // boardId → Uint8Array[]
  const rowsSinceCompact = new Map();
  const lastTouch = new Map();
  const lastCompact = new Map();
  const counts = new Map(); // boardId → latest object count
  let timer = null;
  let flushing = Promise.resolve();
  const metas = new Map(); // boardId → { id, title, workspaceId, workspaceName, createdById }

  async function load(boardId) {
    const parts = await readBoard(boardId);
    if (!parts) return null;
    if (parts.meta) metas.set(boardId, parts.meta);
    const doc = new Y.Doc();
    if (parts.snapshot) Y.applyUpdate(doc, parts.snapshot);
    for (const u of parts.updates) Y.applyUpdate(doc, u);
    rowsSinceCompact.set(boardId, parts.updates.length);
    lastCompact.set(boardId, Date.now());
    return doc;
  }

  async function readBoard(boardId) {
    if (typeof prisma.$queryRaw === "function") {
      try {
        return await loadBoardParts(prisma, boardId);
      } catch (err) {
        log.warn?.(`[board-sync] single-query load failed, using fallback: ${err.message?.split("\n").pop()}`);
      }
    }
    // Updates before snapshot: if a compaction lands in between, its snapshot
    // already contains them. The other way round they would be missed.
    const rows = await prisma.boardUpdate.findMany({
      where: { boardId },
      orderBy: { id: "asc" },
      select: { data: true },
    });
    const board = await prisma.board.findUnique({
      where: { id: boardId },
      select: { snapshot: true, deletedAt: true },
    });
    if (!board || board.deletedAt) return null;
    return { snapshot: board.snapshot, updates: rows.map((r) => r.data) };
  }

  function append(boardId, update, objectCount) {
    if (objectCount !== undefined) counts.set(boardId, objectCount);
    if (!pending.has(boardId)) pending.set(boardId, []);
    pending.get(boardId).push(update);
    if (!timer) timer = setTimeout(() => flush().catch(() => {}), FLUSH_MS);
  }

  async function flushOnce() {
    timer = null;
    const batch = [...pending.entries()];
    pending.clear();
    for (const [boardId, updates] of batch) {
      const data = updates.length === 1 ? updates[0] : Y.mergeUpdates(updates);
      try {
        await prisma.boardUpdate.create({ data: { boardId, data: Buffer.from(data) } });
      } catch (err) {
        log.error(`[board-sync] persist ${boardId} failed:`, err.message?.split("\n").pop());
        if (!BOARD_GONE.includes(err.code)) {
          onWrite(boardId, false);
          // Keep the edits, in order, and write them once the database is back.
          pending.set(boardId, [data, ...(pending.get(boardId) || [])]);
          if (!timer) timer = setTimeout(() => flush().catch(() => {}), RETRY_MS);
        }
        continue;
      }
      onWrite(boardId, true);
      const n = (rowsSinceCompact.get(boardId) || 0) + 1;
      rowsSinceCompact.set(boardId, n);
      if (n >= COMPACT_AFTER_ROWS || Date.now() - (lastCompact.get(boardId) || 0) > COMPACT_AFTER_MS) await compact(boardId);
      else if (Date.now() - (lastTouch.get(boardId) || 0) > TOUCH_MS) {
        lastTouch.set(boardId, Date.now());
        const data = { lastActiveAt: new Date() };
        if (counts.has(boardId)) data.objectCount = counts.get(boardId);
        prisma.board.update({ where: { id: boardId }, data }).catch(() => {});
      }
    }
  }

  /** Writes everything buffered so far. Safe to call concurrently. */
  function flush() {
    flushing = flushing.then(flushOnce, flushOnce);
    return flushing;
  }

  /**
   * Folds the update log into Board.snapshot. Rebuilt from the database (not
   * this process's memory) so it's correct with several sync instances, and
   * guarded by an advisory lock so two instances never compact at once.
   */
  async function compact(boardId) {
    try {
      await prisma.$transaction(
        async (tx) => {
          const [{ locked }] = await tx.$queryRaw`SELECT pg_try_advisory_xact_lock(hashtext(${boardId})) AS locked`;
          if (!locked) return;
          const board = await tx.board.findUnique({ where: { id: boardId }, select: { snapshot: true } });
          const rows = await tx.boardUpdate.findMany({
            where: { boardId },
            orderBy: { id: "asc" },
            select: { id: true, data: true },
          });
          if (!board || !rows.length) return;
          const doc = new Y.Doc();
          if (board.snapshot) Y.applyUpdate(doc, board.snapshot);
          for (const r of rows) Y.applyUpdate(doc, r.data);
          const state = Buffer.from(Y.encodeStateAsUpdate(doc));
          const objectCount = doc.getMap("objects").size;
          doc.destroy();
          await tx.board.update({
            where: { id: boardId },
            data: { snapshot: state, objectCount, lastActiveAt: new Date() },
          });
          await tx.boardUpdate.deleteMany({ where: { boardId, id: { lte: rows[rows.length - 1].id } } });
          const last = await tx.boardVersion.findFirst({
            where: { boardId, auto: true },
            orderBy: { createdAt: "desc" },
            select: { createdAt: true },
          });
          if (!last || Date.now() - last.createdAt.getTime() > AUTO_VERSION_MS) {
            await tx.boardVersion.create({ data: { boardId, auto: true, label: "Autosave", state, objectCount } });
          }
        },
        { timeout: 30_000, maxWait: 10_000 },
      );
      rowsSinceCompact.set(boardId, 0);
      lastCompact.set(boardId, Date.now());
    } catch (err) {
      log.error(`[board-sync] compact ${boardId} failed:`, err.message?.split("\n").pop());
    }
  }

  async function createVersion(boardId, doc, { label = null, userId = null, auto = false } = {}) {
    await flush();
    return prisma.boardVersion.create({
      data: {
        boardId,
        label,
        auto,
        createdById: userId,
        state: Buffer.from(Y.encodeStateAsUpdate(doc)),
        objectCount: doc.getMap("objects").size,
      },
      select: { id: true, label: true, auto: true, objectCount: true, createdAt: true, createdById: true },
    });
  }

  const needsCompaction = (boardId) => (rowsSinceCompact.get(boardId) || 0) > 0;
  const forget = (boardId) => {
    rowsSinceCompact.delete(boardId);
    lastTouch.delete(boardId);
    lastCompact.delete(boardId);
    counts.delete(boardId);
    metas.delete(boardId);
  };

  /** Board info read with the last load (null when loaded via the fallback path). */
  const metaOf = (boardId) => metas.get(boardId) || null;
  const setTitle = (boardId, title) => {
    const m = metas.get(boardId);
    if (m && typeof title === "string") m.title = title;
  };

  return { load, append, flush, compact, createVersion, needsCompaction, forget, metaOf, setTitle };
}

module.exports = { createBoardStore };
