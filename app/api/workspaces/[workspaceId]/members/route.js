import { prisma } from "@/app/lib/db";
import { requireUser, syncFetch, json, fail, readJson, parseRole } from "@/lib/boards/server";

export const dynamic = "force-dynamic";

async function myRole(workspaceId, userId) {
  const ws = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { name: true, ownerId: true, members: { where: { userId }, select: { role: true } } },
  });
  if (!ws) return null;
  return { name: ws.name, role: ws.ownerId === userId ? "OWNER" : ws.members[0]?.role || null };
}

export async function GET(request, { params }) {
  const { error, actor } = await requireUser(request);
  if (error) return error;
  const me = await myRole(params.workspaceId, actor.user.id);
  if (!me?.role) return fail(404, "workspace not found");
  const members = await prisma.workspaceMember.findMany({
    where: { workspaceId: params.workspaceId },
    select: { role: true, user: { select: { id: true, name: true, email: true, image: true } } },
  });
  return json({
    members: members.map((m) => ({ ...m.user, email: me.role === "OWNER" ? m.user.email : undefined, role: m.role })),
  });
}

/** Workspace members get their role on every board in the workspace. */
export async function POST(request, { params }) {
  const { error, actor } = await requireUser(request);
  if (error) return error;
  const me = await myRole(params.workspaceId, actor.user.id);
  if (me?.role !== "OWNER") return fail(403, "only the workspace owner can add members");
  const body = await readJson(request);
  const role = parseRole(body?.role) || "EDITOR";
  if (role === "OWNER") return fail(400, "add members as editor, commenter or viewer");
  const email = String(body?.email || "").trim().toLowerCase();
  const user = email && (await prisma.user.findUnique({ where: { email }, select: { id: true, name: true } }));
  if (!user) return fail(404, "no BroCode account uses that email");
  await prisma.workspaceMember.upsert({
    where: { workspaceId_userId: { workspaceId: params.workspaceId, userId: user.id } },
    update: { role },
    create: { workspaceId: params.workspaceId, userId: user.id, role },
  });
  await prisma.notification
    .create({
      data: {
        userId: user.id,
        senderId: actor.user.id,
        type: "SYSTEM_ANNOUNCEMENT",
        title: "You were added to a workspace",
        message: `${actor.user.name || "Someone"} added you to “${me.name}” as ${role.toLowerCase()}.`,
        actionUrl: "/boards",
        metadata: { workspaceId: params.workspaceId, kind: "workspace_invite" },
      },
    })
    .catch(() => {});
  const boards = await prisma.board.findMany({ where: { workspaceId: params.workspaceId, deletedAt: null }, select: { id: true } });
  await Promise.all(boards.map((b) => syncFetch(`/boards/${b.id}/refresh-roles`, { method: "POST" })));
  return json({ ok: true, member: { id: user.id, name: user.name, role } }, 201);
}
