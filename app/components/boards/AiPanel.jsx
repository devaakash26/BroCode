"use client";

import { useEffect, useState } from "react";
import Glass from "./Glass";
import {
  AlertTriangle,
  ArrowUp,
  Check,
  Crosshair,
  FileText,
  Group,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Undo2,
  Workflow,
  X,
} from "lucide-react";

const KIND = {
  diagram: { label: "Diagram", icon: Workflow },
  cluster: { label: "Cluster notes", icon: Group },
  summary: { label: "Summary", icon: FileText },
  critique: { label: "Design review", icon: ShieldCheck },
};

const LEVELS = [
  { id: "simple", label: "Simple", hint: "The core flow, up to 8 parts" },
  {
    id: "detailed",
    label: "Detailed",
    hint: "Grouped by layer, up to 18 parts",
  },
  {
    id: "complex",
    label: "Complex",
    hint: "Full production design, up to 34 parts",
  },
];

const EXAMPLES = [
  [
    "Video streaming",
    "Design a video streaming platform like YouTube: upload, transcoding, CDN delivery, recommendations and view counts",
  ],
  [
    "Ride hailing",
    "Design a ride hailing app like Uber: live driver location, matching, trips, pricing, payments and notifications",
  ],
  [
    "Realtime chat",
    "Design a realtime chat system with groups, presence, media uploads, message history and push notifications",
  ],
  [
    "Order flow",
    "User places order -> Check stock -> Charge card -> Reserve items -> Ship -> Send confirmation",
  ],
];

const isActive = (j) => j.status === "QUEUED" || j.status === "RUNNING";

function ago(date, now) {
  const s = Math.max(0, Math.round((now - new Date(date).getTime()) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

function ActionRow({ icon: Icon, title, text, busy, disabled, onClick }) {
  return (
    <button
      type="button"
      disabled={disabled || busy}
      onClick={onClick}
      className="flex w-full items-center gap-4 rounded-2xl px-3.5 py-3 text-left transition-colors lg-hover disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
    >
      {busy ? (
        <Loader2 className="h-5 w-5 shrink-0 animate-spin lg-ink" />
      ) : (
        <Icon className="h-5 w-5 shrink-0 lg-ink" strokeWidth={1.8} />
      )}
      <span className="min-w-0">
        <span className="block text-sm font-medium lg-ink">{title}</span>
        <span className="block text-xs lg-soft">{text}</span>
      </span>
    </button>
  );
}

function Job({ job, now, editable, mine, onFocus, onUndoJob, onRetry }) {
  const k = KIND[job.kind] || { label: job.kind, icon: Sparkles };
  const active = isActive(job);
  const failed = job.status === "FAILED";
  const changed =
    job.result?.changes?.created?.length > 0 ||
    job.result?.changes?.moved?.length > 0;
  const waiting =
    job.status === "QUEUED" && now - new Date(job.createdAt).getTime() > 6000;
  const small =
    "inline-flex items-center gap-1.5 rounded-full border lg-bd px-3 py-1.5 text-xs font-medium lg-ink lg-hover";
  return (
    <li
      data-testid={`ai-job-${job.status.toLowerCase()}`}
      className={`rounded-2xl border p-4 ${active ? "lg-bd lg-fill" : failed ? "border-rose-200 dark:border-rose-500/30" : "lg-bd"}`}
    >
      <div className="flex items-center gap-2 text-sm">
        {active ? (
          <Loader2 className="h-4 w-4 animate-spin lg-ink" />
        ) : failed ? (
          <AlertTriangle className="h-4 w-4 text-rose-500" />
        ) : (
          <Check className="h-4 w-4 text-emerald-600" />
        )}
        <span className="font-medium lg-ink">{k.label}</span>
        {job.undone && <span className="text-xs lg-soft">undone</span>}
        <span className="ml-auto text-xs tabular-nums lg-soft">
          {ago(job.createdAt, now)}
          {active ? "" : " ago"}
        </span>
      </div>
      {job.input?.prompt && (
        <p className="mt-1 line-clamp-2 text-xs lg-ink">{job.input.prompt}</p>
      )}
      {active && (
        <div
          className="mt-2 h-1.5 overflow-hidden rounded-full lg-line"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={job.progress || 0}
        >
          <div
            className="h-full rounded-full lg-on transition-all duration-700"
            style={{ width: `${Math.max(6, job.progress || 0)}%` }}
          />
        </div>
      )}
      <p
        className={`mt-1.5 text-xs ${failed ? "text-rose-600 dark:text-rose-400" : "lg-soft"}`}
        aria-live={active ? "polite" : undefined}
      >
        {failed
          ? job.error
          : waiting
            ? "Waiting for the AI server to start…"
            : job.message}
      </p>
      {job.status === "DONE" && job.result?.engine === "heuristic" && (
        <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
          The AI model was unavailable, so this uses a built-in template.
        </p>
      )}
      {!active && (
        <div className="mt-2 flex flex-wrap gap-1.5 empty:hidden">
          {changed && !job.undone && job.result?.focus && (
            <button
              type="button"
              onClick={() => onFocus(job.result.focus)}
              className={small}
            >
              <Crosshair className="h-3 w-3" /> Show
            </button>
          )}
          {changed && editable && !job.undone && (
            <button
              type="button"
              onClick={() => onUndoJob(job)}
              className={small}
            >
              <Undo2 className="h-3 w-3" /> Undo for everyone
            </button>
          )}
          {mine &&
            editable &&
            (failed || job.kind === "diagram") &&
            job.input && (
              <button
                type="button"
                onClick={() => onRetry(job)}
                className={small}
              >
                <RotateCcw className="h-3 w-3" />{" "}
                {failed ? "Try again" : "Run again"}
              </button>
            )}
        </div>
      )}
    </li>
  );
}

export default function AiPanel({
  jobs,
  selectedNotes,
  hasContent,
  editable,
  canComment,
  onRun,
  onUndoJob,
  onFocus,
  onClose,
  me,
}) {
  const [prompt, setPrompt] = useState("");
  const [level, setLevel] = useState("detailed");
  const [useBoard, setUseBoard] = useState(false);
  const [sending, setSending] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const anyActive = jobs.some(isActive);

  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), anyActive ? 1000 : 30_000);
    return () => clearInterval(t);
  }, [anyActive, jobs.length]);

  const busy = (kind) =>
    sending === kind ||
    jobs.some((j) => j.kind === kind && isActive(j) && j.userId === me?.id);
  const run = async (kind, extra) => {
    setSending(kind);
    try {
      return await onRun(kind, extra);
    } finally {
      setSending(null);
    }
  };
  const canDraw = editable && prompt.trim().length > 2 && !busy("diagram");
  const draw = async () => {
    if (!canDraw) return;
    // Keep the prompt if the request didn't go through.
    if (
      await run("diagram", {
        prompt,
        detail: level,
        useBoard: useBoard && hasContent,
      })
    )
      setPrompt("");
  };

  return (
    <Glass
      as="aside"
      deep
      className="lg-slide absolute right-4 top-[84px] bottom-4 z-30 flex w-[384px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-[26px]"
      aria-label="AI facilitator"
    >
      <header className="flex items-center gap-3 border-b lg-bd px-5 py-4">
        <Sparkles className="h-5 w-5 lg-ink" />
        <h2 className="flex-1 text-sm font-semibold lg-ink">AI facilitator</h2>
        <button
          type="button"
          onClick={onClose}
          className="grid h-8 w-8 place-items-center rounded-full lg-hover lg-soft"
          aria-label="Close AI panel"
        >
          <X className="h-4 w-4" />
        </button>
      </header>

      <div className="lg-scroll flex-1 overflow-y-auto">
        <section className="p-5">
          <label htmlFor="ai-prompt" className="text-sm font-medium lg-ink">
            What should I draw?
          </label>
          <div className="lg-field mt-3 rounded-2xl">
            <textarea
              id="ai-prompt"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  draw();
                }
              }}
              rows={4}
              maxLength={2000}
              disabled={!editable}
              placeholder="Describe a system or a flow: features, scale, constraints…"
              className="block w-full resize-none bg-transparent px-4 pt-3.5 text-sm lg-ink outline-none"
            />
            <div className="flex items-center justify-between px-2.5 pb-2.5">
              <label
                className={`flex items-center gap-1.5 px-1 text-xs lg-soft ${hasContent ? "" : "opacity-40"}`}
              >
                <input
                  type="checkbox"
                  checked={useBoard && hasContent}
                  disabled={!hasContent}
                  onChange={(e) => setUseBoard(e.target.checked)}
                  className="accent-neutral-800"
                />
                Build on this board
              </label>
              <button
                type="button"
                onClick={draw}
                disabled={!canDraw}
                aria-label="Generate diagram"
                className="inline-flex items-center gap-1.5 rounded-full lg-on px-4 py-2 text-sm font-medium disabled:opacity-40"
              >
                {busy("diagram") ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ArrowUp className="h-4 w-4" />
                )}{" "}
                Draw
              </button>
            </div>
          </div>

          <div
            className="mt-4 grid grid-cols-3 gap-1 rounded-full lg-fill p-1"
            role="radiogroup"
            aria-label="Level of detail"
          >
            {LEVELS.map((l) => (
              <button
                key={l.id}
                type="button"
                role="radio"
                aria-checked={level === l.id}
                onClick={() => setLevel(l.id)}
                className={`rounded-full py-2 text-xs font-medium ${level === l.id ? "lg-on" : "lg-soft lg-hover"}`}
              >
                {l.label}
              </button>
            ))}
          </div>
          <p className="mt-2.5 px-1 text-xs lg-soft">
            {LEVELS.find((l) => l.id === level).hint}
          </p>

          {!prompt && editable && (
            <div className="mt-4 flex flex-wrap gap-2">
              {EXAMPLES.map(([name, text]) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => setPrompt(text)}
                  className="rounded-full border lg-bd px-3 py-1.5 text-xs lg-ink lg-hover"
                >
                  {name}
                </button>
              ))}
            </div>
          )}
          {!editable && (
            <p className="mt-3 text-xs text-amber-700 dark:text-amber-400">
              You have {canComment ? "comment" : "view"}-only access, so AI
              can&apos;t draw for you here.
            </p>
          )}
        </section>

        <section className="border-t lg-bd p-3">
          <ActionRow
            icon={Group}
            title="Cluster notes"
            text={
              selectedNotes.length >= 2
                ? `Group the ${selectedNotes.length} selected notes by theme`
                : "Select two or more notes first"
            }
            busy={busy("cluster")}
            disabled={!editable || selectedNotes.length < 2}
            onClick={() => run("cluster", { ids: selectedNotes })}
          />
          <ActionRow
            icon={FileText}
            title="Summarise board"
            text="Key points and action items"
            busy={busy("summary")}
            disabled={!editable || !hasContent}
            onClick={() => run("summary")}
          />
          <ActionRow
            icon={ShieldCheck}
            title="Review my design"
            text="Leaves comments on weak spots"
            busy={busy("critique")}
            disabled={!canComment || !hasContent}
            onClick={() => run("critique")}
          />
        </section>

        <section className="border-t lg-bd p-5">
          <h3 className="mb-2 text-sm font-medium lg-ink">Activity</h3>
          {!jobs.length && (
            <p className="text-xs lg-soft">
              Nothing yet. Results appear on the board for everyone and can be
              undone here.
            </p>
          )}
          <ul className="space-y-3">
            {jobs.map((j) => (
              <Job
                key={j.id}
                job={j}
                now={now}
                editable={editable}
                mine={j.userId === me?.id}
                onFocus={onFocus}
                onUndoJob={onUndoJob}
                onRetry={(job) => {
                  const { x, y, ...input } = job.input;
                  run(job.kind, input);
                }}
              />
            ))}
          </ul>
        </section>
      </div>
    </Glass>
  );
}
