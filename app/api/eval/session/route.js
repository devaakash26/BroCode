import crypto from "crypto";
import { prisma } from "@/app/lib/db";
import { signBoardToken } from "@/lib/boards/token";
import { json, fail, publicOrigin } from "@/lib/boards/server";

export const dynamic = "force-dynamic";

const ROLES = [
  ["owner", "OWNER", "Olivia Owner"],
  ["editor", "EDITOR", "Eli Editor"],
  ["commenter", "COMMENTER", "Cam Commenter"],
  ["viewer", "VIEWER", "Vik Viewer"],
];

/**
 * Test hook: creates a board with four users (one per role) and returns their
 * bearer tokens. Only enabled when MIRRO_EVAL_ENABLED=true.
 */
export async function POST(request) {
  if (process.env.MIRRO_EVAL_ENABLED !== "true") return fail(404, "not found");

  const run = crypto.randomBytes(5).toString("hex");
  const users = await Promise.all(
    ROLES.map(([key, , name]) =>
      prisma.user.create({
        data: { email: `eval-${run}-${key}@eval.mirro.local`, name, emailVerified: new Date() },
        select: { id: true },
      }),
    ),
  );
  const owner = users[0];
  const ws = await prisma.workspace.create({
    data: {
      name: `Eval ${run}`,
      ownerId: owner.id,
      members: { create: { userId: owner.id, role: "OWNER" } },
    },
    select: { id: true },
  });
  const board = await prisma.board.create({
    data: {
      title: `Eval board ${run}`,
      workspaceId: ws.id,
      createdById: owner.id,
      members: { create: users.map((u, i) => ({ userId: u.id, role: ROLES[i][1] })) },
    },
    select: { id: true },
  });

  const origin = publicOrigin(request);
  const out = { board_id: board.id };
  ROLES.forEach(([key], i) => {
    const token = signBoardToken({ userId: users[i].id, boardId: board.id, ttlSeconds: 7 * 24 * 3600 });
    out[`${key}_token`] = token;
    out[`${key}_url`] = `${origin}/boards/${board.id}?token=${encodeURIComponent(token)}`;
  });
  return json(out, 201);
}
