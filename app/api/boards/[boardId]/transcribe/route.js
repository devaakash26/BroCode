import { requireBoard, json, fail } from "@/lib/boards/server";

export const dynamic = "force-dynamic";

const MAX_BYTES = 8 * 1024 * 1024;
const PER_MINUTE = 40;
const recent = new Map();
const MODEL = process.env.BOARD_VOICE_MODEL || "whisper-large-v3-turbo";
const BASE = (
  process.env.GROQ_BASE_URL || "https://api.groq.com/openai/v1"
).replace(/\/$/, "");

const HALLUCINATIONS =
  /^(thank you( so much)?( for watching)?s|thanks for watching|you|bye|okay|\W*)[.!]?$/i;

/**
 * POST multipart { audio: File, lang?: "en" } → { text }
 * Server-side speech to text for voice → sticky notes, used when the browser's
 * own speech recognition is missing or can't reach its service.
 */
export async function POST(request, { params }) {
  const { error, actor } = await requireBoard(
    request,
    params.boardId,
    "EDITOR",
  );
  if (error) return error;
  if (!process.env.GROQ_API_KEY)
    return fail(503, "voice transcription is not configured on this server");

  const now = Date.now();
  const mine = (recent.get(actor.user.id) || []).filter(
    (t) => t > now - 60_000,
  );
  if (mine.length >= PER_MINUTE)
    return fail(429, "too many voice clips, slow down a little");
  mine.push(now);
  recent.set(actor.user.id, mine);

  let form;
  try {
    form = await request.formData();
  } catch {
    return fail(400, "send the audio as multipart form data");
  }
  const audio = form.get("audio");
  if (!audio || typeof audio.arrayBuffer !== "function")
    return fail(400, "audio file required");
  if (audio.size > MAX_BYTES) return fail(413, "clip too long");
  if (audio.size < 1200) return json({ text: "" });

  const type = String(audio.type || "audio/webm").split(";")[0];
  const ext =
    type.includes("mp4") || type.includes("m4a")
      ? "m4a"
      : type.includes("ogg")
        ? "ogg"
        : type.includes("wav")
          ? "wav"
          : "webm";
  const out = new FormData();
  out.append(
    "file",
    new Blob([await audio.arrayBuffer()], { type }),
    `speech.${ext}`,
  );
  out.append("model", MODEL);
  out.append("response_format", "json");
  out.append("temperature", "0");
  const lang = String(form.get("lang") || "")
    .slice(0, 2)
    .toLowerCase();
  if (/^[a-z]{2}$/.test(lang)) out.append("language", lang);

  try {
    const res = await fetch(`${BASE}/audio/transcriptions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
      body: out,
      signal: AbortSignal.timeout(20_000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error(
        "[boards] transcription failed:",
        res.status,
        data?.error?.message || "",
      );
      return fail(502, "couldn't transcribe that clip");
    }
    const text = String(data.text || "")
      .replace(/\s+/g, " ")
      .trim();
    return json({ text: HALLUCINATIONS.test(text) ? "" : text.slice(0, 2000) });
  } catch (err) {
    console.error("[boards] transcription error:", err.message);
    return fail(502, "couldn't transcribe that clip");
  }
}
