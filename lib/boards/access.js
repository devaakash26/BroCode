const { higherRole } = require("./model");

async function resolveBoardAccess(prisma, boardId, userId) {
  if (!boardId || !userId) return null;
  const board = await prisma.board.findUnique({
    where: { id: boardId },
    select: {
      id: true,
      title: true,
      workspaceId: true,
      deletedAt: true,
      createdById: true,
      workspace: {
        select: {
          id: true,
          name: true,
          ownerId: true,
          members: { where: { userId }, select: { role: true } },
        },
      },
      members: { where: { userId }, select: { role: true } },
    },
  });
  if (!board || board.deletedAt) return null;
  let role = null;
  if (board.workspace.ownerId === userId) role = "OWNER";
  for (const m of [...board.members, ...board.workspace.members]) role = role ? higherRole(role, m.role) : m.role;
  if (!role) return null;
  return {
    role,
    board: {
      id: board.id,
      title: board.title,
      workspaceId: board.workspaceId,
      workspaceName: board.workspace.name,
      createdById: board.createdById,
    },
  };
}

/** Everyone who can open the board, with their effective role (for mentions/sharing UI). */
async function boardPeople(prisma, boardId) {
  const board = await prisma.board.findUnique({
    where: { id: boardId },
    select: {
      workspace: {
        select: {
          ownerId: true,
          members: { select: { role: true, user: { select: { id: true, name: true, email: true, image: true } } } },
        },
      },
      members: { select: { role: true, user: { select: { id: true, name: true, email: true, image: true } } } },
    },
  });
  if (!board) return [];
  const people = new Map();
  const add = (user, role, source) => {
    const cur = people.get(user.id);
    if (!cur) people.set(user.id, { ...user, role, source });
    else cur.role = higherRole(cur.role, role);
  };
  for (const m of board.workspace.members) add(m.user, m.role, "workspace");
  for (const m of board.members) add(m.user, m.role, "board");
  const owner = people.get(board.workspace.ownerId);
  if (owner) owner.role = "OWNER";
  else {
    const u = await prisma.user.findUnique({
      where: { id: board.workspace.ownerId },
      select: { id: true, name: true, email: true, image: true },
    });
    if (u) people.set(u.id, { ...u, role: "OWNER", source: "workspace" });
  }
  return [...people.values()];
}

module.exports = { resolveBoardAccess, boardPeople };
