import { prisma } from "@/app/lib/db";
import { boardPeople } from "@/lib/boards/access";
import { requireBoard, boardEvent, json, fail, readJson } from "@/lib/boards/server";

export const dynamic = "force-dynamic";

const AUTHOR = { select: { id: true, name: true, image: true } };

export async function GET(request, { params }) {
  const { error } = await requireBoard(request, params.boardId, "VIEWER");
  if (error) return error;
  const comments = await prisma.boardComment.findMany({
    where: { boardId: params.boardId },
    orderBy: { createdAt: "asc" },
    take: 2000,
    include: { author: AUTHOR },
  });
  return json({ comments });
}

/**
 * Body: { body, objectId?, parentId?, mentions?: [userId] }. Mentions are
 * checked against the people who can open the board; each one (and the author
 * of the thread being replied to) gets a notification.
 */
export async function POST(request, { params }) {
  const { error, actor, access } = await requireBoard(request, params.boardId, "COMMENTER");
  if (error) return error;
  const input = await readJson(request);
  const body = String(input?.body || "").trim().slice(0, 4000);
  if (!body) return fail(400, "comment body required");

  let parent = null;
  if (input?.parentId) {
    parent = await prisma.boardComment.findFirst({
      where: { id: String(input.parentId), boardId: params.boardId, parentId: null },
      select: { id: true, objectId: true, authorId: true },
    });
    if (!parent) return fail(404, "thread not found");
  }
  const objectId = parent ? parent.objectId : typeof input?.objectId === "string" ? input.objectId.slice(0, 64) : null;

  const people = await boardPeople(prisma, params.boardId);
  const allowed = new Set(people.map((p) => p.id));
  const mentions = [...new Set(Array.isArray(input?.mentions) ? input.mentions : [])]
    .filter((id) => typeof id === "string" && allowed.has(id) && id !== actor.user.id)
    .slice(0, 20);

  const comment = await prisma.boardComment.create({
    data: { boardId: params.boardId, objectId, parentId: parent?.id || null, authorId: actor.user.id, body, mentions },
    include: { author: AUTHOR },
  });

  const who = actor.user.name || "Someone";
  const snippet = body.length > 140 ? `${body.slice(0, 137)}…` : body;
  const actionUrl = `/boards/${params.boardId}?comment=${parent?.id || comment.id}`;
  const notes = mentions.map((userId) => ({
    userId,
    senderId: actor.user.id,
    type: "MENTION",
    title: `${who} mentioned you on “${access.board.title}”`,
    message: snippet,
    actionUrl,
    metadata: { boardId: params.boardId, commentId: comment.id, objectId },
  }));
  if (parent && parent.authorId !== actor.user.id && !mentions.includes(parent.authorId) && allowed.has(parent.authorId)) {
    notes.push({
      userId: parent.authorId,
      senderId: actor.user.id,
      type: "MENTION",
      title: `${who} replied to your comment on “${access.board.title}”`,
      message: snippet,
      actionUrl,
      metadata: { boardId: params.boardId, commentId: comment.id, objectId },
    });
  }
  if (notes.length) await prisma.notification.createMany({ data: notes }).catch(() => {});

  boardEvent(params.boardId, {
    type: "comments",
    by: actor.user.id,
    byName: who,
    commentId: comment.id,
    notify: notes.map((n) => n.userId),
    snippet,
  });
  return json({ comment }, 201);
}
