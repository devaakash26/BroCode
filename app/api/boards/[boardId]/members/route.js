import { prisma } from "@/app/lib/db";
import { boardPeople } from "@/lib/boards/access";
import { requireBoard, syncFetch, json, fail, readJson, parseRole } from "@/lib/boards/server";

export const dynamic = "force-dynamic";

const refreshRoles = (boardId) => syncFetch(`/boards/${boardId}/refresh-roles`, { method: "POST" });

/** Everyone with access (used for sharing and @mentions). Emails only for owners. */
export async function GET(request, { params }) {
  const { error, access } = await requireBoard(request, params.boardId, "VIEWER");
  if (error) return error;
  const people = await boardPeople(prisma, params.boardId);
  return json({
    members: people.map((p) => ({
      id: p.id,
      name: p.name || p.email?.split("@")[0],
      image: p.image,
      role: p.role,
      source: p.source,
      email: access.role === "OWNER" ? p.email : undefined,
    })),
  });
}

/** Invite an existing user by email. */
export async function POST(request, { params }) {
  const { error, actor, access } = await requireBoard(request, params.boardId, "OWNER");
  if (error) return error;
  const body = await readJson(request);
  const role = parseRole(body?.role) || "EDITOR";
  if (role === "OWNER") return fail(400, "invite as editor, commenter or viewer");
  const email = String(body?.email || "").trim().toLowerCase();
  if (!email) return fail(400, "email required");
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, name: true } });
  if (!user) return fail(404, "no BroCode account uses that email — send them a share link instead");

  await prisma.boardMember.upsert({
    where: { boardId_userId: { boardId: params.boardId, userId: user.id } },
    update: { role },
    create: { boardId: params.boardId, userId: user.id, role },
  });
  await prisma.notification
    .create({
      data: {
        userId: user.id,
        senderId: actor.user.id,
        type: "SYSTEM_ANNOUNCEMENT",
        title: "A whiteboard was shared with you",
        message: `${actor.user.name || "Someone"} invited you to “${access.board.title}” as ${role.toLowerCase()}.`,
        actionUrl: `/boards/${params.boardId}`,
        metadata: { boardId: params.boardId, kind: "board_invite" },
      },
    })
    .catch(() => {});
  await refreshRoles(params.boardId);
  return json({ ok: true, member: { id: user.id, name: user.name, role } }, 201);
}

export async function PATCH(request, { params }) {
  const { error, actor } = await requireBoard(request, params.boardId, "OWNER");
  if (error) return error;
  const body = await readJson(request);
  const role = parseRole(body?.role);
  if (!role || !body?.userId) return fail(400, "userId and role required");
  if (body.userId === actor.user.id) return fail(400, "you can't change your own role");
  await prisma.boardMember.upsert({
    where: { boardId_userId: { boardId: params.boardId, userId: body.userId } },
    update: { role },
    create: { boardId: params.boardId, userId: body.userId, role },
  });
  await refreshRoles(params.boardId);
  return json({ ok: true });
}

export async function DELETE(request, { params }) {
  const { error, actor } = await requireBoard(request, params.boardId, "OWNER");
  if (error) return error;
  const userId = new URL(request.url).searchParams.get("userId");
  if (!userId) return fail(400, "userId required");
  if (userId === actor.user.id) return fail(400, "you can't remove yourself");
  await prisma.boardMember.deleteMany({ where: { boardId: params.boardId, userId } });
  await refreshRoles(params.boardId);
  return json({ ok: true });
}
