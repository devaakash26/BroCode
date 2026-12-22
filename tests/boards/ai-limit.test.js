const test = require("node:test");
const assert = require("node:assert/strict");
const { dailyLimit, dailyLimitError } = require("../../lib/boards/ai-limit");

const HOUR = 3_600_000;
const now = Date.UTC(2026, 0, 2, 12);

// Just enough of Prisma to run the real query against a list of jobs.
const db = (jobs) => ({
  boardAiJob: {
    findMany: async ({ where, skip, take }) =>
      jobs
        .filter((j) => j.userId === where.userId && j.status !== where.status.not && j.createdAt > where.createdAt.gt)
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(skip, skip + take),
  },
});
const job = (hoursAgo, status = "DONE", userId = "me") => ({ userId, status, createdAt: new Date(now - hoursAgo * HOUR) });
const check = (jobs, limit = 3) => dailyLimitError(db(jobs), "me", { limit, now });

test("AI limit: allows requests up to the limit, then says when to come back", async () => {
  assert.equal(await check([job(1), job(2)]), null);
  assert.match(await check([job(1), job(2), job(20)]), /3 AI requests.*about 4 hours/);
});

test("AI limit: old jobs, failed jobs and other people's jobs don't count", async () => {
  assert.equal(await check([job(1), job(2), job(25), job(3, "FAILED"), job(4, "DONE", "someone")]), null);
});

test("AI limit: the setting falls back to 10, and 0 turns it off", async () => {
  assert.equal(dailyLimit(""), 10);
  assert.equal(dailyLimit("abc"), 10);
  assert.equal(dailyLimit("-1"), 10);
  assert.equal(dailyLimit("25"), 25);
  assert.equal(await check([job(1), job(1), job(1)], dailyLimit("0")), null);
});
