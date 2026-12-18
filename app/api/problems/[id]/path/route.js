import { NextResponse } from "next/server";
import { prisma } from "@/app/lib/db";
import { problemPath } from "@/lib/seo";

// GET /api/problems/:id/path → { path: "/problems/two-sum-<id>" }
// Used by middleware to 308 old id-only problem URLs to their canonical slug.
export async function GET(_request, { params }) {
  const problem = await prisma.problem.findFirst({
    where: { id: params.id, isPublic: true },
    select: { id: true, title: true },
  });
  if (!problem) return NextResponse.json({ message: "Not found" }, { status: 404 });
  return NextResponse.json({ path: problemPath(problem) });
}
