import { requireBoard, syncFetch, json, fail, readJson } from "@/lib/boards/server";

export const dynamic = "force-dynamic";

export async function GET(request, { params }) {
  const { error } = await requireBoard(request, params.boardId, "VIEWER");
  if (error) return error;
  const { status, data } = await syncFetch(`/boards/${params.boardId}/objects`);
  if (status !== 200) return json(data, status);
  const obj = data.objects.find((o) => o.id === params.objectId);
  return obj ? json(obj) : fail(404, "object not found");
}

export async function PATCH(request, { params }) {
  const { error, actor } = await requireBoard(request, params.boardId, "EDITOR");
  if (error) return error;
  const patch = await readJson(request);
  if (!patch || typeof patch !== "object") return fail(400, "JSON body required");
  const { status, data } = await syncFetch(`/boards/${params.boardId}/objects/${encodeURIComponent(params.objectId)}`, {
    method: "PATCH",
    body: { patch, userId: actor.user.id },
  });
  return json(status === 200 ? { ok: true, id: params.objectId, object: data.object } : data, status);
}

export async function DELETE(request, { params }) {
  const { error, actor } = await requireBoard(request, params.boardId, "EDITOR");
  if (error) return error;
  const { status, data } = await syncFetch(`/boards/${params.boardId}/objects/${encodeURIComponent(params.objectId)}`, {
    method: "DELETE",
    body: { userId: actor.user.id },
  });
  return json(data, status);
}
