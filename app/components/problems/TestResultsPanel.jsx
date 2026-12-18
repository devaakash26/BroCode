'use client';
import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FlaskConical,
  Lock,
  MemoryStick,
  Terminal,
  Timer,
  Trophy,
  XCircle,
} from 'lucide-react';

/*
 * Results tab of the editor's bottom panel: verdict header, per-case strip,
 * case tabs and a detail view with a line-level expected/actual diff.
 */

const ERROR_STATUSES = new Set(['COMPILE_ERROR', 'QUALITY_ERROR', 'CLIENT_ERROR']);

// "Runtime Error (NZEC)" → "Runtime Error"
const shortVerdict = (status) => String(status || 'Wrong Answer').replace(/\s*\(.*\)\s*$/, '');

const toneOf = (verdict) => {
  if (verdict === 'Accepted') return 'pass';
  if (/time limit|memory limit|timed out/i.test(verdict)) return 'warn';
  return 'fail';
};

const TONE = {
  pass: {
    text: 'text-emerald-600 dark:text-emerald-400',
    chip: 'bg-emerald-500/10 text-emerald-700 ring-emerald-600/20 dark:text-emerald-300 dark:ring-emerald-400/20',
    dot: 'bg-emerald-500',
    Icon: CheckCircle2,
  },
  fail: {
    text: 'text-rose-600 dark:text-rose-400',
    chip: 'bg-rose-500/10 text-rose-700 ring-rose-600/20 dark:text-rose-300 dark:ring-rose-400/20',
    dot: 'bg-rose-500',
    Icon: XCircle,
  },
  warn: {
    text: 'text-amber-600 dark:text-amber-400',
    chip: 'bg-amber-500/10 text-amber-700 ring-amber-600/20 dark:text-amber-300 dark:ring-amber-400/20',
    dot: 'bg-amber-500',
    Icon: AlertTriangle,
  },
};

const LINE_HIGHLIGHT = {
  pass: 'bg-emerald-500/10 shadow-[inset_2px_0_0_#10b981]',
  fail: 'bg-rose-500/10 shadow-[inset_2px_0_0_#f43f5e]',
};

// executionTime arrives in seconds, memory in KB.
export const fmtRuntime = (sec) => {
  if (sec == null || Number.isNaN(Number(sec))) return '—';
  const ms = Number(sec) * 1000;
  return ms < 1000 ? `${Math.max(0, Math.round(ms))} ms` : `${(ms / 1000).toFixed(2)} s`;
};
export const fmtMemory = (kb) => {
  if (!kb || Number.isNaN(Number(kb))) return '—';
  return kb < 1024 ? `${Math.round(kb)} KB` : `${(kb / 1024).toFixed(1)} MB`;
};

const toLines = (s) => String(s ?? '').replace(/\r/g, '').replace(/\n+$/, '').split('\n');

// Indices of lines that differ (ignoring trailing whitespace), like the judge does.
function mismatchedLines(expected, actual) {
  const e = toLines(expected).map((l) => l.trimEnd());
  const a = toLines(actual).map((l) => l.trimEnd());
  const bad = new Set();
  for (let i = 0; i < Math.max(e.length, a.length); i++) if (e[i] !== a[i]) bad.add(i);
  return bad;
}

function normalizeCases(results, testCases) {
  if (!results?.testResults) return [];
  const pool = results.isSubmission ? testCases : testCases.filter((tc) => tc.isExample);
  return results.testResults.map((r, i) => {
    const tc = pool[i];
    const verdict = r.passed ? 'Accepted' : shortVerdict(r.status && r.status !== 'Accepted' ? r.status : 'Wrong Answer');
    return {
      index: i,
      hidden: r.hidden ?? !!tc?.isHidden,
      passed: !!r.passed,
      verdict,
      input: r.input ?? tc?.input ?? '',
      expected: r.expectedOutput ?? tc?.expectedOutput ?? tc?.output ?? '',
      output: r.output ?? '',
      stderr: r.stderr || '',
      error: r.error || '',
      time: r.executionTime ?? null,
      memory: r.memoryUsed ?? null,
    };
  });
}

function CopyButton({ text, onDark = false }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard
      ?.writeText(text ?? '')
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      })
      .catch(() => {});
  };
  return (
    <button
      type="button"
      onClick={copy}
      title="Copy"
      className={`inline-flex items-center gap-1 h-6 px-1.5 rounded text-[11px] font-medium transition-colors ${
        onDark
          ? 'text-gray-400 hover:text-gray-100 hover:bg-white/10'
          : 'text-gray-400 hover:text-gray-700 hover:bg-gray-200/70 dark:hover:text-gray-200 dark:hover:bg-white/[0.06]'
      }`}
    >
      {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

/** Mono block with a line-number gutter; `highlight` marks lines that differ. */
function OutputBlock({ title, text, highlight, tone, emptyLabel = '(empty)' }) {
  const isEmpty = !String(text ?? '').trim();
  return (
    <div className="min-w-0 rounded-lg overflow-hidden ring-1 ring-gray-200 dark:ring-white/[0.07] bg-gray-50/70 dark:bg-white/[0.02]">
      <div className="flex items-center justify-between h-8 pl-3 pr-1.5 border-b border-gray-200 dark:border-white/[0.06]">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">{title}</span>
        {!isEmpty && <CopyButton text={text} />}
      </div>
      {isEmpty ? (
        <div className="px-3 py-2.5 font-mono text-[13px] italic text-gray-400 dark:text-gray-500">{emptyLabel}</div>
      ) : (
        <div className="max-h-44 overflow-auto py-1.5 font-mono text-[13px] leading-6">
          <div className="w-max min-w-full">
            {toLines(text).map((line, i) => (
              <div key={i} className={`flex ${highlight?.has(i) ? LINE_HIGHLIGHT[tone] : ''}`}>
                <span className="select-none w-9 shrink-0 pr-3 text-right text-gray-400/70 dark:text-gray-600">{i + 1}</span>
                <span className="pr-4 whitespace-pre text-gray-800 dark:text-gray-200">{line || ' '}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Always-dark block for compiler output, stderr and runtime errors. */
function TerminalBlock({ title, text, tone = 'fail' }) {
  const accent = tone === 'warn' ? 'text-amber-300' : tone === 'muted' ? 'text-gray-300' : 'text-rose-300';
  const dot = tone === 'warn' ? 'bg-amber-400' : tone === 'muted' ? 'bg-gray-500' : 'bg-rose-500';
  return (
    <div className="rounded-lg overflow-hidden ring-1 ring-black/5 dark:ring-white/[0.07] bg-[#0b0f17]">
      <div className="flex items-center justify-between h-8 pl-3 pr-1.5 border-b border-white/[0.06]">
        <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
          <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />
          {title}
        </span>
        <CopyButton text={text} onDark />
      </div>
      <pre className={`max-h-56 overflow-auto p-3 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap break-words ${accent}`}>
        {text}
      </pre>
    </div>
  );
}

function Stat({ icon: Icon, label, value, title, accent = false }) {
  return (
    <div
      title={title}
      className="min-w-[96px] rounded-lg px-3 py-2 ring-1 ring-gray-200 dark:ring-white/[0.07] bg-white dark:bg-white/[0.02]"
    >
      <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-gray-500 dark:text-gray-400">
        <Icon className="w-3 h-3" />
        {label}
      </p>
      <p className={`mt-0.5 text-sm font-semibold tabular-nums ${accent ? 'text-amber-500' : 'text-gray-900 dark:text-white'}`}>
        {value}
      </p>
    </div>
  );
}

function JudgingView({ mode, sampleCount }) {
  const pills = mode === 'submit' ? 6 : Math.max(1, sampleCount);
  return (
    <div className="space-y-4 animate-fade-in">
      <div className="flex items-center gap-3">
        <div className="relative w-9 h-9 grid place-items-center">
          <span className="absolute inset-0 rounded-full border-2 border-indigo-500/20 border-t-indigo-500 animate-spin" />
          <FlaskConical className="w-4 h-4 text-indigo-500" />
        </div>
        <div>
          <p className="text-[15px] font-semibold text-gray-900 dark:text-white">
            {mode === 'submit' ? 'Judging your submission' : 'Running sample tests'}
          </p>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {mode === 'submit'
              ? 'Compiling and running against every test case, hidden ones included…'
              : `Compiling and running against ${sampleCount} sample case${sampleCount === 1 ? '' : 's'}…`}
          </p>
        </div>
      </div>
      <div className="h-1 w-full rounded-full bg-gray-200 dark:bg-white/[0.06] overflow-hidden">
        <div className="h-full w-1/3 rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 animate-judge-slide" />
      </div>
      <div className="flex gap-1.5">
        {Array.from({ length: Math.min(pills, 10) }, (_, i) => (
          <div
            key={i}
            className="h-7 w-[72px] rounded-md bg-gray-100 dark:bg-white/[0.04] animate-pulse"
            style={{ animationDelay: `${i * 120}ms` }}
          />
        ))}
      </div>
      <div className="h-20 rounded-lg bg-gray-100 dark:bg-white/[0.03] animate-pulse" />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="h-20 rounded-lg bg-gray-100 dark:bg-white/[0.03] animate-pulse" />
        <div className="h-20 rounded-lg bg-gray-100 dark:bg-white/[0.03] animate-pulse" />
      </div>
    </div>
  );
}

const ERROR_COPY = {
  COMPILE_ERROR: { title: 'Compilation Error', hint: 'Your code didn’t compile, so no test cases were run.', block: 'Compiler output' },
  QUALITY_ERROR: { title: 'Code Quality Issue', hint: 'We stopped before running your code.', block: 'Details' },
  CLIENT_ERROR: { title: 'Something went wrong', hint: 'The judge couldn’t finish this run. Please try again.', block: 'Details' },
};

function ErrorView({ results }) {
  const copy = ERROR_COPY[results.status];
  return (
    <div className="space-y-3 animate-fade-in">
      <div>
        <div className="flex items-center gap-2.5">
          <XCircle className="w-6 h-6 text-rose-500" />
          <h3 className="text-xl font-semibold tracking-tight text-rose-600 dark:text-rose-400">{copy.title}</h3>
        </div>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">{copy.hint}</p>
      </div>
      <TerminalBlock title={copy.block} text={results.compileError || results.statusMessage || 'Unknown error'} />
      {results.status === 'QUALITY_ERROR' && (
        <ul className="grid gap-1.5 text-sm text-gray-600 dark:text-gray-300">
          {[
            'Make sure your solution is complete and implements the required functionality',
            'Include proper function definitions with parameters',
            'Add the logic the problem needs (loops, conditionals, …)',
            'Return a value where one is expected',
          ].map((tip) => (
            <li key={tip} className="flex gap-2">
              <Check className="w-4 h-4 mt-0.5 shrink-0 text-indigo-500" />
              {tip}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ResultsView({ results, testCases = [], judging = null }) {
  const [selected, setSelected] = useState(0);
  const cases = useMemo(() => normalizeCases(results, testCases), [results, testCases]);

  // Land on the first failing case after every run.
  useEffect(() => {
    const i = (results?.testResults || []).findIndex((r) => !r.passed);
    setSelected(i >= 0 ? i : 0);
  }, [results]);

  if (judging) {
    const samples = testCases.filter((tc) => tc.isExample).length || testCases.length;
    return <JudgingView mode={judging} sampleCount={samples} />;
  }
  if (!results) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center text-gray-500 dark:text-gray-400">
        <FlaskConical className="w-8 h-8 mb-3 opacity-50" />
        <p className="text-sm">Run your code to see test results here.</p>
      </div>
    );
  }
  if (ERROR_STATUSES.has(results.status)) return <ErrorView results={results} />;
  if (!cases.length) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center text-gray-500 dark:text-gray-400">
        <FlaskConical className="w-8 h-8 mb-3 opacity-50" />
        <p className="text-sm">This problem has no test cases to run yet.</p>
      </div>
    );
  }

  const passed = cases.filter((c) => c.passed).length;
  const allPassed = passed === cases.length;
  const firstFail = cases.find((c) => !c.passed);
  const verdict = allPassed ? 'Accepted' : firstFail.verdict;
  const tone = TONE[toneOf(verdict)];
  const times = cases.map((c) => c.time).filter((t) => t != null && !Number.isNaN(Number(t)));
  const mems = cases.map((c) => c.memory).filter(Boolean);
  const cur = cases[Math.min(selected, cases.length - 1)];
  const curTone = TONE[toneOf(cur.verdict)];
  const bad = !cur.passed && !cur.hidden ? mismatchedLines(cur.expected, cur.output) : null;
  const firstBad = bad && bad.size ? Math.min(...bad) : null;

  return (
    <div className="animate-fade-in">
      {/* Verdict header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <tone.Icon className={`w-6 h-6 ${tone.text}`} />
            <h3 className={`text-xl font-semibold tracking-tight ${tone.text}`}>{verdict}</h3>
            <span className="inline-flex items-center h-5 px-2 rounded-full text-[11px] font-medium bg-gray-100 text-gray-600 ring-1 ring-inset ring-gray-200 dark:bg-white/[0.05] dark:text-gray-300 dark:ring-white/10">
              {results.isSubmission ? 'Submission' : 'Sample run'}
            </span>
          </div>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            <span className="font-semibold tabular-nums text-gray-900 dark:text-white">{passed}</span>
            <span className="tabular-nums"> / {cases.length}</span> test cases passed
            {firstFail && <span> · first failure on case {firstFail.index + 1}</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Stat icon={Timer} label="Runtime" value={fmtRuntime(times.length ? Math.max(...times) : null)} title="CPU time of the slowest test case" />
          <Stat icon={MemoryStick} label="Memory" value={fmtMemory(mems.length ? Math.max(...mems) : null)} title="Peak memory across test cases" />
          {results.isSubmission && allPassed && results.pointsAwarded > 0 && (
            <Stat icon={Trophy} label="Points" value={`+${results.pointsAwarded}`} accent />
          )}
        </div>
      </div>

      {/* One segment per case */}
      <div className="mt-4 flex gap-1 h-1.5">
        {cases.map((c) => (
          <button
            key={c.index}
            type="button"
            onClick={() => setSelected(c.index)}
            title={`Case ${c.index + 1}: ${c.verdict}`}
            aria-label={`Case ${c.index + 1}: ${c.verdict}`}
            className={`flex-1 rounded-full transition-opacity ${TONE[toneOf(c.verdict)].dot} ${
              cur.index === c.index ? 'opacity-100' : 'opacity-40 hover:opacity-75'
            }`}
          />
        ))}
      </div>

      {/* Case tabs */}
      <div role="tablist" className="mt-4 -mx-1 px-1 pb-1 flex items-center gap-1.5 overflow-x-auto">
        {cases.map((c) => {
          const active = cur.index === c.index;
          return (
            <button
              key={c.index}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSelected(c.index)}
              className={`shrink-0 inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md text-xs font-medium transition-colors ${
                active
                  ? 'bg-gray-900 text-white dark:bg-white/[0.1] dark:text-white ring-1 ring-gray-900 dark:ring-white/15'
                  : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-white/[0.05]'
              }`}
            >
              <span className={`w-1.5 h-1.5 rounded-full ${TONE[toneOf(c.verdict)].dot}`} />
              Case {c.index + 1}
              {c.hidden && <Lock className="w-3 h-3 opacity-60" />}
            </button>
          );
        })}
      </div>

      {/* Selected case */}
      <div key={cur.index} className="mt-3 space-y-3 animate-fade-in">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-gray-500 dark:text-gray-400">
          <span className={`inline-flex items-center gap-1 h-6 px-2 rounded-full font-medium ring-1 ring-inset ${curTone.chip}`}>
            <curTone.Icon className="w-3.5 h-3.5" />
            {cur.passed ? 'Passed' : cur.verdict}
          </span>
          <span className="inline-flex items-center gap-1 tabular-nums">
            <Timer className="w-3.5 h-3.5" />
            {fmtRuntime(cur.time)}
          </span>
          <span className="inline-flex items-center gap-1 tabular-nums">
            <MemoryStick className="w-3.5 h-3.5" />
            {fmtMemory(cur.memory)}
          </span>
          {firstBad != null && cur.verdict === 'Wrong Answer' && <span>Output differs from line {firstBad + 1}</span>}
        </div>

        {cur.hidden ? (
          <div className="flex items-center gap-3 rounded-lg px-4 py-3.5 border border-dashed border-gray-300 dark:border-white/10 bg-gray-50/70 dark:bg-white/[0.02]">
            <div className="grid place-items-center w-9 h-9 rounded-full bg-gray-200/70 dark:bg-white/[0.06]">
              <Lock className="w-4 h-4 text-gray-500 dark:text-gray-400" />
            </div>
            <div>
              <p className="text-sm font-medium text-gray-900 dark:text-white">Hidden test case</p>
              <p className="text-xs text-gray-500 dark:text-gray-400">
                {cur.passed
                  ? 'Your solution passed this one. Its input stays private.'
                  : 'Your solution failed this one. Its input stays private — think about edge cases and limits.'}
              </p>
            </div>
          </div>
        ) : (
          <>
            <OutputBlock title="Input" text={cur.input} />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <OutputBlock title="Expected output" text={cur.expected} highlight={bad} tone="pass" />
              <OutputBlock title="Your output" text={cur.output} highlight={bad} tone="fail" emptyLabel="(no output)" />
            </div>
          </>
        )}

        {!cur.passed && cur.error && (
          <TerminalBlock title={cur.verdict} text={cur.error} tone={toneOf(cur.verdict) === 'warn' ? 'warn' : 'fail'} />
        )}
        {cur.stderr && cur.stderr !== cur.error && <TerminalBlock title="stderr" text={cur.stderr} tone="muted" />}
      </div>
    </div>
  );
}

export function ConsoleView({ text }) {
  return (
    <div className="rounded-lg overflow-hidden ring-1 ring-gray-200 dark:ring-white/[0.07] bg-[#0b0f17]">
      <div className="flex items-center justify-between h-8 pl-3 pr-1.5 border-b border-white/[0.06]">
        <span className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
          <Terminal className="w-3.5 h-3.5" />
          Console
        </span>
        {text && <CopyButton text={text} onDark />}
      </div>
      <pre className="max-h-[38vh] overflow-auto p-3 font-mono text-[12.5px] leading-6 text-gray-200 whitespace-pre-wrap break-words">
        {text || <span className="italic text-gray-500">No console output for this run.</span>}
      </pre>
    </div>
  );
}

/** Small "3/4" badge for the Results tab. */
export function resultsBadge(results) {
  if (!results?.testResults?.length || ERROR_STATUSES.has(results.status)) return null;
  const total = results.testResults.length;
  const passed = results.testResults.filter((r) => r.passed).length;
  return { passed, total, ok: passed === total };
}

/** One-line verdict for the collapsed results bar, e.g. "Wrong Answer · 1/3". */
export function resultsSummary(results) {
  if (!results) return null;
  if (ERROR_STATUSES.has(results.status)) return { label: ERROR_COPY[results.status].title, tone: 'fail' };
  const badge = resultsBadge(results);
  if (!badge) return null;
  const firstFail = results.testResults.find((r) => !r.passed);
  const label = badge.ok ? 'Accepted' : shortVerdict(firstFail?.status && firstFail.status !== 'Accepted' ? firstFail.status : 'Wrong Answer');
  return { label, tone: toneOf(label), count: `${badge.passed}/${badge.total}` };
}

export const SUMMARY_TONE_CLASS = {
  pass: 'bg-emerald-500/10 text-emerald-700 ring-emerald-600/20 dark:text-emerald-300 dark:ring-emerald-400/20',
  fail: 'bg-rose-500/10 text-rose-700 ring-rose-600/20 dark:text-rose-300 dark:ring-rose-400/20',
  warn: 'bg-amber-500/10 text-amber-700 ring-amber-600/20 dark:text-amber-300 dark:ring-amber-400/20',
};
