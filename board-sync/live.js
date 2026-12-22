const { resolveBoardAccess, boardPeople } = require("../lib/boards/access");
const { MAX_CALL } = require("../lib/boards/model");

const INVITE_COOLDOWN_MS = 10_000; // per board + invitee
const MAX_INVITEES = 20;
const MAX_ONLINE = 100;
const MAX_SIGNAL = 16 * 1024;
const GRANTABLE = ["EDITOR", "COMMENTER", "VIEWER"];

/**
 * Live invites and calls on a board.
 *
 * Everything here runs on the `/boards` namespace, where the user comes from a
 * signed token. The main socket only trusts what the browser says about itself,
 * so it is used to find who is online and to deliver the pop-up, never to
 * decide who gets access: names and access are read from the database.
 */
function createLive({ io, nsp, prisma, getOnlineUsers, peersOf, broadcastPeers, room, log = console }) {
  const lastInvite = new Map(); // `${boardId}:${userId}` → ts (per instance is enough)

  /** People who are online, not on this board, and whom `user` may invite. */
  async function online(boardId, user) {
    const [access, users, peers, people] = await Promise.all([
      resolveBoardAccess(prisma, boardId, user.id),
      getOnlineUsers(),
      peersOf(boardId),
      boardPeople(prisma, boardId),
    ]);
    if (!access) return { error: "forbidden" };
    const here = new Set(peers.map((p) => p.userId));
    const roles = new Map(people.map((p) => [p.id, p.role]));
    const owner = access.role === "OWNER";
    const ids = [...new Set(users.map((u) => u.id))].filter(
      (id) => typeof id === "string" && id !== user.id && !here.has(id) && (owner || roles.has(id)),
    );
    const rows = ids.length
      ? await prisma.user.findMany({ where: { id: { in: ids.slice(0, 500) } }, select: { id: true, name: true, image: true } })
      : [];
    const list = rows
      .map((u) => ({ id: u.id, name: u.name || "Someone", image: u.image, role: roles.get(u.id) || null }))
      .sort((a, b) => !!b.role - !!a.role || a.name.localeCompare(b.name));
    return { ok: true, users: list.slice(0, MAX_ONLINE), canAdd: owner };
  }

  async function invite(boardId, user, payload) {
    const ids = [...new Set(Array.isArray(payload?.userIds) ? payload.userIds : [])]
      .filter((id) => typeof id === "string" && id !== user.id)
      .slice(0, MAX_INVITEES);
    if (!ids.length) return { error: "nobody" };
    const access = await resolveBoardAccess(prisma, boardId, user.id);
    if (!access) return { error: "forbidden" };
    const role = GRANTABLE.includes(payload?.role) ? payload.role : "EDITOR";
    const [people, users, peers] = await Promise.all([
      boardPeople(prisma, boardId),
      prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true } }),
      peersOf(boardId),
    ]);
    const hasAccess = new Set(people.map((p) => p.id));
    const inCall = new Set(peers.filter((p) => p.voice).map((p) => p.userId)).size;

    const now = Date.now();
    if (lastInvite.size > 5000) for (const [k, t] of lastInvite) if (now - t > INVITE_COOLDOWN_MS) lastInvite.delete(k);
    const out = { ok: true, sent: [], added: [], throttled: [], denied: [] };
    for (const { id } of users) {
      const key = `${boardId}:${id}`;
      if (!hasAccess.has(id) && access.role !== "OWNER") {
        out.denied.push(id);
        continue;
      }
      if (now - (lastInvite.get(key) || 0) < INVITE_COOLDOWN_MS) {
        out.throttled.push(id);
        continue;
      }
      lastInvite.set(key, now);
      if (!hasAccess.has(id)) {
        // `update: {}`: if they were added a moment ago, keep the role they got.
        await prisma.boardMember.upsert({
          where: { boardId_userId: { boardId, userId: id } },
          update: {},
          create: { boardId, userId: id, role },
        });
        out.added.push(id);
        // Stays in their notifications in case they miss the pop-up.
        await prisma.notification
          .create({
            data: {
              userId: id,
              senderId: user.id,
              type: "SYSTEM_ANNOUNCEMENT",
              title: "A whiteboard was shared with you",
              message: `${user.name} invited you to “${access.board.title}” as ${role.toLowerCase()}.`,
              actionUrl: `/boards/${boardId}`,
              metadata: { boardId, kind: "board_invite" },
            },
          })
          .catch((err) => log.warn("[board-sync] invite notification failed:", err.message));
      }
      io.to(`user:${id}`).emit("board:invited", {
        boardId,
        title: access.board.title,
        inCall,
        from: { id: user.id, name: user.name, image: user.image || null },
      });
      out.sent.push(id);
    }
    return out;
  }

  function attach(socket) {
    const user = socket.data.user;
    // Runs only for a socket that has joined a board; the board is always the
    // joined one, never one named by the client.
    const onBoard = (fn) => async (payload, ack) => {
      const reply = typeof ack === "function" ? ack : () => {};
      const boardId = socket.data.boardId;
      if (!boardId || !socket.rooms.has(room(boardId))) return reply({ error: "not_joined" });
      try {
        await fn(boardId, payload, reply);
      } catch (err) {
        log.error("[board-sync] live error:", err);
        reply({ error: "server_error" });
      }
    };

    socket.on("board:online", onBoard(async (boardId, _p, reply) => reply(await online(boardId, user))));
    socket.on("board:invite", onBoard(async (boardId, p, reply) => reply(await invite(boardId, user, p))));

    // Calls are a WebRTC mesh between browsers; this only relays signalling.
    socket.on(
      "board:voice",
      onBoard(async (boardId, p, reply) => {
        if (p?.on && !socket.data.voice) {
          const talking = (await peersOf(boardId)).filter((x) => x.voice).length;
          if (talking >= MAX_CALL) return reply({ error: "call_full" });
        }
        socket.data.voice = !!p?.on;
        socket.data.muted = !!p?.on && !!p?.muted;
        socket.data.camera = !!p?.on && !!p?.camera;
        reply({ ok: true });
        await broadcastPeers(boardId);
      }),
    );
    socket.on(
      "board:signal",
      onBoard((boardId, p) => {
        if (typeof p?.to !== "string" || p.to.startsWith("board:") || // a person, never a whole board
          !p.data || JSON.stringify(p.data).length > MAX_SIGNAL) return;
        // roomId lets the receiver drop signals from outside its own board.
        nsp.to(p.to).emit("board:signal", { from: socket.id, roomId: boardId, data: p.data });
      }),
    );
  }

  return { attach, online, invite };
}

module.exports = { createLive };
