
const GROQ_BASE_URL = process.env.GROQ_BASE_URL || "https://api.groq.com/openai/v1";
const GROQ_MODEL = process.env.BOARD_AI_GROQ_MODEL || process.env.GROQ_MODEL || "openai/gpt-oss-20b";
const GEMINI_BASE_URL = process.env.GEMINI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta";
// The backup when Groq is over its limit. Flash-Lite, because the free plan
// gives it far more requests a day than the full Flash models.
const GEMINI_MODEL = process.env.BOARD_AI_GEMINI_MODEL || process.env.GEMINI_MODEL || "gemini-3.1-flash-lite";
const GROQ_LARGE_MODEL = process.env.BOARD_AI_GROQ_LARGE_MODEL || "openai/gpt-oss-120b";
const TIMEOUT_MS = 30_000;
const LARGE_TIMEOUT_MS = 60_000;

function parseJsonLoose(text) {
  if (!text) return null;
  let s = String(text).trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(s);
  } catch {
    const start = s.search(/[[{]/);
    const end = Math.max(s.lastIndexOf("}"), s.lastIndexOf("]"));
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(s.slice(start, end + 1));
      } catch {}
    }
    return null;
  }
}

async function post(url, body, headers, timeout = TIMEOUT_MS) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

async function groq(system, user, { large = false, model = GROQ_MODEL } = {}) {
  const data = await post(
    `${GROQ_BASE_URL}/chat/completions`,
    {
      model,
      temperature: 0.2,
      max_tokens: large ? 6500 : 4096,
      // Reasoning counts towards max_tokens and can crowd out the answer.
      ...(/gpt-oss/.test(model) ? { reasoning_effort: "low" } : {}),
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    },
    { Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
    large ? LARGE_TIMEOUT_MS : TIMEOUT_MS,
  );
  return parseJsonLoose(data?.choices?.[0]?.message?.content);
}

async function gemini(system, user, { large = false } = {}) {
  const data = await post(
    `${GEMINI_BASE_URL}/models/${GEMINI_MODEL}:generateContent`,
    {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: user }] }],
      generationConfig: { temperature: 0.2, responseMimeType: "application/json" },
    },
    { "x-goog-api-key": process.env.GEMINI_API_KEY },
    large ? LARGE_TIMEOUT_MS : TIMEOUT_MS,
  );
  return parseJsonLoose((data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join(""));
}

const llmConfigured = () =>
  process.env.BOARD_AI_LLM !== "off" && !!(process.env.GROQ_API_KEY || process.env.GEMINI_API_KEY);

/** Returns { json, engine } or null. `large` is for long, structured answers. */
async function llmJson(system, user, log = console, { large = false } = {}) {
  if (!llmConfigured()) return null;
  const providers = [];
  if (process.env.GROQ_API_KEY) {
    if (large && GROQ_LARGE_MODEL !== GROQ_MODEL) providers.push(["groq", (s, u) => groq(s, u, { large, model: GROQ_LARGE_MODEL })]);
    providers.push(["groq", (s, u) => groq(s, u, { large })]);
  }
  if (process.env.GEMINI_API_KEY) providers.push(["gemini", (s, u) => gemini(s, u, { large })]);
  for (const [name, fn] of providers) {
    try {
      const json = await fn(system, user);
      if (json && typeof json === "object") return { json, engine: name };
    } catch (err) {
      log.warn(`[board-ai] ${name} failed: ${err.message}`);
    }
  }
  return null;
}

module.exports = { llmJson, llmConfigured };
