// Run: npm run test:paths
const test = require("node:test");
const assert = require("node:assert/strict");
const { isPublicPath } = require("../lib/public-paths");

const PUBLIC = [
  "/", "/auth/signin", "/auth/accept-invitation", "/api/auth/session", "/problems", "/problems/two-sum-abc",
  "/leaderboard", "/help", "/playground", "/playground/room1", "/groups", "/boards/b1", "/boards/join/t1",
  "/api/boards/b1/objects", "/api/problems/list", "/api/problems/p1/path", "/api/maintenance",
  "/unauthorized", "/socket-health",
];

const PRIVATE = [
  "/dashboard", "/profile", "/submissions", "/notifications", "/challenges", "/admin", "/groups/g1", "/groups/join",
  "/api/users", "/api/users/u1", "/api/problems", "/api/problems/p1", "/api/problems/p1/bookmark",
  "/api/problems/list/x", "/api/groups/join", "/api/admin/users", "/api/debug/env", "/api/leetcode-stats", "/api/run-code",
];

// Look like a public section, but are not below it.
const LOOKALIKES = ["/authxyz", "/api/authors", "/problemsfoo", "/boardsx", "/api/boardsx", "/leaderboardx", "/helpdesk", "/groupsx", "//auth"];

test("signed-out visitors reach the public paths", () => {
  for (const path of PUBLIC) assert.equal(isPublicPath(path), true, path);
});

test("everything else needs a session", () => {
  for (const path of [...PRIVATE, ...LOOKALIKES]) assert.equal(isPublicPath(path), false, path);
});
