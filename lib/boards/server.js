import * as Y from "yjs";
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/app/lib/db";
import { verifyBoardToken, internalSecret } from "./token";
import { resolveBoardAccess } from "./access";
import { roleAtLeast } from "./model";

export const json = (data, status = 200) => NextResponse.json(data, { status });
export const fail = (status, error) => NextResponse.json({ error }, { status });

/**
 * Who is calling: `Authorization: Bearer mrt_…` (eval/API tokens, and browsers
 * opened with ?token=) or the normal NextAuth session cookie.
 */
export async function getActor(request) {
  const auth = request.headers.get("authorization") || "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    const tok = verifyBoardToken(auth.slice(7).trim());
    if (!tok) return null;
    const user = await prisma.user.findUnique({
      where: { id: tok.userId },
      select: { id: true, name: true, email: true, image: true },
    });
    return user ? { user, tokenBoard: tok.boardId, via: "token" } : null;
  }
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return null;
  return {
    user: { id: session.user.id, name: session.user.name, email: session.user.email, image: session.user.image },
    tokenBoard: null,
    via: "session",
  };
}

/**
 * Loads the caller and checks their role on the board (server-side, from the
 * database). Returns { actor, access } or { error: NextResponse }.
 */
export async function requireBoard(request, boardId, minRole = "VIEWER") {
  const actor = await getActor(request);
  if (!actor) return { error: fail(401, "unauthorized") };
  if (actor.tokenBoard && actor.tokenBoard !== boardId) return { error: fail(403, "token is not valid for this board") };
  const access = await resolveBoardAccess(prisma, boardId, actor.user.id);
  if (!access) return { error: fail(404, "board not found") };
  if (!roleAtLeast(access.role, minRole)) {
    return { error: fail(403, `requires ${minRole.toLowerCase()} access (you are ${access.role.toLowerCase()})`) };
  }
  return { actor, access };
}

const MAX_STATE_BYTES = 2.5 * 1024 * 1024; // serverless responses are capped around 4.5 MB

/**
 * The saved board as one base64 Yjs update, or null when it is empty, too big
 * or can't be read. It's only a head start: the sync server stays the source
 * of truth and both states merge when the browser joins.
 */
export async function loadBoardState(boardId) {
  try {
    const [board, rows] = await Promise.all([
      prisma.board.findUnique({ where: { id: boardId }, select: { snapshot: true } }),
      prisma.boardUpdate.findMany({ where: { boardId }, orderBy: { id: "asc" }, select: { data: true } }),
    ]);
    const parts = [board?.snapshot, ...rows.map((r) => r.data)].filter(Boolean).map((b) => new Uint8Array(b));
    if (!parts.length) return null;
    const state = parts.length === 1 ? parts[0] : Y.mergeUpdates(parts);
    return state.byteLength > MAX_STATE_BYTES ? null : Buffer.from(state).toString("base64");
  } catch (err) {
    console.error("[boards] loading saved state failed:", err.message);
    return null;
  }
}

export async function requireUser(request) {
  const actor = await getActor(request);
  if (!actor) return { error: fail(401, "unauthorized") };
  return { actor };
}

function syncBase() {
  return (
    process.env.BOARD_SYNC_URL ||
    process.env.NEXT_PUBLIC_SOCKET_URL ||
    `http://127.0.0.1:${process.env.PORT || 3000}`
  ).replace(/\/$/, "");
}

/** Calls the realtime sync service (board-sync/), which owns the live CRDT docs. */
export async function syncFetch(path, { method = "GET", body } = {}) {
  try {
    const res = await fetch(`${syncBase()}/internal${path}`, {
      method,
      headers: { "Content-Type": "application/json", "x-board-internal": internalSecret() },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
    let data = null;
    try {
      data = await res.json();
    } catch {}
    return { status: res.status, data: data || {} };
  } catch (err) {
    console.error("[boards] sync service unreachable:", err.message);
    return { status: 503, data: { error: "realtime sync service is unreachable" } };
  }
}

/** Fire-and-forget nudge to everyone on the board (comments, versions, AI…). */
export function boardEvent(boardId, payload) {
  return syncFetch(`/boards/${boardId}/event`, { method: "POST", body: payload }).catch(() => {});
}

export async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export async function ensurePersonalWorkspace(user) {
  const existing = await prisma.workspace.findFirst({
    where: { OR: [{ ownerId: user.id }, { members: { some: { userId: user.id } } }] },
    select: { id: true },
  });
  if (existing) return existing.id;
  const ws = await prisma.workspace.create({
    data: {
      name: `${(user.name || user.email || "My").split(" ")[0]}'s workspace`,
      ownerId: user.id,
      members: { create: { userId: user.id, role: "OWNER" } },
    },
    select: { id: true },
  });
  return ws.id;
}

/** Public origin for links we hand out (the request URL can be 0.0.0.0 behind a custom server). */
export function publicOrigin(request) {
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  if (host && !host.startsWith("0.0.0.0")) {
    const proto = request.headers.get("x-forwarded-proto") || (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
    return `${proto.split(",")[0]}://${host}`;
  }
  return (process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin).replace(/\/$/, "");
}

export const ROLE_INPUT = { owner: "OWNER", editor: "EDITOR", commenter: "COMMENTER", viewer: "VIEWER" };
export const parseRole = (r) => ROLE_INPUT[String(r || "").toLowerCase()] || null;
