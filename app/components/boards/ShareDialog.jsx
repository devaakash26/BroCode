'use client';

import { useCallback, useEffect, useState } from 'react';
import { X, Link2, Copy, Trash2, Loader2, Users, Send, Check, Mail } from 'lucide-react';
import toast from 'react-hot-toast';

const ROLES = ['EDITOR', 'COMMENTER', 'VIEWER'];
const label = (r) => r.charAt(0) + r.slice(1).toLowerCase();

export default function ShareDialog({ api, boardId, role, me, live = [], onClose }) {
  const owner = role === 'OWNER';
  const [members, setMembers] = useState([]);
  const [links, setLinks] = useState([]);
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [sent, setSent] = useState(null); // last invite results
  const liveIds = new Set(live.map((p) => p.userId));
  const [inviteRole, setInviteRole] = useState('EDITOR');
  const [linkRole, setLinkRole] = useState('VIEWER');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const m = await api(`/api/boards/${boardId}/members`);
      setMembers(m.members);
      if (owner) setLinks((await api(`/api/boards/${boardId}/share-links`)).links);
    } catch (err) {
      toast.error(err.message);
    }
  }, [api, boardId, owner]);
  useEffect(() => {
    load();
  }, [load]);

  const run = async (fn, ok) => {
    setBusy(true);
    try {
      await fn();
      if (ok) toast.success(ok);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const emails = email.split(/[\s,;]+/).map((e) => e.trim()).filter(Boolean);
  const invite = () =>
    run(async () => {
      const res = await api(`/api/boards/${boardId}/members`, { method: 'POST', body: { emails, role: inviteRole, message } });
      setSent(res);
      setEmail('');
      setMessage('');
      const emailed = res.results.filter((r) => r.emailed).length;
      if (emailed) toast.success(`Invite sent to ${emailed} ${emailed === 1 ? 'person' : 'people'}`);
      else toast.success('Added. Email isn\'t set up on this server, so copy the links below.');
    });

  const copy = (url) => {
    navigator.clipboard?.writeText(url);
    toast.success('Link copied');
  };

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onMouseDown={onClose}>
      <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-gray-900 shadow-2xl border border-gray-200 dark:border-gray-800" onMouseDown={(e) => e.stopPropagation()}>
        <header className="flex items-center gap-2 px-5 py-4 border-b border-gray-100 dark:border-gray-800">
          <Users className="w-4 h-4 text-indigo-500" />
          <h2 className="font-semibold text-gray-900 dark:text-gray-100 flex-1">Share board</h2>
          <button onClick={onClose} className="p-1.5 rounded-md hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="p-5 space-y-5 max-h-[70vh] overflow-y-auto">
          {owner ? (
            <>
              <section>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-2">Invite by email</h3>
                <div className="flex gap-2">
                  <input
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && emails.length && !busy && invite()}
                    placeholder="name@company.com, another@team.com"
                    className="flex-1 min-w-0 rounded-lg border border-gray-200 dark:border-gray-700 bg-transparent px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-indigo-400/40 text-gray-900 dark:text-gray-100"
                  />
                  <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)} className="rounded-lg border border-gray-200 dark:border-gray-700 bg-transparent px-2 text-sm text-gray-900 dark:text-gray-100">
                    {ROLES.map((r) => <option key={r} value={r}>{label(r)}</option>)}
                  </select>
                </div>
                {emails.length > 0 && (
                  <textarea
                    value={message}
                    onChange={(e) => setMessage(e.target.value.slice(0, 500))}
                    rows={2}
                    placeholder="Add a message (optional)"
                    className="mt-2 w-full resize-none rounded-lg border border-gray-200 dark:border-gray-700 bg-transparent px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-indigo-400/40 text-gray-900 dark:text-gray-100"
                  />
                )}
                <div className="mt-2 flex items-center gap-2">
                  <p className="flex-1 text-[11px] text-gray-500">People without a BroCode account get a link that works after they sign up.</p>
                  <button
                    disabled={busy || !emails.length}
                    onClick={invite}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white px-3 py-2 text-sm font-medium disabled:opacity-50"
                  >
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    {emails.length > 1 ? `Send ${emails.length} invites` : 'Send invite'}
                  </button>
                </div>
                {sent && (
                  <ul className="mt-3 space-y-1.5" data-testid="invite-results">
                    {sent.results.map((r) => (
                      <li key={r.email} className="flex items-center gap-2 rounded-lg bg-gray-50 dark:bg-gray-800/60 px-3 py-2 text-xs">
                        {r.emailed ? <Mail className="w-3.5 h-3.5 text-emerald-600" /> : <Check className="w-3.5 h-3.5 text-gray-500" />}
                        <span className="truncate text-gray-800 dark:text-gray-200 flex-1">{r.email}</span>
                        <span className="text-gray-500">
                          {r.status === 'added' ? 'Added' : 'Invited'}{r.emailed ? ' · email sent' : ''}
                        </span>
                        {r.link && (
                          <button onClick={() => copy(r.link)} className="text-indigo-600 hover:text-indigo-500 font-medium">Copy link</button>
                        )}
                      </li>
                    ))}
                    {sent.invalid?.length > 0 && <li className="text-[11px] text-rose-600">Skipped (not an email): {sent.invalid.join(', ')}</li>}
                  </ul>
                )}
              </section>

              <section>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-2">Share links</h3>
                <div className="flex gap-2 mb-2">
                  <select value={linkRole} onChange={(e) => setLinkRole(e.target.value)} className="rounded-lg border border-gray-200 dark:border-gray-700 bg-transparent px-2 py-2 text-sm text-gray-900 dark:text-gray-100">
                    {ROLES.map((r) => <option key={r} value={r}>Anyone with the link can {r === 'EDITOR' ? 'edit' : r === 'COMMENTER' ? 'comment' : 'view'}</option>)}
                  </select>
                  <button
                    disabled={busy}
                    onClick={() => run(async () => copy((await api(`/api/boards/${boardId}/share-links`, { method: 'POST', body: { role: linkRole } })).link.url))}
                    className="inline-flex items-center gap-1 rounded-lg border border-gray-200 dark:border-gray-700 px-3 text-sm text-gray-800 dark:text-gray-200"
                  >
                    <Link2 className="w-4 h-4" /> Create link
                  </button>
                </div>
                <ul className="space-y-1.5">
                  {links.map((l) => (
                    <li key={l.id} className="flex items-center gap-2 rounded-lg bg-gray-50 dark:bg-gray-800/60 px-3 py-2 text-xs">
                      <span className="font-medium text-gray-700 dark:text-gray-200">{label(l.role)}</span>
                      <span className="truncate text-gray-500 flex-1">{l.url}</span>
                      <span className="text-gray-400">{l.uses} joined</span>
                      <button onClick={() => copy(l.url)} className="text-gray-500 hover:text-indigo-600" aria-label="Copy link"><Copy className="w-3.5 h-3.5" /></button>
                      <button onClick={() => run(() => api(`/api/boards/${boardId}/share-links?id=${l.id}`, { method: 'DELETE' }), 'Link revoked')} className="text-gray-500 hover:text-rose-600" aria-label="Revoke link">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            </>
          ) : (
            <p className="text-sm text-gray-500">Only the board owner can invite people or create share links.</p>
          )}

          <section>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-2">People with access{live.length ? ` · ${live.length} live now` : ''}</h3>
            <ul className="divide-y divide-gray-100 dark:divide-gray-800">
              {members.map((m) => (
                <li key={m.id} className="flex items-center gap-3 py-2">
                  <div className="relative w-8 h-8 shrink-0 rounded-full bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 grid place-items-center text-xs font-bold">
                    {(m.name || '?').slice(0, 1).toUpperCase()}
                    {liveIds.has(m.id) && <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-gray-900" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-gray-900 dark:text-gray-100 truncate">
                      {m.name}{m.id === me?.id ? ' (you)' : ''}
                      {liveIds.has(m.id) && <span className="ml-1.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">Live</span>}
                    </div>
                    {m.email && <div className="text-[11px] text-gray-500 truncate">{m.email}</div>}
                  </div>
                  {owner && m.role !== 'OWNER' && m.id !== me?.id ? (
                    <>
                      <select
                        value={m.role}
                        onChange={(e) => run(() => api(`/api/boards/${boardId}/members`, { method: 'PATCH', body: { userId: m.id, role: e.target.value } }), 'Role updated')}
                        className="rounded-md border border-gray-200 dark:border-gray-700 bg-transparent px-1.5 py-1 text-xs text-gray-900 dark:text-gray-100"
                      >
                        {ROLES.map((r) => <option key={r} value={r}>{label(r)}</option>)}
                      </select>
                      {m.source === 'board' && (
                        <button onClick={() => run(() => api(`/api/boards/${boardId}/members?userId=${m.id}`, { method: 'DELETE' }), 'Removed')} className="text-gray-400 hover:text-rose-600" aria-label="Remove">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </>
                  ) : (
                    <span className="text-xs text-gray-500">{label(m.role)}</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
