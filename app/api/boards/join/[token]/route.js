import { prisma } from "@/app/lib/db";
import { resolveBoardAccess } from "@/lib/boards/access";
import { higherRole } from "@/lib/boards/model";
import { requireUser, syncFetch, json, fail } from "@/lib/boards/server";

export const dynamic = "force-dynamic";

async function findLink(token) {
  if (!/^[A-Za-z0-9_-]{10,64}$/.test(token || "")) return null;
  return prisma.boardShareLink.findFirst({
    where: { token, revokedAt: null, board: { deletedAt: null } },
    select: { id: true, role: true, boardId: true, board: { select: { title: true } } },
  });
}

export async function GET(request, { params }) {
  const link = await findLink(params.token);
  if (!link) return fail(404, "This share link is invalid or was revoked.");
  return json({ boardId: link.boardId, title: link.board.title, role: link.role });
}

/** Accepting a link adds you to the board; it never lowers a role you already have. */
export async function POST(request, { params }) {
  const { error, actor } = await requireUser(request);
  if (error) return error;
  const link = await findLink(params.token);
  if (!link) return fail(404, "This share link is invalid or was revoked.");

  const current = await resolveBoardAccess(prisma, link.boardId, actor.user.id);
  const role = current ? higherRole(current.role, link.role) : link.role;
  if (!current || role !== current.role) {
    await prisma.boardMember.upsert({
      where: { boardId_userId: { boardId: link.boardId, userId: actor.user.id } },
      update: { role },
      create: { boardId: link.boardId, userId: actor.user.id, role },
    });
    await prisma.boardShareLink.update({ where: { id: link.id }, data: { uses: { increment: 1 } } });
    await syncFetch(`/boards/${link.boardId}/refresh-roles`, { method: "POST" });
  }
  return json({ boardId: link.boardId, role });
}
