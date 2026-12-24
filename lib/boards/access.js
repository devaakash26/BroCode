const { higherRole } = require("./model");

/**
 * The caller's effective role on a board (highest of board member, workspace
 * member, workspace owner) plus the board's basic info, or null.
 *
 * One SQL statement: the realtime server can be far from the database, and the
 * nested Prisma version costs six round trips (a transaction plus one query
 * per relation).
 */
async function resolveBoardAccess(prisma, boardId, userId) {
  if (!boardId || !userId) return null;
  if (typeof prisma.$queryRaw !== "function") return resolveBoardAccessNested(prisma, boardId, userId);
  const rows = await prisma.$queryRaw`
    SELECT b."id", b."title", b."workspaceId", b."createdById",
           w."name" AS "workspaceName", w."ownerId",
           (SELECT bm."role"::text FROM "BoardMember" bm
             WHERE bm."boardId" = b."id" AND bm."userId" = ${userId} LIMIT 1) AS "boardRole",
           (SELECT wm."role"::text FROM "WorkspaceMember" wm
             WHERE wm."workspaceId" = b."workspaceId" AND wm."userId" = ${userId} LIMIT 1) AS "workspaceRole"
      FROM "Board" b
      JOIN "Workspace" w ON w."id" = b."workspaceId"
     WHERE b."id" = ${boardId} AND b."deletedAt" IS NULL`;
  const row = rows[0];
  if (!row) return null;
  let role = row.ownerId === userId ? "OWNER" : null;
  for (const r of [row.boardRole, row.workspaceRole]) if (r) role = role ? higherRole(role, r) : r;
  if (!role) return null;
  return {
    role,
    board: {
      id: row.id,
      title: row.title,
      workspaceId: row.workspaceId,
      workspaceName: row.workspaceName,
      createdById: row.createdById,
    },
  };
}

async function resolveBoardAccessNested(prisma, boardId, userId) {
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

/**
 * A board's saved content in one statement: the compacted snapshot followed by
 * the update log, oldest first. One statement reads one consistent snapshot of
 * the database, so a compaction committing mid-load can't drop or double
 * anything. Returns null if the board doesn't exist or was deleted.
 */
async function loadBoardParts(prisma, boardId) {
  const rows = await prisma.$queryRaw`
    SELECT 0 AS "k", NULL::bigint AS "id", b."snapshot" AS "data", (b."deletedAt" IS NOT NULL) AS "deleted",
           b."title", b."workspaceId", b."createdById", w."name" AS "workspaceName"
      FROM "Board" b JOIN "Workspace" w ON w."id" = b."workspaceId"
     WHERE b."id" = ${boardId}
    UNION ALL
    SELECT 1, u."id", u."data", false, NULL, NULL, NULL, NULL
      FROM "BoardUpdate" u WHERE u."boardId" = ${boardId}
    ORDER BY 1, 2`;
  const head = rows[0];
  if (!head || Number(head.k) !== 0 || head.deleted) return null;
  return {
    snapshot: head.data ? new Uint8Array(head.data) : null,
    updates: rows.slice(1).map((r) => new Uint8Array(r.data)),
    meta: {
      id: boardId,
      title: head.title,
      workspaceId: head.workspaceId,
      workspaceName: head.workspaceName,
      createdById: head.createdById,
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

module.exports = { resolveBoardAccess, loadBoardParts, boardPeople };
