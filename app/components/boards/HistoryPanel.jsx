'use client';

import { useEffect, useState, useCallback } from 'react';
import { History, X, Save, RotateCcw, Loader2, Bot } from 'lucide-react';
import { format } from 'date-fns';
import toast from 'react-hot-toast';

export default function HistoryPanel({ api, boardId, editable, onRestore, onClose, refreshKey }) {
  const [versions, setVersions] = useState(null);
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(null);

  const load = useCallback(async () => {
    try {
      const d = await api(`/api/boards/${boardId}/versions`);
      setVersions(d.versions);
    } catch (err) {
      toast.error(err.message);
      setVersions([]);
    }
  }, [api, boardId]);
  useEffect(() => {
    load();
  }, [load, refreshKey]);

  const save = async () => {
    setBusy('save');
    try {
      await api(`/api/boards/${boardId}/versions`, { method: 'POST', body: { label: label.trim() || null } });
      setLabel('');
      toast.success('Version saved');
      load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(null);
    }
  };

  const restore = async (v) => {
    setBusy(v.id);
    try {
      await onRestore(v);
      load();
    } finally {
      setBusy(null);
    }
  };

  return (
    <aside className="absolute right-3 top-16 bottom-3 z-30 w-[320px] flex flex-col rounded-2xl border border-gray-200 dark:border-gray-800 bg-white/95 dark:bg-gray-900/95 backdrop-blur shadow-2xl overflow-hidden">
      <header className="flex items-center gap-2 px-4 py-3 border-b border-gray-100 dark:border-gray-800">
        <History className="w-4 h-4 text-sky-500" />
        <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100 flex-1">Version history</h2>
        <button onClick={onClose} className="p-1.5 rounded-md hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500" aria-label="Close history">
          <X className="w-4 h-4" />
        </button>
      </header>
      {editable && (
        <div className="p-3 border-b border-gray-100 dark:border-gray-800 flex gap-2">
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && save()}
            placeholder="Name this version (optional)"
            className="flex-1 min-w-0 rounded-lg border border-gray-200 dark:border-gray-700 bg-transparent px-2.5 py-1.5 text-sm outline-none focus:ring-2 focus:ring-sky-400/40 text-gray-900 dark:text-gray-100"
          />
          <button onClick={save} disabled={busy === 'save'} className="inline-flex items-center gap-1 rounded-lg bg-sky-600 text-white px-3 text-sm disabled:opacity-50">
            {busy === 'save' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} Save
          </button>
        </div>
      )}
      <ul className="flex-1 overflow-y-auto p-3 space-y-2">
        {versions === null && <li className="text-xs text-gray-500">Loading…</li>}
        {versions?.length === 0 && <li className="text-xs text-gray-500">No versions yet. They are saved automatically as the board changes, or save one now.</li>}
        {versions?.map((v) => (
          <li key={v.id} className="rounded-xl border border-gray-200 dark:border-gray-800 p-3">
            <div className="flex items-center gap-2">
              {v.auto ? <Bot className="w-3.5 h-3.5 text-gray-400" /> : <Save className="w-3.5 h-3.5 text-sky-500" />}
              <span className="text-sm font-medium text-gray-800 dark:text-gray-200 truncate">{v.label || (v.auto ? 'Autosave' : 'Saved version')}</span>
            </div>
            <div className="mt-0.5 text-[11px] text-gray-500">
              {format(new Date(v.createdAt), 'MMM d, HH:mm:ss')} · {v.objectCount} objects{v.createdByName ? ` · ${v.createdByName}` : ''}
            </div>
            {editable && (
              <button onClick={() => restore(v)} disabled={!!busy} className="mt-2 inline-flex items-center gap-1 text-xs px-2 py-1 rounded-md bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 disabled:opacity-50">
                {busy === v.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <RotateCcw className="w-3 h-3" />} Restore this version
              </button>
            )}
          </li>
        ))}
      </ul>
      <p className="px-3 py-2 text-[11px] text-gray-500 border-t border-gray-100 dark:border-gray-800">
        Restoring is a normal edit: it syncs to everyone and you can undo it with ⌘/Ctrl+Z.
      </p>
    </aside>
  );
}
