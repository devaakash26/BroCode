import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { isExecutorConfigured, isSupportedLanguage, runBatch } from "@/lib/code-runner";

// Free-form compiler for the Live Playground: run code against up to 10 stdins.
const MAX_INPUTS = 10;
const MAX_CODE = 64 * 1024;
const MAX_STDIN = 16 * 1024;
const MAX_OUTPUT = 64 * 1024;
const POLL_TIMEOUT_MS = 25_000;

const clip = (s) => (s ? String(s).slice(0, MAX_OUTPUT) : "");

export async function POST(request) {
  try {
    if (!isExecutorConfigured()) {
      return NextResponse.json(
        { message: "Code execution service is not configured." },
        { status: 500 },
      );
    }

    const session = await getServerSession(authOptions);
    if (!session) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }

    const { code, language, inputs } = await request.json();
    if (!isSupportedLanguage(language)) {
      return NextResponse.json({ message: "Unsupported language" }, { status: 400 });
    }
    if (typeof code !== "string" || !code.trim() || code.length > MAX_CODE) {
      return NextResponse.json({ message: "Code is empty or too large" }, { status: 400 });
    }

    const stdins = (Array.isArray(inputs) && inputs.length ? inputs : [""])
      .slice(0, MAX_INPUTS)
      .map((s) => (typeof s === "string" ? s.slice(0, MAX_STDIN) : ""));

    const submissions = await runBatch({ language, code, stdins, timeoutMs: POLL_TIMEOUT_MS });

    const results = submissions.map((s) => {
      if (!s) return { status: "Timed out waiting for judge", ok: false };
      return {
        status: s.status?.description || "Unknown",
        ok: s.status?.id === 3,
        stdout: clip(s.stdout),
        stderr: clip(s.stderr) || clip(s.message),
        compileOutput: clip(s.compile_output),
        time: s.time,
        memory: s.memory,
      };
    });

    return NextResponse.json({ language, results });
  } catch (error) {
    console.error(
      "[playground/run] error:",
      error.response ? error.response.data : error.message,
    );
    return NextResponse.json(
      { message: "Code execution failed. Please try again." },
      { status: 500 },
    );
  }
}
