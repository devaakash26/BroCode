import { prisma } from "@/app/lib/db";
import { canEdit } from "@/lib/boards/model";
import { requireBoard, boardEvent, json, fail, readJson } from "@/lib/boards/server";

export const dynamic = "force-dynamic";

async function load(boardId, id) {
  return prisma.boardComment.findFirst({ where: { id, boardId }, select: { id: true, authorId: true, parentId: true } });
}

/** Resolve/reopen a thread (author or editors), or edit your own comment. */
export async function PATCH(request, { params }) {
  const { error, actor, access } = await requireBoard(request, params.boardId, "COMMENTER");
  if (error) return error;
  const c = await load(params.boardId, params.commentId);
  if (!c) return fail(404, "comment not found");
  const input = await readJson(request);
  const data = {};
  if (typeof input?.resolved === "boolean") {
    if (c.authorId !== actor.user.id && !canEdit(access.role)) return fail(403, "only editors or the author can resolve");
    data.resolved = input.resolved;
  }
  if (typeof input?.body === "string") {
    if (c.authorId !== actor.user.id) return fail(403, "you can only edit your own comments");
    const body = input.body.trim().slice(0, 4000);
    if (!body) return fail(400, "comment body required");
    data.body = body;
  }
  if (!Object.keys(data).length) return fail(400, "nothing to update");
  await prisma.boardComment.update({ where: { id: c.id }, data });
  boardEvent(params.boardId, { type: "comments", by: actor.user.id });
  return json({ ok: true });
}

export async function DELETE(request, { params }) {
  const { error, actor, access } = await requireBoard(request, params.boardId, "COMMENTER");
  if (error) return error;
  const c = await load(params.boardId, params.commentId);
  if (!c) return fail(404, "comment not found");
  if (c.authorId !== actor.user.id && access.role !== "OWNER") return fail(403, "you can only delete your own comments");
  await prisma.boardComment.deleteMany({ where: { OR: [{ id: c.id }, { parentId: c.id }], boardId: params.boardId } });
  boardEvent(params.boardId, { type: "comments", by: actor.user.id });
  return json({ ok: true });
}
