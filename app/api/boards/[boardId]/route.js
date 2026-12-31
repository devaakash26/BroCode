import { prisma } from "@/app/lib/db";
import { signBoardToken } from "@/lib/boards/token";
import { requireBoard, loadBoardState, syncFetch, json, fail, readJson } from "@/lib/boards/server";

export const dynamic = "force-dynamic";

/**
 * Board info, my role, and a short-lived token for the realtime connection.
 * `?state=1` adds the saved content (base64 Yjs update) so the board can be
 * shown before the realtime connection is up.
 */
export async function GET(request, { params }) {
  const { error, actor, access } = await requireBoard(request, params.boardId, "VIEWER");
  if (error) return error;
  const withState = new URL(request.url).searchParams.get("state") === "1";
  const saved = withState ? await loadBoardState(params.boardId) : null;
  return json({
    state: saved?.state,
    stateComplete: saved?.complete,
    board: access.board,
    role: access.role,
    me: actor.user,
    syncToken: signBoardToken({
      userId: actor.user.id,
      boardId: params.boardId,
      ttlSeconds: 12 * 3600,
      user: actor.user,
      role: access.role,
    }),
  });
}

export async function PATCH(request, { params }) {
  const { error } = await requireBoard(request, params.boardId, "EDITOR");
  if (error) return error;
  const body = await readJson(request);
  const title = String(body?.title || "").trim().slice(0, 80);
  if (!title) return fail(400, "title required");
  await prisma.board.update({ where: { id: params.boardId }, data: { title } });
  syncFetch(`/boards/${params.boardId}/event`, { method: "POST", body: { type: "meta", title } }).catch(() => {});
  return json({ ok: true, title });
}

export async function DELETE(request, { params }) {
  const { error } = await requireBoard(request, params.boardId, "OWNER");
  if (error) return error;
  await prisma.board.update({ where: { id: params.boardId }, data: { deletedAt: new Date() } });
  await syncFetch(`/boards/${params.boardId}/closed`, { method: "POST" });
  return json({ ok: true });
}
