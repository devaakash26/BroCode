import { prisma } from "@/app/lib/db";
import { resolveBoardAccess } from "@/lib/boards/access";
import { requireUser, syncFetch, json } from "@/lib/boards/server";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const { error, actor } = await requireUser(request);
  if (error) return error;
  const ids = [...new Set((new URL(request.url).searchParams.get("ids") || "").split(",").filter(Boolean))].slice(0, 60);
  if (!ids.length) return json({ boards: {} });
  const allowed = (
    await Promise.all(ids.map(async (id) => ((await resolveBoardAccess(prisma, id, actor.user.id))?.role ? id : null)))
  ).filter(Boolean);
  if (!allowed.length) return json({ boards: {} });
  const { status, data } = await syncFetch(`/presence?ids=${allowed.map(encodeURIComponent).join(",")}`);
  if (status !== 200) return json({ boards: {}, unavailable: true });
  return json({ boards: data.boards || {} });
}
