'use client';

import { useState } from 'react';
import { Sparkles, Shapes, FileText, ShieldAlert, Loader2, Undo2, Crosshair, X, CheckCircle2, AlertTriangle } from 'lucide-react';

const KIND_LABEL = {
  cluster: 'Cluster notes',
  diagram: 'Text → diagram',
  summary: 'Board summary',
  critique: 'Design critique',
};

const EXAMPLES = [
  'Draw the architecture of a URL shortener',
  'Design a realtime chat system',
  'User signs up -> verifies email -> creates workspace -> invites team',
];

export default function AiPanel({ jobs, selectedNotes, editable, canComment, onRun, onUndoJob, onFocus, onClose, me }) {
  const [prompt, setPrompt] = useState('');
  const busy = (kind) => jobs.some((j) => j.kind === kind && (j.status === 'QUEUED' || j.status === 'RUNNING') && j.userId === me?.id);

  return (
    <aside className="absolute right-3 top-16 bottom-3 z-30 w-[340px] flex flex-col rounded-2xl border border-gray-200 dark:border-gray-800 bg-white/95 dark:bg-gray-900/95 backdrop-blur shadow-2xl overflow-hidden">
      <header className="flex items-center gap-2 px-4 py-3 border-b border-gray-100 dark:border-gray-800">
        <span className="grid place-items-center w-7 h-7 rounded-lg bg-indigo-600 text-white">
          <Sparkles className="w-4 h-4" />
        </span>
        <div className="flex-1">
          <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100">AI facilitator</h2>
          <p className="text-[11px] text-gray-500">Results land on the board for everyone, and can be undone</p>
        </div>
        <button onClick={onClose} className="p-1.5 rounded-md hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500" aria-label="Close AI panel">
          <X className="w-4 h-4" />
        </button>
      </header>

      <div className="p-4 space-y-4 overflow-y-auto flex-1">
        <section className="rounded-xl border border-gray-200 dark:border-gray-800 p-3">
          <div className="flex items-center gap-2 text-sm font-medium text-gray-800 dark:text-gray-200">
            <Sparkles className="w-4 h-4 text-amber-500" /> Cluster sticky notes
          </div>
          <p className="mt-1 text-xs text-gray-500">Groups the selected notes into labelled themes, each in its own frame.</p>
          <button
            disabled={!editable || selectedNotes.length < 2 || busy('cluster')}
            onClick={() => onRun('cluster', { ids: selectedNotes })}
            className="mt-2 w-full inline-flex items-center justify-center gap-2 rounded-lg bg-gray-900 dark:bg-white text-white dark:text-gray-900 text-sm font-medium py-2 disabled:opacity-40"
          >
            {busy('cluster') && <Loader2 className="w-4 h-4 animate-spin" />}
            {selectedNotes.length >= 2 ? `Cluster ${selectedNotes.length} selected notes` : 'Select 2+ notes on the board'}
          </button>
        </section>

        <section className="rounded-xl border border-gray-200 dark:border-gray-800 p-3">
          <div className="flex items-center gap-2 text-sm font-medium text-gray-800 dark:text-gray-200">
            <Shapes className="w-4 h-4 text-indigo-500" /> Text to diagram
          </div>
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={3}
            placeholder="Draw the architecture of a URL shortener"
            className="mt-2 w-full resize-none rounded-lg border border-gray-200 dark:border-gray-700 bg-transparent px-2.5 py-2 text-sm text-gray-900 dark:text-gray-100 outline-none focus:ring-2 focus:ring-indigo-400/50"
          />
          <div className="flex flex-wrap gap-1 mt-1">
            {EXAMPLES.map((ex) => (
              <button key={ex} onClick={() => setPrompt(ex)} className="text-[11px] px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200">
                {ex.length > 34 ? `${ex.slice(0, 32)}…` : ex}
              </button>
            ))}
          </div>
          <button
            disabled={!editable || !prompt.trim() || busy('diagram')}
            onClick={() => onRun('diagram', { prompt })}
            className="mt-2 w-full inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 text-white text-sm font-medium py-2 disabled:opacity-40"
          >
            {busy('diagram') && <Loader2 className="w-4 h-4 animate-spin" />} Generate diagram
          </button>
        </section>

        <div className="grid grid-cols-2 gap-2">
          <button
            disabled={!editable || busy('summary')}
            onClick={() => onRun('summary')}
            className="rounded-xl border border-gray-200 dark:border-gray-800 p-3 text-left hover:bg-gray-50 dark:hover:bg-gray-800/60 disabled:opacity-40"
          >
            <FileText className="w-4 h-4 text-emerald-500" />
            <div className="mt-1 text-sm font-medium text-gray-800 dark:text-gray-200">Summarise</div>
            <div className="text-[11px] text-gray-500">Summary + action items</div>
          </button>
          <button
            disabled={!canComment || busy('critique')}
            onClick={() => onRun('critique')}
            className="rounded-xl border border-gray-200 dark:border-gray-800 p-3 text-left hover:bg-gray-50 dark:hover:bg-gray-800/60 disabled:opacity-40"
          >
            <ShieldAlert className="w-4 h-4 text-rose-500" />
            <div className="mt-1 text-sm font-medium text-gray-800 dark:text-gray-200">Critique design</div>
            <div className="text-[11px] text-gray-500">Leaves review comments</div>
          </button>
        </div>
        {!editable && <p className="text-xs text-amber-600">You have {canComment ? 'comment' : 'view'}-only access, so AI edits are disabled.</p>}

        <section>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-2">Activity</h3>
          {!jobs.length && <p className="text-xs text-gray-500">No AI runs on this board yet.</p>}
          <ul className="space-y-2">
            {jobs.map((j) => (
              <li key={j.id} data-testid={`ai-job-${j.status.toLowerCase()}`} className="rounded-xl border border-gray-200 dark:border-gray-800 p-3">
                <div className="flex items-center gap-2 text-sm">
                  {j.status === 'DONE' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  ) : j.status === 'FAILED' ? (
                    <AlertTriangle className="w-4 h-4 text-rose-500" />
                  ) : (
                    <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
                  )}
                  <span className="font-medium text-gray-800 dark:text-gray-200">{KIND_LABEL[j.kind] || j.kind}</span>
                  {j.result?.engine && <span className="ml-auto text-[10px] uppercase tracking-wide text-gray-400">{j.result.engine}</span>}
                </div>
                {(j.status === 'QUEUED' || j.status === 'RUNNING') && (
                  <div className="mt-2 h-1.5 rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden">
                    <div className="h-full bg-indigo-600 transition-all duration-500" style={{ width: `${Math.max(5, j.progress || 0)}%` }} />
                  </div>
                )}
                <p className="mt-1 text-xs text-gray-500">{j.status === 'FAILED' ? j.error : j.message}</p>
                {j.status === 'DONE' && (j.result?.changes?.created?.length > 0 || j.result?.changes?.moved?.length > 0) && (
                  <div className="mt-2 flex gap-2">
                    {j.result?.focus && (
                      <button onClick={() => onFocus(j.result.focus)} className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-md bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200">
                        <Crosshair className="w-3 h-3" /> Show
                      </button>
                    )}
                    {editable && !j.undone && (
                      <button onClick={() => onUndoJob(j)} className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-md bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200">
                        <Undo2 className="w-3 h-3" /> Undo for everyone
                      </button>
                    )}
                    {j.undone && <span className="text-xs text-gray-400">Undone</span>}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </aside>
  );
}
