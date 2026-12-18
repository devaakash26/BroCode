import axios from "axios";
import { JUDGE0_URL, getJudge0Headers, isJudge0Configured } from "@/lib/judge0";


const CODEXEC_URL = (process.env.CODEXEC_URL || "").replace(/\/+$/, "");
const CODEXEC_API_KEY = process.env.CODEXEC_API_KEY;

const JUDGE0_IDS = { c: 50, cpp: 54, java: 62, javascript: 63, python: 71 };
const CODEXEC_SLUGS = { c: "c", cpp: "cpp", java: "java", javascript: "javascript", python: "python3" };
const CODEXEC_CPU_TIME_LIMIT_MS = { c: 6000, cpp: 7000, java: 6000, javascript: 5000, python: 5000 };

export const SUPPORTED_LANGUAGES = Object.keys(JUDGE0_IDS);

const POLL_INTERVAL_MS = 700;
const DEFAULT_TIMEOUT_MS = 30_000;

function isCodexecConfigured() {
  return !!(CODEXEC_URL && CODEXEC_API_KEY);
}

function activeBackend() {
  const forced = (process.env.CODE_EXECUTOR || "").toLowerCase();
  if (forced === "codexec") return isCodexecConfigured() ? "codexec" : null;
  if (forced === "judge0") return isJudge0Configured() ? "judge0" : null;
  if (isCodexecConfigured()) return "codexec";
  if (isJudge0Configured()) return "judge0";
  return null;
}

export function isExecutorConfigured() {
  return activeBackend() !== null;
}

export function isSupportedLanguage(language) {
  return Object.prototype.hasOwnProperty.call(JUDGE0_IDS, language);
}

// Compare like a judge: ignore \r, trailing spaces on each line and trailing blank lines.
export const normalizeOutput = (s) =>
  String(s ?? "")
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.trimEnd())
    .join("\n")
    .trim();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Run `code` once per entry in `stdins`.
 * @param {object}   opts
 * @param {string}   opts.language        BroCode language key (c|cpp|java|javascript|python)
 * @param {string}   opts.code
 * @param {string[]} opts.stdins
 * @param {Array<string|null>} [opts.expectedOutputs]  when given, a clean run is
 *        judged Accepted (3) / Wrong Answer (4); otherwise a clean run is 3.
 * @param {number}   [opts.timeoutMs]     overall deadline for the whole batch.
 */
export async function runBatch({ language, code, stdins, expectedOutputs, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  const backend = activeBackend();
  if (!backend) throw new Error("Code execution service is not configured");
  if (!isSupportedLanguage(language)) throw new Error(`Unsupported language: ${language}`);
  const run = backend === "codexec" ? runCodexec : runJudge0;
  return run({ language, code, stdins, expectedOutputs, deadline: Date.now() + timeoutMs });
}

// ── codexec ────────────────────────────────────────────────────────────────

const codexec = axios.create({
  baseURL: CODEXEC_URL,
  headers: { Authorization: `Bearer ${CODEXEC_API_KEY}`, "Content-Type": "application/json" },
  timeout: 15_000,
});

const CODEXEC_PENDING = new Set(["queued", "processing"]);

function fromCodexec(s, expected) {
  let status;
  switch (s.status) {
    case "completed":
      if (expected == null) status = { id: 3, description: "Accepted" };
      else
        status =
          normalizeOutput(s.stdout) === normalizeOutput(expected)
            ? { id: 3, description: "Accepted" }
            : { id: 4, description: "Wrong Answer" };
      break;
    case "compile_error":
      status = { id: 6, description: "Compilation Error" };
      break;
    case "time_limit_exceeded":
      status = { id: 5, description: "Time Limit Exceeded" };
      break;
    case "memory_limit_exceeded":
      status = { id: 12, description: "Memory Limit Exceeded" };
      break;
    case "runtime_error":
      status = { id: 11, description: "Runtime Error (NZEC)" };
      break;
    default:
      status = { id: 13, description: "Internal Error" };
  }
  return {
    status,
    stdout: s.stdout ?? null,
    stderr: s.stderr ?? null,
    compile_output: s.compile_output ?? null,
    message: s.error_message ?? (s.exit_code ? `Exited with code ${s.exit_code}` : null),
    time: s.cpu_time_used_ms != null ? (s.cpu_time_used_ms / 1000).toFixed(3) : null,
    memory: s.memory_used_kb ?? null,
  };
}

async function runCodexec({ language, code, stdins, expectedOutputs, deadline }) {
  // codexec has no batch endpoint — queue every run in parallel.
  const created = await Promise.all(
    stdins.map((stdin) =>
      codexec
        .post("/submissions", {
          language: CODEXEC_SLUGS[language],
          source_code: code,
          stdin: stdin ?? "",
          cpu_time_limit_ms: CODEXEC_CPU_TIME_LIMIT_MS[language],
        })
        .then((r) => r.data),
    ),
  );
  const ids = created.map((c) => c.id);
  const results = new Array(ids.length).fill(null);

  while (Date.now() < deadline) {
    await sleep(POLL_INTERVAL_MS);
    const open = ids.map((id, i) => (results[i] ? null : i)).filter((i) => i !== null);
    if (!open.length) break;
    await Promise.all(
      open.map(async (i) => {
        try {
          const { data } = await codexec.get(`/submissions/${ids[i]}`);
          if (!CODEXEC_PENDING.has(data.status)) results[i] = fromCodexec(data, expectedOutputs?.[i]);
        } catch (err) {
          // A transient poll failure just means "try again next tick".
          console.error("[code-runner] codexec poll failed:", err.response?.data || err.message);
        }
      }),
    );
    if (results.every(Boolean)) break;
  }
  return results;
}

// ── Judge0 (legacy) ────────────────────────────────────────────────────────

const b64 = (s) => Buffer.from(s ?? "", "utf8").toString("base64");
const unb64 = (s) => (s ? Buffer.from(s, "base64").toString("utf8") : s ?? null);

async function runJudge0({ language, code, stdins, expectedOutputs, deadline }) {
  const { data: created } = await axios.post(
    `${JUDGE0_URL}/submissions/batch?base64_encoded=true`,
    {
      submissions: stdins.map((stdin, i) => ({
        language_id: JUDGE0_IDS[language],
        source_code: b64(code),
        stdin: b64(stdin),
        ...(expectedOutputs?.[i] != null ? { expected_output: b64(expectedOutputs[i]) } : {}),
      })),
    },
    { headers: getJudge0Headers() },
  );
  const tokens = created.map((s) => s.token);
  if (tokens.some((t) => !t)) throw new Error("Judge0 failed to queue the submission");

  let subs = [];
  while (Date.now() < deadline) {
    await sleep(POLL_INTERVAL_MS);
    const { data } = await axios.get(
      `${JUDGE0_URL}/submissions/batch?tokens=${tokens.join(",")}&base64_encoded=true&fields=status,stdout,stderr,compile_output,message,time,memory`,
      { headers: getJudge0Headers() },
    );
    subs = data.submissions || [];
    if (!subs.some((s) => !s || s.status?.id <= 2)) break; // 1 = In Queue, 2 = Processing
  }

  return stdins.map((_, i) => {
    const s = subs[i];
    if (!s || s.status?.id <= 2) return null;
    return {
      status: s.status,
      stdout: unb64(s.stdout),
      stderr: unb64(s.stderr),
      compile_output: unb64(s.compile_output),
      message: unb64(s.message),
      time: s.time,
      memory: s.memory,
    };
  });
}
