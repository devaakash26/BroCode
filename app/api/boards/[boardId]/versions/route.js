import { prisma } from "@/app/lib/db";
import { requireBoard, syncFetch, json, readJson } from "@/lib/boards/server";

export const dynamic = "force-dynamic";

export async function GET(request, { params }) {
  const { error } = await requireBoard(request, params.boardId, "VIEWER");
  if (error) return error;
  const versions = await prisma.boardVersion.findMany({
    where: { boardId: params.boardId },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: { id: true, label: true, auto: true, objectCount: true, createdAt: true, createdById: true },
  });
  const ids = [...new Set(versions.map((v) => v.createdById).filter(Boolean))];
  const users = ids.length
    ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
    : [];
  const name = new Map(users.map((u) => [u.id, u.name]));
  return json({ versions: versions.map((v) => ({ ...v, createdByName: name.get(v.createdById) || null })) });
}

/** Saves a named version from the live doc. */
export async function POST(request, { params }) {
  const { error, actor } = await requireBoard(request, params.boardId, "EDITOR");
  if (error) return error;
  const body = await readJson(request);
  const { status, data } = await syncFetch(`/boards/${params.boardId}/versions`, {
    method: "POST",
    body: { label: String(body?.label || "").trim().slice(0, 80) || null, userId: actor.user.id },
  });
  return json(data, status);
}
