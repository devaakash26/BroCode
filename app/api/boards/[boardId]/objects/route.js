import { requireBoard, syncFetch, json, fail, readJson } from "@/lib/boards/server";

export const dynamic = "force-dynamic";

// Objects are never written to the database directly: every read and write
// goes through the sync service's live Yjs doc, so browsers see REST changes
// instantly and REST sees browser changes instantly.

export async function GET(request, { params }) {
  const { error } = await requireBoard(request, params.boardId, "VIEWER");
  if (error) return error;
  const { status, data } = await syncFetch(`/boards/${params.boardId}/objects`);
  return json(status === 200 ? { objects: data.objects } : data, status);
}

export async function POST(request, { params }) {
  const { error, actor } = await requireBoard(request, params.boardId, "EDITOR");
  if (error) return error;
  const body = await readJson(request);
  if (!body || typeof body !== "object") return fail(400, "JSON body required");
  const batch = Array.isArray(body.objects);
  if (batch && body.objects.length > 2500) return fail(400, "at most 2500 objects per request");
  const { status, data } = await syncFetch(`/boards/${params.boardId}/objects`, {
    method: "POST",
    body: { objects: batch ? body.objects : [body], userId: actor.user.id },
  });
  if (status !== 201) return json(data, status);
  return json(batch ? { ids: data.ids } : { id: data.ids[0] }, 201);
}
