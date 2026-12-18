import { prisma } from "@/app/lib/db";
import { TEMPLATES } from "@/lib/boards/templates";
import { canEdit, higherRole } from "@/lib/boards/model";
import { requireUser, ensurePersonalWorkspace, syncFetch, json, fail, readJson } from "@/lib/boards/server";

export const dynamic = "force-dynamic";

/** Workspaces I belong to, and every board I can open (via workspace or direct share). */
export async function GET(request) {
  const { error, actor } = await requireUser(request);
  if (error) return error;
  const me = actor.user.id;
  await ensurePersonalWorkspace(actor.user);

  const workspaces = await prisma.workspace.findMany({
    where: { OR: [{ ownerId: me }, { members: { some: { userId: me } } }] },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      ownerId: true,
      members: { select: { role: true, userId: true } },
      _count: { select: { members: true } },
    },
  });
  const wsRole = new Map(
    workspaces.map((w) => [w.id, w.ownerId === me ? "OWNER" : w.members.find((m) => m.userId === me)?.role || null]),
  );

  const boards = await prisma.board.findMany({
    where: {
      deletedAt: null,
      OR: [{ workspaceId: { in: workspaces.map((w) => w.id) } }, { members: { some: { userId: me } } }],
    },
    orderBy: { lastActiveAt: "desc" },
    take: 300,
    select: {
      id: true,
      title: true,
      workspaceId: true,
      objectCount: true,
      createdAt: true,
      lastActiveAt: true,
      workspace: { select: { name: true } },
      members: { where: { userId: me }, select: { role: true } },
    },
  });

  return json({
    workspaces: workspaces.map((w) => ({ id: w.id, name: w.name, role: wsRole.get(w.id), memberCount: w._count.members })),
    boards: boards.map((b) => {
      let role = wsRole.get(b.workspaceId) || null;
      if (b.members[0]) role = role ? higherRole(role, b.members[0].role) : b.members[0].role;
      return {
        id: b.id,
        title: b.title,
        workspaceId: b.workspaceId,
        workspaceName: b.workspace.name,
        objectCount: b.objectCount,
        lastActiveAt: b.lastActiveAt,
        role,
        shared: !wsRole.get(b.workspaceId),
      };
    }),
  });
}

export async function POST(request) {
  const { error, actor } = await requireUser(request);
  if (error) return error;
  const body = (await readJson(request)) || {};
  const title = String(body.title || "").trim().slice(0, 80) || "Untitled board";
  const workspaceId = body.workspaceId || (await ensurePersonalWorkspace(actor.user));

  const ws = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { ownerId: true, members: { where: { userId: actor.user.id }, select: { role: true } } },
  });
  const role = ws && (ws.ownerId === actor.user.id ? "OWNER" : ws.members[0]?.role);
  if (!role || !canEdit(role)) return fail(403, "you can't create boards in this workspace");

  const board = await prisma.board.create({
    data: {
      title,
      workspaceId,
      createdById: actor.user.id,
      members: { create: { userId: actor.user.id, role: "OWNER" } },
    },
    select: { id: true, title: true, workspaceId: true },
  });

  const template = TEMPLATES[body.template];
  const objects = template ? template.build() : [];
  if (objects.length) {
    await syncFetch(`/boards/${board.id}/objects`, { method: "POST", body: { objects, userId: actor.user.id } });
  }
  return json({ board }, 201);
}
