import { prisma } from "@/app/lib/db";
import { requireBoard, syncFetch, json, fail, readJson } from "@/lib/boards/server";
import { dailyLimitError } from "@/lib/boards/ai-limit";

export const dynamic = "force-dynamic";

// cluster/diagram/summary edit the board → editors. critique only leaves comments → commenters.
const KINDS = { cluster: "EDITOR", diagram: "EDITOR", summary: "EDITOR", critique: "COMMENTER" };
const PER_MINUTE = 12;

export async function GET(request, { params }) {
  const { error } = await requireBoard(request, params.boardId, "VIEWER");
  if (error) return error;
  const jobs = await prisma.boardAiJob.findMany({
    where: { boardId: params.boardId },
    orderBy: { createdAt: "desc" },
    take: 30,
    select: {
      id: true, boardId: true, userId: true, kind: true, status: true, progress: true,
      message: true, input: true, result: true, error: true, createdAt: true, finishedAt: true,
    },
  });
  return json({ jobs });
}

/**
 * Queues an AI job and returns at once (202). The worker in the sync service
 * picks it up, streams progress over the board socket ("board:ai"), and
 * applies the result to the board as one CRDT transaction.
 */
export async function POST(request, { params }) {
  const body = await readJson(request);
  const kind = body?.kind;
  if (!KINDS[kind]) return fail(400, `kind must be one of ${Object.keys(KINDS).join(", ")}`);
  const { error, actor } = await requireBoard(request, params.boardId, KINDS[kind]);
  if (error) return error;

  const recent = await prisma.boardAiJob.count({
    where: { userId: actor.user.id, createdAt: { gt: new Date(Date.now() - 60_000) } },
  });
  if (recent >= PER_MINUTE) return fail(429, "Too many AI requests — wait a minute.");

  const input = {};
  if (kind === "cluster") {
    input.ids = (Array.isArray(body.ids) ? body.ids : []).filter((x) => typeof x === "string").slice(0, 300);
    if (input.ids.length < 2) return fail(400, "select at least two sticky notes");
  }
  if (kind === "diagram") {
    input.prompt = String(body.prompt || "").trim().slice(0, 2000);
    if (!input.prompt) return fail(400, "prompt required");
    input.detail = ["simple", "detailed", "complex"].includes(body.detail) ? body.detail : "detailed";
    input.useBoard = body.useBoard === true;
    input.x = Number.isFinite(body.x) ? body.x : 0;
    input.y = Number.isFinite(body.y) ? body.y : 0;
  }

  // Last, so a request we would refuse anyway gets its own message.
  const overLimit = await dailyLimitError(prisma, actor.user.id);
  if (overLimit) return fail(429, overLimit);

  const job = await prisma.boardAiJob.create({
    data: { boardId: params.boardId, userId: actor.user.id, kind, input, message: "Queued" },
    select: { id: true, boardId: true, userId: true, kind: true, status: true, progress: true, message: true, input: true, createdAt: true },
  });
  syncFetch("/ai/kick", { method: "POST" }).catch(() => {});
  return json({ job }, 202);
}
