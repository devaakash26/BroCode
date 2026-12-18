import { prisma } from "@/app/lib/db";
import { requireUser, json, fail, readJson } from "@/lib/boards/server";

export const dynamic = "force-dynamic";

export async function POST(request) {
  const { error, actor } = await requireUser(request);
  if (error) return error;
  const body = await readJson(request);
  const name = String(body?.name || "").trim().slice(0, 60);
  if (!name) return fail(400, "name required");
  const ws = await prisma.workspace.create({
    data: { name, ownerId: actor.user.id, members: { create: { userId: actor.user.id, role: "OWNER" } } },
    select: { id: true, name: true },
  });
  return json({ workspace: { ...ws, role: "OWNER", memberCount: 1 } }, 201);
}
