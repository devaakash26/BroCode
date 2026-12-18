import { cache } from 'react';
import { prisma } from '@/app/lib/db';
import { parseProblemParam } from '@/lib/seo';

/** Public fields used for metadata, JSON-LD and the share image (deduped per request). */
export const getProblemSeo = cache(async (param) => {
  const id = parseProblemParam(param);
  if (!id) return null;
  return prisma.problem.findFirst({
    where: { id, isPublic: true },
    select: {
      id: true,
      title: true,
      description: true,
      difficulty: true,
      tags: true,
      companies: true,
      isCustom: true,
      createdAt: true,
      updatedAt: true,
    },
  });
});
