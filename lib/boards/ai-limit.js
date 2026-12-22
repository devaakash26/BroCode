const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_PER_DAY = 10;

/** AI requests one person gets in 24 hours. BOARD_AI_DAILY_LIMIT=0 turns the limit off. */
function dailyLimit(raw = process.env.BOARD_AI_DAILY_LIMIT) {
  if (raw === undefined || String(raw).trim() === "") return DEFAULT_PER_DAY;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : DEFAULT_PER_DAY;
}

/**
 * The free AI plans are shared by everyone on the site, so each person gets a
 * share. Counts the last 24 hours across all boards; failed jobs are free.
 * Returns null when the request may go ahead, or the message to show.
 */
async function dailyLimitError(prisma, userId, { limit = dailyLimit(), now = Date.now() } = {}) {
  if (!limit) return null;
  // The one that has to fall out of the 24 hours before another fits.
  const [blocking] = await prisma.boardAiJob.findMany({
    where: { userId, status: { not: "FAILED" }, createdAt: { gt: new Date(now - DAY_MS) } },
    orderBy: { createdAt: "desc" },
    skip: limit - 1,
    take: 1,
    select: { createdAt: true },
  });
  if (!blocking) return null;
  const hours = Math.max(1, Math.ceil((blocking.createdAt.getTime() + DAY_MS - now) / 3_600_000));
  return `You've used your ${limit} AI requests for today. Try again in about ${hours} ${hours === 1 ? "hour" : "hours"}.`;
}

module.exports = { dailyLimit, dailyLimitError, DEFAULT_PER_DAY };
