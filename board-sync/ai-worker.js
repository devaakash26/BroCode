const { PLANNERS } = require("./ai");

const POLL_MS = 1000;
const CONCURRENCY = 2;
const STALE_MS = 3 * 60 * 1000;
const BOT_EMAIL = "mirro-ai@bot.mirro.local"; // identifies the existing bot account, so it stays
const BOT_NAME = "BroCode AI";

const publicJob = (j) => ({
  id: j.id,
  boardId: j.boardId,
  userId: j.userId,
  kind: j.kind,
  status: j.status,
  progress: j.progress,
  message: j.message,
  input: j.input || null,
  result: j.result || null,
  error: j.error || null,
  createdAt: j.createdAt,
  finishedAt: j.finishedAt || null,
});

/**
 * Async AI worker. Jobs are rows in BoardAiJob; any number of worker processes
 * can poll the table — `FOR UPDATE SKIP LOCKED` hands each job to exactly one.
 * The result is applied to the live board as ONE Yjs transaction whose origin
 * names the job, so it syncs to everyone like a human edit, and the change set
 * is saved on the job so anyone can revert it later.
 */
function createAiWorker({ prisma, getDoc, helpers, emitToBoard, log = console }) {
  let running = 0;
  let stopped = false;
  let botId = null;
  let lastClaimError = 0;

  async function bot() {
    if (botId) return botId;
    const u = await prisma.user.upsert({
      where: { email: BOT_EMAIL },
      update: { name: BOT_NAME },
      create: { email: BOT_EMAIL, name: BOT_NAME, emailVerified: new Date() },
      select: { id: true },
    });
    botId = u.id;
    return botId;
  }

  async function claim() {
    const rows = await prisma.$queryRaw`
      UPDATE "BoardAiJob" SET status = 'RUNNING', "startedAt" = now(), progress = 5, message = 'Starting…'
      WHERE id = (
        SELECT id FROM "BoardAiJob" WHERE status = 'QUEUED'
        ORDER BY "createdAt" LIMIT 1 FOR UPDATE SKIP LOCKED
      )
      RETURNING id`;
    return rows[0]?.id || null;
  }

  async function save(id, data) {
    const job = await prisma.boardAiJob.update({ where: { id }, data });
    emitToBoard(job.boardId, "board:ai", publicJob(job));
    return job;
  }

  async function run(id) {
    const job = await prisma.boardAiJob.findUnique({ where: { id } });
    emitToBoard(job.boardId, "board:ai", publicJob(job));
    try {
      const planner = PLANNERS[job.kind];
      if (!planner) throw new Error(`Unknown AI task “${job.kind}”`);
      const doc = await getDoc(job.boardId);
      if (!doc) throw new Error("Board not found");
      const progress = (p, message) => save(id, { progress: p, message }).catch(() => {});

      const plan = await planner(helpers.listObjects(doc), job.input || {}, progress, log);

      const origin = { ai: job.id, by: job.userId };
      const objects = helpers.objectsOf(doc);
      const changes = { created: [], moved: [] };
      doc.transact(() => {
        if (plan.create.length) {
          const res = helpers.createObjects(doc, plan.create, { origin, createdBy: "ai" });
          if (res.error) throw new Error(res.error);
          changes.created.push(...res.ids);
        }
        for (const mv of plan.move) {
          const m = objects.get(mv.id);
          if (!m) continue;
          changes.moved.push({ id: mv.id, before: { x: m.get("x"), y: m.get("y") }, after: { x: mv.x, y: mv.y } });
          helpers.applyFields(m, { x: mv.x, y: mv.y });
        }
      }, origin);

      let commentCount = 0;
      if (plan.comments?.length) {
        const authorId = await bot();
        await prisma.boardComment.createMany({
          data: plan.comments.map((c) => ({ boardId: job.boardId, objectId: c.objectId, authorId, body: c.body })),
        });
        commentCount = plan.comments.length;
        emitToBoard(job.boardId, "board:event", { type: "comments" });
      }

      let focus = plan.focus || null;
      if (!focus && (changes.created.length || changes.moved.length)) {
        const touched = [...changes.created, ...changes.moved.map((m) => m.id)]
          .map((oid) => helpers.toPlain(objects.get(oid)))
          .filter((o) => o && o.type !== "connector");
        if (touched.length) {
          const minX = Math.min(...touched.map((o) => o.x));
          const minY = Math.min(...touched.map((o) => o.y));
          focus = {
            x: minX,
            y: minY,
            w: Math.max(...touched.map((o) => o.x + o.w)) - minX,
            h: Math.max(...touched.map((o) => o.y + o.h)) - minY,
          };
        }
      }

      await save(id, {
        status: "DONE",
        progress: 100,
        message: plan.summary,
        finishedAt: new Date(),
        result: { changes, summary: plan.summary, engine: plan.engine, focus, commentCount, data: plan.data || null },
      });
    } catch (err) {
      log.warn(`[board-ai] job ${id} failed: ${err.message}`);
      await save(id, { status: "FAILED", error: String(err.message || err).slice(0, 300), finishedAt: new Date() }).catch(() => {});
    }
  }

  async function tick() {
    if (stopped) return;
    while (running < CONCURRENCY) {
      let id;
      try {
        id = await claim();
      } catch (err) {
        if (Date.now() - lastClaimError > 60_000) {
          lastClaimError = Date.now();
          log.error("[board-ai] claim failed (retrying every second):", err.message?.split("\n").pop());
        }
        return;
      }
      if (!id) return;
      running++;
      run(id).finally(() => {
        running--;
        tick();
      });
    }
  }

  async function recoverStale() {
    try {
      await prisma.boardAiJob.updateMany({
        where: { status: "RUNNING", startedAt: { lt: new Date(Date.now() - STALE_MS) } },
        data: { status: "FAILED", error: "The AI worker stopped before finishing. Please try again.", finishedAt: new Date() },
      });
    } catch {}
  }

  const interval = setInterval(tick, POLL_MS);
  const staleInterval = setInterval(recoverStale, 60_000);
  interval.unref?.();
  staleInterval.unref?.();
  recoverStale();

  return {
    kick: () => tick(),
    stop: () => {
      stopped = true;
      clearInterval(interval);
      clearInterval(staleInterval);
    },
  };
}

module.exports = { createAiWorker, publicJob };
