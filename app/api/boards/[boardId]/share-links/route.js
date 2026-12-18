import crypto from "crypto";
import { prisma } from "@/app/lib/db";
import { requireBoard, json, fail, readJson, parseRole, publicOrigin } from "@/lib/boards/server";

export const dynamic = "force-dynamic";

const shape = (l, origin) => ({
  id: l.id,
  role: l.role,
  uses: l.uses,
  createdAt: l.createdAt,
  url: `${origin}/boards/join/${l.token}`,
});

export async function GET(request, { params }) {
  const { error } = await requireBoard(request, params.boardId, "OWNER");
  if (error) return error;
  const links = await prisma.boardShareLink.findMany({
    where: { boardId: params.boardId, revokedAt: null },
    orderBy: { createdAt: "desc" },
  });
  const origin = publicOrigin(request);
  return json({ links: links.map((l) => shape(l, origin)) });
}

export async function POST(request, { params }) {
  const { error, actor } = await requireBoard(request, params.boardId, "OWNER");
  if (error) return error;
  const body = await readJson(request);
  const role = parseRole(body?.role) || "VIEWER";
  if (role === "OWNER") return fail(400, "share links can grant editor, commenter or viewer");
  const link = await prisma.boardShareLink.create({
    data: { boardId: params.boardId, role, createdById: actor.user.id, token: crypto.randomBytes(18).toString("base64url") },
  });
  return json({ link: shape(link, publicOrigin(request)) }, 201);
}

export async function DELETE(request, { params }) {
  const { error } = await requireBoard(request, params.boardId, "OWNER");
  if (error) return error;
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return fail(400, "id required");
  await prisma.boardShareLink.updateMany({ where: { id, boardId: params.boardId }, data: { revokedAt: new Date() } });
  return json({ ok: true });
}
