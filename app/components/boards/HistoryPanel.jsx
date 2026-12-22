'use client';

import { useEffect, useState, useCallback } from 'react';
import { History, X, Save, RotateCcw, Loader2, Bot } from 'lucide-react';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import Glass from './Glass';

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
    <Glass as="aside" deep className="lg-slide absolute right-4 top-[84px] bottom-4 z-30 flex w-[360px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-[26px]" aria-label="Version history">
      <header className="flex items-center gap-3 border-b lg-bd px-5 py-4">
        <History className="w-5 h-5" />
        <h2 className="text-sm font-semibold lg-ink flex-1">Version history</h2>
        <button onClick={onClose} className="grid h-8 w-8 place-items-center rounded-full lg-hover lg-soft" aria-label="Close history">
          <X className="w-4 h-4" />
        </button>
      </header>
      {editable && (
        <div className="px-5 py-4 border-b lg-bd flex gap-2.5">
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && save()}
            placeholder="Name this version (optional)"
            className="flex-1 min-w-0 rounded-full lg-field px-4 py-2 text-sm"
          />
          <button onClick={save} disabled={busy === 'save'} className="inline-flex items-center gap-1.5 rounded-full lg-on px-4 text-sm font-medium disabled:opacity-50">
            {busy === 'save' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} Save
          </button>
        </div>
      )}
      <ul className="lg-scroll flex-1 overflow-y-auto p-5 space-y-3">
        {versions === null && <li className="text-xs lg-soft">Loading…</li>}
        {versions?.length === 0 && <li className="text-xs lg-soft">No versions yet. They are saved automatically as the board changes, or save one now.</li>}
        {versions?.map((v) => (
          <li key={v.id} className="rounded-2xl border lg-bd lg-fill p-4">
            <div className="flex items-center gap-2">
              {v.auto ? <Bot className="w-3.5 h-3.5 lg-soft" /> : <Save className="w-3.5 h-3.5 lg-ink" />}
              <span className="text-sm font-medium lg-ink truncate">{v.label || (v.auto ? 'Autosave' : 'Saved version')}</span>
            </div>
            <div className="mt-0.5 text-[11px] lg-soft">
              {format(new Date(v.createdAt), 'MMM d, HH:mm:ss')} · {v.objectCount} objects{v.createdByName ? ` · ${v.createdByName}` : ''}
            </div>
            {editable && (
              <button onClick={() => restore(v)} disabled={!!busy} className="mt-3 inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full lg-fill lg-hover lg-ink disabled:opacity-50">
                {busy === v.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <RotateCcw className="w-3 h-3" />} Restore this version
              </button>
            )}
          </li>
        ))}
      </ul>
      <p className="px-5 py-4 text-[11px] lg-soft border-t lg-bd">
        Restoring is a normal edit: it syncs to everyone and you can undo it with ⌘/Ctrl+Z.
      </p>
    </Glass>
  );
}
