import * as Y from "yjs";
import { requireBoard, loadBoardState, json } from "@/lib/boards/server";
import { createDocHelpers } from "@/lib/boards/doc";
import { previewObjects } from "@/lib/boards/preview";

export const dynamic = "force-dynamic";

const { listObjects } = createDocHelpers(Y);

/**
 * What the board looks like, for its card on the boards page. Read from the
 * saved copy, so showing a page of cards doesn't open every board on the sync
 * server.
 */
export async function GET(request, { params }) {
  const { error } = await requireBoard(request, params.boardId, "VIEWER");
  if (error) return error;
  const { state } = await loadBoardState(params.boardId);
  if (!state) return json({ objects: [] });
  const doc = new Y.Doc();
  try {
    Y.applyUpdate(doc, new Uint8Array(Buffer.from(state, "base64")));
    return json({ objects: previewObjects(listObjects(doc)) });
  } finally {
    doc.destroy();
  }
}
