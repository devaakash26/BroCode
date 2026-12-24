// Run: npm run test:boards
const test = require("node:test");
const assert = require("node:assert/strict");

process.env.BOARD_AI_LLM = "off"; // exercise the deterministic fallbacks
process.env.BOARD_TOKEN_SECRET = "test-secret";

const { PLANNERS, heuristicThemes, layoutGraph } = require("../../board-sync/ai");
const { sanitizeFields } = require("../../lib/boards/model");
const { signBoardToken, verifyBoardToken } = require("../../lib/boards/token");

const noop = async () => {};
const sticky = (id, text, x = 0, y = 0) => ({ id, type: "sticky", x, y, w: 200, h: 200, text });

test("cluster groups notes that share topics and moves every note into a theme frame", async () => {
  const notes = [
    sticky("a", "CI pipeline is flaky"),
    sticky("b", "Flaky tests in the CI pipeline", 220),
    sticky("c", "Too many meetings", 440),
    sticky("d", "Meetings run over time", 660),
    sticky("e", "Great pairing"),
  ];
  const plan = await PLANNERS.cluster(notes, { ids: notes.map((n) => n.id) }, noop, console);
  const frames = plan.create.filter((o) => o.type === "frame");
  assert.ok(frames.length >= 2);
  assert.deepEqual(new Set(plan.move.map((m) => m.id)), new Set(["a", "b", "c", "d", "e"]));
  for (const m of plan.move) {
    assert.ok(frames.some((f) => m.x >= f.x && m.y >= f.y && m.x + 200 <= f.x + f.w && m.y + 200 <= f.y + f.h), `note ${m.id} inside a frame`);
  }
});

test("cluster needs at least two notes", async () => {
  await assert.rejects(PLANNERS.cluster([sticky("a", "x")], { ids: ["a"] }, noop, console));
});

test("heuristic themes cover every note exactly once", () => {
  const notes = ["deploy friday", "deploy slow", "docs outdated", "docs missing", "coffee"].map((t, i) => sticky(String(i), t));
  const themes = heuristicThemes(notes);
  const all = themes.flatMap((t) => t.noteIds);
  assert.equal(all.length, 5);
  assert.equal(new Set(all).size, 5);
});

test("text to diagram makes shapes plus connectors that reference them", async () => {
  const plan = await PLANNERS.diagram([], { prompt: "draw the architecture of a URL shortener", x: 0, y: 0 }, noop, console);
  const shapes = plan.create.filter((o) => ["rect", "ellipse", "cylinder", "diamond"].includes(o.type));
  const conns = plan.create.filter((o) => o.type === "connector");
  const ids = new Set(shapes.map((s) => s.id));
  assert.ok(shapes.length >= 6);
  assert.ok(conns.length >= 6);
  for (const c of conns) assert.ok(ids.has(c.from) && ids.has(c.to));
});

test("arrow syntax becomes a flow", async () => {
  const plan = await PLANNERS.diagram([], { prompt: "Sign up -> Verify email -> Onboard" }, noop, console);
  assert.equal(plan.create.filter((o) => o.type === "connector").length, 2);
});

test("layered layout places targets right of sources", () => {
  const { pos } = layoutGraph({ nodes: [{ id: "a" }, { id: "b" }, { id: "c" }], edges: [{ from: "a", to: "b" }, { from: "b", to: "c" }] });
  assert.ok(pos.get("a").x < pos.get("b").x && pos.get("b").x < pos.get("c").x);
});

test("diagram layout: no overlapping shapes, cycles broken, every edge routed orthogonally", () => {
  const nodes = ["client", "gw", "lb", "svc", "cache", "db", "an", "mon", "admin"].map((id) => ({ id, label: id, shape: "rect" }));
  const E = [["client", "gw"], ["gw", "lb"], ["lb", "svc"], ["svc", "cache"], ["cache", "db"], ["svc", "db"], ["svc", "an"], ["an", "mon"], ["gw", "mon"], ["admin", "gw"], ["svc", "client"], ["svc", "client"]];
  const { pos, routes, edges } = layoutGraph({ nodes, edges: E.map(([from, to]) => ({ from, to })) });
  assert.equal(edges.length, E.length - 1, "duplicate edge dropped");
  const boxes = [...pos.values()];
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, "shapes overlap");
    }
  // The client (listed first) stays left; the return edge is drawn on a lane below everything.
  assert.ok(pos.get("client").x < pos.get("gw").x);
  const back = edges.findIndex((e) => e.from === "svc" && e.to === "client");
  const r = routes.get(edges[back]);
  const bottom = Math.max(...boxes.map((b) => b.y + b.h));
  assert.ok(pos.get("svc").y + r.lane > bottom, "return edge runs below the diagram");
  for (const e of edges) {
    const h = routes.get(e);
    assert.ok(h.fromAt > 0 && h.fromAt < 1 && h.toAt > 0 && h.toAt < 1 && h.bendA >= 0);
  }
});

test("a second diagram never lands on top of the first", async () => {
  process.env.BOARD_AI_LLM = "off";
  const first = await PLANNERS.diagram([], { prompt: "URL shortener" }, noop, console);
  const second = await PLANNERS.diagram(first.create, { prompt: "chat system", x: 0, y: 0 }, noop, console);
  const f1 = first.create.find((o) => o.type === "frame");
  const shapes2 = second.create.filter((o) => o.type !== "connector");
  for (const o of shapes2) assert.ok(o.x >= f1.x + f1.w, `${o.text} overlaps the first diagram`);
  assert.ok(second.create.filter((o) => o.type === "connector").every((c) => c.route === "elbow"));
});

test("summary writes a frame with action items to the right of the content", async () => {
  const objs = [sticky("a", "We should fix the flaky CI"), sticky("b", "Need to add onboarding docs", 220), sticky("c", "Nice demo", 440)];
  const plan = await PLANNERS.summary(objs, {}, noop, console);
  const frame = plan.create.find((o) => o.type === "frame");
  assert.ok(frame.x > 640);
  assert.ok(plan.create.filter((o) => o.type === "sticky").length >= 2);
});

test("critique comments only reference existing objects", async () => {
  const objs = [
    { id: "api", type: "rect", x: 0, y: 0, w: 200, h: 90, text: "API service" },
    { id: "db", type: "ellipse", x: 300, y: 0, w: 200, h: 90, text: "Postgres database" },
    { id: "lonely", type: "rect", x: 600, y: 0, w: 200, h: 90, text: "Email worker" },
    { id: "c1", type: "connector", from: "api", to: "db", x: 0, y: 0, w: 1, h: 1, text: "" },
  ];
  const plan = await PLANNERS.critique(objs, {}, noop, console);
  assert.ok(plan.comments.length >= 2);
  for (const c of plan.comments) assert.ok(["api", "db", "lonely"].includes(c.objectId));
});

test("board tokens: valid, tampered, wrong board, expired", () => {
  const t = signBoardToken({ userId: "u1", boardId: "b1" });
  const v = verifyBoardToken(t);
  assert.equal(v.userId, "u1");
  assert.equal(v.boardId, "b1");
  assert.equal(v.role, null);
  assert.ok(Math.abs(v.issuedAt - Date.now()) < 2000);
  assert.equal(verifyBoardToken(t, { boardId: "b2" }), null);
  assert.equal(verifyBoardToken(t.slice(0, -2) + "xx"), null);
  assert.equal(verifyBoardToken(signBoardToken({ userId: "u1", ttlSeconds: -10 })), null);
  assert.equal(verifyBoardToken("garbage"), null);
});

test("board tokens carry the signed profile and role hints", () => {
  const t = signBoardToken({
    userId: "u1",
    boardId: "b1",
    user: { name: "Asha", email: "asha@x.io", image: "https://img.example/a.png" },
    role: "EDITOR",
  });
  const v = verifyBoardToken(t);
  assert.equal(v.name, "Asha");
  assert.equal(v.image, "https://img.example/a.png");
  assert.equal(v.role, "EDITOR");
  // data: URIs are dropped, and a missing name falls back to the email's local part
  const t2 = verifyBoardToken(signBoardToken({ userId: "u2", user: { email: "bo@x.io", image: "data:image/png;base64,AAAA" } }));
  assert.equal(t2.name, "bo");
  assert.equal(t2.image, null);
  // the role can't be edited without breaking the signature
  const [body, sig] = t.slice(4).split(".");
  const forged = JSON.parse(Buffer.from(body, "base64url").toString());
  forged.r = "OWNER";
  assert.equal(verifyBoardToken(`mrt_${Buffer.from(JSON.stringify(forged)).toString("base64url")}.${sig}`), null);
});

test("AI results are placed clear of existing content", async () => {
  const existing = [{ id: "big", type: "rect", x: -400, y: -300, w: 800, h: 600, text: "Existing system" }];
  const d = await PLANNERS.diagram(existing, { prompt: "URL shortener", x: 0, y: 0 }, noop, console);
  const frame = d.create.find((o) => o.type === "frame");
  assert.ok(frame.x >= 400, "diagram moved right of existing content");

  const notes = [sticky("a", "deploy slow"), sticky("b", "deploy flaky", 220)];
  const blocker = { id: "x", type: "rect", x: 300, y: 50, w: 200, h: 100, text: "in the way" };
  const c = await PLANNERS.cluster([...notes, blocker], { ids: ["a", "b"] }, noop, console);
  const f = c.create[0];
  assert.ok(!(f.x < 500 && f.x + f.w > 300 && f.y < 150 && f.y + f.h > 50), "cluster frame doesn't cover the rect");
});

test("complex diagrams: groups are framed, frames hold only their members, nothing overlaps, long edges miss every shape", async () => {
  for (const prompt of ["Design a video platform", "URL shortener", "e-commerce checkout"]) {
    const plan = await PLANNERS.diagram([], { prompt, detail: "complex" }, noop, console);
    const [outer, ...frames] = plan.create.filter((o) => o.type === "frame");
    const shapes = plan.create.filter((o) => ["rect", "ellipse", "cylinder", "diamond"].includes(o.type));
    assert.ok(frames.length >= 3, "tiers are framed");
    const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    const inside = (f, o) => o.x >= f.x && o.y >= f.y && o.x + o.w <= f.x + f.w && o.y + o.h <= f.y + f.h;
    for (const [i, a] of shapes.entries()) {
      for (const b of shapes.slice(i + 1)) assert.ok(!hit(a, b), `${a.text} overlaps ${b.text}`);
      assert.ok(inside(outer, a));
      assert.equal(frames.filter((f) => hit(f, a)).length, 1, `${a.text} sits in exactly one tier`);
      assert.ok(frames.some((f) => inside(f, a)));
    }
    for (const [i, a] of frames.entries()) for (const b of frames.slice(i + 1)) assert.ok(!hit(a, b), `${a.text} overlaps ${b.text}`);
    const byId = new Map(shapes.map((s) => [s.id, s]));
    for (const c of plan.create.filter((o) => o.type === "connector" && Number.isFinite(o.lane))) {
      const A = byId.get(c.from), B = byId.get(c.to);
      const y = A.y + c.lane;
      const [x1, x2] = [A.x + A.w + c.bendA, B.x - c.bendB].sort((p, q) => p - q);
      for (const s of shapes) assert.ok(!(y > s.y && y < s.y + s.h && x1 < s.x + s.w && x2 > s.x && s !== A && s !== B), `lane crosses ${s.text}`);
    }
  }
});

test("pen strokes: points are validated and rounded", () => {
  const ok = sanitizeFields({ type: "pen", x: 1, y: 2, w: 10, h: 10, points: [0, 0.123456, 1.5, -1], stroke: 4, opacity: 0.5 }, { create: true });
  assert.deepEqual(ok.fields.points, [0, 0.1235, 1, 0]);
  for (const points of [undefined, [], [1], [0, "x"], [0, NaN], Array(5000).fill(0)]) assert.ok(sanitizeFields({ type: "pen", points }, { create: true }).error);
});

test("complex diagrams: no arrow, as actually drawn, runs through a shape it isn't attached to", async () => {
  // render.js is an ES module without imports, so it can be loaded from its source.
  const src = require("node:fs").readFileSync(require("node:path").join(__dirname, "../../app/components/boards/render.js"), "utf8");
  const { connectorPath } = await import(`data:text/javascript;base64,${Buffer.from(src).toString("base64")}`);
  for (const prompt of ["Design a video platform", "URL shortener", "e-commerce checkout", "chat system"]) {
    for (const detail of ["simple", "detailed", "complex"]) {
      const { create } = await PLANNERS.diagram([], { prompt, detail }, noop, console);
      const byId = new Map(create.map((o) => [o.id, o]));
      const shapes = create.filter((o) => !["connector", "frame", "text"].includes(o.type));
      for (const c of create.filter((o) => o.type === "connector")) {
        const pts = connectorPath(c, byId);
        for (let i = 1; i < pts.length; i++) {
          const [x0, x1] = [pts[i - 1].x, pts[i].x].sort((a, b) => a - b);
          const [y0, y1] = [pts[i - 1].y, pts[i].y].sort((a, b) => a - b);
          for (const s of shapes) {
            if (s.id === c.from || s.id === c.to) continue;
            assert.ok(!(x0 < s.x + s.w - 1 && x1 > s.x + 1 && y0 < s.y + s.h - 1 && y1 > s.y + 1), `${prompt}/${detail}: ${byId.get(c.from).text} -> ${byId.get(c.to).text} crosses ${s.text}`);
          }
        }
      }
    }
  }
});
