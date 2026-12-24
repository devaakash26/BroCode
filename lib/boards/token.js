const crypto = require("crypto");

const PREFIX = "mrt_";

function secret() {
  const s = process.env.BOARD_TOKEN_SECRET || process.env.NEXTAUTH_SECRET;
  if (!s) throw new Error("BOARD_TOKEN_SECRET (or NEXTAUTH_SECRET) is not set");
  return s;
}

const sign = (body) =>
  crypto.createHmac("sha256", secret()).update(body).digest("base64url");

function signBoardToken({
  userId,
  boardId = null,
  ttlSeconds = 7 * 24 * 3600,
  user = null,
  role = null,
}) {
  const payload = { u: userId, t: Math.floor(Date.now() / 1000) };
  if (boardId) payload.b = boardId;
  if (ttlSeconds) payload.exp = payload.t + ttlSeconds;
  if (user) {
    payload.n = String(
      user.name || (user.email ? user.email.split("@")[0] : "") || "Someone",
    ).slice(0, 80);
    if (
      typeof user.image === "string" &&
      /^https?:\/\//.test(user.image) &&
      user.image.length <= 400
    )
      payload.i = user.image;
  }
  if (role) payload.r = role;
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${PREFIX}${body}.${sign(body)}`;
}

function verifyBoardToken(token, { boardId } = {}) {
  if (
    typeof token !== "string" ||
    !token.startsWith(PREFIX) ||
    token.length > 2048
  )
    return null;
  const [body, sig] = token.slice(PREFIX.length).split(".");
  if (!body || !sig) return null;
  const expected = Buffer.from(sign(body));
  const given = Buffer.from(sig);
  if (
    expected.length !== given.length ||
    !crypto.timingSafeEqual(expected, given)
  )
    return null;
  let payload;
  try {
    payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!payload?.u) return null;
  if (payload.exp && payload.exp < Date.now() / 1000) return null;
  if (boardId && payload.b && payload.b !== boardId) return null;
  return {
    userId: payload.u,
    boardId: payload.b || null,
    issuedAt: Number.isFinite(payload.t) ? payload.t * 1000 : 0,
    name: typeof payload.n === "string" ? payload.n : null,
    image: typeof payload.i === "string" ? payload.i : null,
    role: typeof payload.r === "string" ? payload.r : null,
  };
}

function internalSecret() {
  return process.env.BOARD_INTERNAL_SECRET || secret();
}

const hasSecret = () =>
  Boolean(process.env.BOARD_TOKEN_SECRET || process.env.NEXTAUTH_SECRET);

function checkInternalSecret(given) {
  if (
    typeof given !== "string" ||
    !(process.env.BOARD_INTERNAL_SECRET || hasSecret())
  )
    return false;
  const a = Buffer.from(given);
  const b = Buffer.from(internalSecret());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = {
  signBoardToken,
  verifyBoardToken,
  internalSecret,
  checkInternalSecret,
  hasSecret,
};
