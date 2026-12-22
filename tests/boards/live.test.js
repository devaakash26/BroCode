const test = require("node:test");
const assert = require("node:assert/strict");
const { createLive } = require("../../board-sync/live");

const BOARD = "board1";
const NAMES = { owner: "Olivia", editor: "Eli", outsider: "Real Name", here: "Hana" };
const user = (id) => ({ id, name: NAMES[id], email: `${id}@x.dev`, image: null });

/** owner owns the board, editor and here are members, outsider has no access. */
function setup({ peers = [] } = {}) {
  const roles = new Map([["owner", "OWNER"], ["editor", "EDITOR"], ["here", "VIEWER"]]);
  const popups = [];
  const notes = [];
  const prisma = {
    board: {
      findUnique: async ({ select }) => {
        const only = select.members.where?.userId;
        const members = [...roles].filter(([id]) => !only || id === only).map(([id, role]) => ({ role, user: user(id) }));
        return { id: BOARD, title: "Plan", workspaceId: "w", deletedAt: null, members, workspace: { id: "w", name: "W", ownerId: "owner", members: [] } };
      },
    },
    user: {
      findMany: async ({ where }) => where.id.in.filter((id) => NAMES[id]).map(user),
      findUnique: async ({ where }) => user(where.id),
    },
    boardMember: { upsert: async ({ create }) => roles.set(create.userId, create.role) },
    notification: { create: async ({ data }) => notes.push(data) },
  };
  const live = createLive({
    io: { to: (room) => ({ emit: (event, data) => popups.push({ room, event, data }) }) },
    nsp: {},
    prisma,
    // What browsers claim about themselves: the name here must not be trusted.
    getOnlineUsers: async () => ["owner", "editor", "outsider", "here", "ghost"].map((id) => ({ id, name: "Fake Boss" })),
    peersOf: async () => peers,
    broadcastPeers: async () => {},
    room: (id) => `board:${id}`,
    log: { warn() {}, error() {} },
  });
  return { live, roles, popups, notes };
}

test("the owner's live invite adds the person with the chosen role and pops up for them", async () => {
  const { live, roles, popups, notes } = setup({ peers: [{ userId: "here", voice: true }] });
  const res = await live.invite(BOARD, user("owner"), { userIds: ["outsider"], role: "COMMENTER" });
  assert.deepEqual([res.sent, res.added], [["outsider"], ["outsider"]]);
  assert.equal(roles.get("outsider"), "COMMENTER");
  assert.equal(notes.length, 1);
  assert.equal(popups[0].room, "user:outsider");
  assert.equal(popups[0].event, "board:invited");
  assert.equal(popups[0].data.inCall, 1);
});

test("nobody can be made an owner through a live invite", async () => {
  const { live, roles } = setup();
  await live.invite(BOARD, user("owner"), { userIds: ["outsider"], role: "OWNER" });
  assert.equal(roles.get("outsider"), "EDITOR");
});

test("a member can ring people with access but can't let anyone new in", async () => {
  const { live, roles, popups } = setup();
  const res = await live.invite(BOARD, user("editor"), { userIds: ["outsider", "here"], role: "EDITOR" });
  assert.deepEqual([res.sent, res.denied, res.added], [["here"], ["outsider"], []]);
  assert.equal(roles.has("outsider"), false);
  assert.equal(roles.get("here"), "VIEWER"); // ringing never changes a role
  assert.equal(popups.length, 1);
});

test("someone without access can't invite or see who is online", async () => {
  const { live, popups } = setup();
  assert.equal((await live.invite(BOARD, user("outsider"), { userIds: ["here"] })).error, "forbidden");
  assert.equal((await live.online(BOARD, user("outsider"))).error, "forbidden");
  assert.equal(popups.length, 0);
});

test("the same person can't be rung over and over", async () => {
  const { live, popups } = setup();
  await live.invite(BOARD, user("owner"), { userIds: ["editor"] });
  const again = await live.invite(BOARD, user("owner"), { userIds: ["editor"] });
  assert.deepEqual(again.throttled, ["editor"]);
  assert.equal(popups.length, 1);
});

test("the online list uses real names, skips people already here, and shows members only their own", async () => {
  const { live } = setup({ peers: [{ userId: "here" }] });
  const forOwner = await live.online(BOARD, user("owner"));
  assert.deepEqual(forOwner.users.map((u) => [u.name, u.role]), [["Eli", "EDITOR"], ["Real Name", null]]);
  const forEditor = await live.online(BOARD, user("editor"));
  assert.deepEqual(forEditor.users.map((u) => u.id), ["owner"]);
});
