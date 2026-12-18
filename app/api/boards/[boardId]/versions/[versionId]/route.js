import { prisma } from "@/app/lib/db";
import { requireBoard, json, fail } from "@/lib/boards/server";

export const dynamic = "force-dynamic";

/**
 * A version's Yjs state (base64). Restoring happens in the browser: the client
 * diffs the live doc against this state and applies the difference as its own
 * edit, so the restore syncs to everyone and can be undone with Ctrl+Z.
 */
export async function GET(request, { params }) {
  const { error } = await requireBoard(request, params.boardId, "VIEWER");
  if (error) return error;
  const v = await prisma.boardVersion.findFirst({
    where: { id: params.versionId, boardId: params.boardId },
    select: { id: true, label: true, createdAt: true, objectCount: true, state: true },
  });
  if (!v) return fail(404, "version not found");
  return json({ ...v, state: Buffer.from(v.state).toString("base64") });
}
