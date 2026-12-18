import crypto from "crypto";
import { prisma } from "@/app/lib/db";
import { boardPeople } from "@/lib/boards/access";
import { higherRole } from "@/lib/boards/model";
import { requireBoard, syncFetch, json, fail, readJson, parseRole, publicOrigin } from "@/lib/boards/server";
import { sendBoardInvite, emailConfigured } from "@/app/lib/boardInviteEmail";

export const dynamic = "force-dynamic";

const refreshRoles = (boardId) => syncFetch(`/boards/${boardId}/refresh-roles`, { method: "POST" });

/** Everyone with access (used for sharing and @mentions). Emails only for owners. */
export async function GET(request, { params }) {
  const { error, access } = await requireBoard(request, params.boardId, "VIEWER");
  if (error) return error;
  const people = await boardPeople(prisma, params.boardId);
  return json({
    members: people.map((p) => ({
      id: p.id,
      name: p.name || p.email?.split("@")[0],
      image: p.image,
      role: p.role,
      source: p.source,
      email: access.role === "OWNER" ? p.email : undefined,
    })),
  });
}

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[a-z]{2,}$/i;
const MAX_PER_REQUEST = 10;
const MAX_PER_HOUR = 40;
const sentLog = new Map();

function allowance(userId) {
  const hourAgo = Date.now() - 60 * 60 * 1000;
  const recent = (sentLog.get(userId) || []).filter((t) => t > hourAgo);
  sentLog.set(userId, recent);
  return MAX_PER_HOUR - recent.length;
}

const appOrigin = (request) =>
  (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || publicOrigin(request)).replace(/\/$/, "");

export async function POST(request, { params }) {
  const { error, actor, access } = await requireBoard(request, params.boardId, "OWNER");
  if (error) return error;
  const body = await readJson(request);
  const role = parseRole(body?.role) || "EDITOR";
  if (role === "OWNER") return fail(400, "invite as editor, commenter or viewer");

  const raw = Array.isArray(body?.emails) ? body.emails : String(body?.email || "").split(/[\s,;]+/);
  const emails = [...new Set(raw.map((e) => String(e).trim().toLowerCase()).filter((e) => e && e.length <= 254))];
  const invalid = emails.filter((e) => !EMAIL_RE.test(e));
  const inviter = await prisma.user.findUnique({ where: { id: actor.user.id }, select: { name: true, email: true } });
  const selfEmail = inviter?.email?.toLowerCase();
  const valid = emails.filter((e) => EMAIL_RE.test(e) && e !== selfEmail);
  if (!valid.length) return fail(400, invalid.length ? "those email addresses don't look right" : "add at least one email");
  if (valid.length > MAX_PER_REQUEST) return fail(400, `up to ${MAX_PER_REQUEST} people at a time`);

  const mail = emailConfigured();
  if (mail) {
    const left = allowance(actor.user.id);
    if (valid.length > left) return fail(429, left > 0 ? `you can send ${left} more invite${left === 1 ? "" : "s"} this hour` : "invite limit reached, try again in an hour");
  }

  const origin = appOrigin(request);
  const inviterName = inviter?.name || actor.user.name || "A BroCode user";
  const title = access.board.title;
  const message = typeof body?.message === "string" ? body.message.trim().slice(0, 500) : "";
  const users = await prisma.user.findMany({ where: { email: { in: valid } }, select: { id: true, name: true, email: true } });
  const byEmail = new Map(users.map((u) => [u.email.toLowerCase(), u]));

  const results = [];
  for (const email of valid) {
    const user = byEmail.get(email);
    let link;
    let status;
    if (user) {
      const existing = await prisma.boardMember.findUnique({
        where: { boardId_userId: { boardId: params.boardId, userId: user.id } },
        select: { role: true },
      });
      const nextRole = existing ? higherRole(existing.role, role) : role;
      await prisma.boardMember.upsert({
        where: { boardId_userId: { boardId: params.boardId, userId: user.id } },
        update: { role: nextRole },
        create: { boardId: params.boardId, userId: user.id, role: nextRole },
      });
      await prisma.notification
        .create({
          data: {
            userId: user.id,
            senderId: actor.user.id,
            type: "SYSTEM_ANNOUNCEMENT",
            title: "A whiteboard was shared with you",
            message: `${inviterName} invited you to “${title}” as ${nextRole.toLowerCase()}.`,
            actionUrl: `/boards/${params.boardId}`,
            metadata: { boardId: params.boardId, kind: "board_invite" },
          },
        })
        .catch(() => {});
      link = `${origin}/boards/${params.boardId}`;
      status = "added";
    } else {
      const share = await prisma.boardShareLink.create({
        data: { boardId: params.boardId, role, createdById: actor.user.id, token: crypto.randomBytes(18).toString("base64url") },
      });
      link = `${origin}/boards/join/${share.token}`;
      status = "invited";
    }

    let emailed = false;
    if (mail) {
      try {
        await sendBoardInvite({ to: email, replyTo: selfEmail, inviterName, inviterEmail: selfEmail, title, role, link, message, needsAccount: !user });
        sentLog.get(actor.user.id).push(Date.now());
        emailed = true;
      } catch (err) {
        console.error("[boards] invite email failed:", err.message);
      }
    }
    results.push({ email, status, emailed, name: user?.name || null, link: emailed ? undefined : link });
  }

  await refreshRoles(params.boardId);
  return json({ ok: true, results, invalid, emailConfigured: mail }, 201);
}

export async function PATCH(request, { params }) {
  const { error, actor } = await requireBoard(request, params.boardId, "OWNER");
  if (error) return error;
  const body = await readJson(request);
  const role = parseRole(body?.role);
  if (!role || !body?.userId) return fail(400, "userId and role required");
  if (body.userId === actor.user.id) return fail(400, "you can't change your own role");
  await prisma.boardMember.upsert({
    where: { boardId_userId: { boardId: params.boardId, userId: body.userId } },
    update: { role },
    create: { boardId: params.boardId, userId: body.userId, role },
  });
  await refreshRoles(params.boardId);
  return json({ ok: true });
}

export async function DELETE(request, { params }) {
  const { error, actor } = await requireBoard(request, params.boardId, "OWNER");
  if (error) return error;
  const userId = new URL(request.url).searchParams.get("userId");
  if (!userId) return fail(400, "userId required");
  if (userId === actor.user.id) return fail(400, "you can't remove yourself");
  await prisma.boardMember.deleteMany({ where: { boardId: params.boardId, userId } });
  await refreshRoles(params.boardId);
  return json({ ok: true });
}
