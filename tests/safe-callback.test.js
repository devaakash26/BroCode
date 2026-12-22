const test = require("node:test");
const assert = require("node:assert");

const load = () => import("../lib/safe-callback.js");
const SITE = "https://brocode.test";

test("keeps paths on this site", async () => {
  const { safeCallback } = await load();
  for (const path of ["/", "/groups/join?code=a%2Fb", "/boards/1?token=x#top"]) {
    assert.strictEqual(safeCallback(path), path);
  }
});

test("never leaves this site", async () => {
  const { safeCallback } = await load();
  const bad = [
    "//evil.com", "/\\evil.com", "/\t/evil.com", "/\n/evil.com", "/\r\\evil.com",
    "\t//evil.com", "https://evil.com", "javascript:alert(1)", "", null, undefined,
  ];
  for (const u of bad) {
    assert.strictEqual(new URL(safeCallback(u), SITE).origin, SITE, JSON.stringify(u));
    assert.strictEqual(safeCallback(u), "/dashboard", JSON.stringify(u));
  }
});
