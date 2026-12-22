'use client';

import { useCallback, useEffect, useState } from 'react';
import { X, Link2, Copy, Trash2, Loader2, Users, Send, Check, Mail } from 'lucide-react';
import toast from 'react-hot-toast';
import Glass from './Glass';
import OnlineInvite from './OnlineInvite';

const ROLES = ['EDITOR', 'COMMENTER', 'VIEWER'];
const label = (r) => r.charAt(0) + r.slice(1).toLowerCase();

export default function ShareDialog({ api, boardId, role, me, live = [], socket, onClose }) {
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
    <div className="fixed inset-0 z-50 grid place-items-center lg-scrim p-5" onMouseDown={onClose}>
      <Glass lens deep role="dialog" aria-modal="true" aria-label="Share board" className="lg-pop w-full max-w-xl rounded-[30px]" onMouseDown={(e) => e.stopPropagation()}>
        <header className="flex items-center gap-3 px-7 pt-6 pb-5 border-b lg-bd">
          <Users className="w-5 h-5" />
          <h2 className="text-lg font-semibold tracking-tight lg-ink flex-1">Share board</h2>
          <button onClick={onClose} className="grid h-8 w-8 place-items-center rounded-full lg-hover lg-soft" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </header>

        <div className="lg-scroll px-7 py-6 space-y-8 max-h-[70vh] overflow-y-auto">
          <OnlineInvite socket={socket} owner={owner} roles={ROLES} label={label} onAdded={load} />
          {owner ? (
            <>
              <section>
                <h3 className="text-sm font-semibold lg-ink mb-3">Invite by email</h3>
                <div className="flex gap-3">
                  <input
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && emails.length && !busy && invite()}
                    placeholder="name@company.com, another@team.com"
                    className="flex-1 min-w-0 rounded-xl lg-field px-4 py-2.5 text-sm"
                  />
                  <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)} className="lg-field lg-select rounded-xl py-2.5 pl-4 pr-9 text-sm">
                    {ROLES.map((r) => <option key={r} value={r}>{label(r)}</option>)}
                  </select>
                </div>
                {emails.length > 0 && (
                  <textarea
                    value={message}
                    onChange={(e) => setMessage(e.target.value.slice(0, 500))}
                    rows={2}
                    placeholder="Add a message (optional)"
                    className="mt-3 w-full resize-none rounded-xl lg-field px-4 py-3 text-sm"
                  />
                )}
                <div className="mt-4 flex items-center gap-5">
                  <p className="flex-1 text-xs leading-relaxed lg-soft">People without a BroCode account get a link that works after they sign up.</p>
                  <button
                    disabled={busy || !emails.length}
                    onClick={invite}
                    className="inline-flex items-center shrink-0 gap-2 rounded-full lg-on px-5 py-2.5 text-sm font-medium disabled:opacity-50"
                  >
                    {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                    {emails.length > 1 ? `Send ${emails.length} invites` : 'Send invite'}
                  </button>
                </div>
                {sent && (
                  <ul className="mt-4 space-y-2" data-testid="invite-results">
                    {sent.results.map((r) => (
                      <li key={r.email} className="flex items-center gap-3 rounded-xl lg-fill px-4 py-3 text-xs">
                        {r.emailed ? <Mail className="w-3.5 h-3.5 text-emerald-600" /> : <Check className="w-3.5 h-3.5 lg-soft" />}
                        <span className="truncate lg-ink flex-1">{r.email}</span>
                        <span className="lg-soft">
                          {r.status === 'added' ? 'Added' : 'Invited'}{r.emailed ? ' · email sent' : ''}
                        </span>
                        {r.link && (
                          <button onClick={() => copy(r.link)} className="lg-ink lg-hover-ink font-medium">Copy link</button>
                        )}
                      </li>
                    ))}
                    {sent.invalid?.length > 0 && <li className="text-xs text-rose-600 dark:text-rose-300">Skipped (not an email): {sent.invalid.join(', ')}</li>}
                  </ul>
                )}
              </section>

              <section>
                <h3 className="text-sm font-semibold lg-ink mb-3">Share links</h3>
                <div className="flex gap-3 mb-3">
                  <select value={linkRole} onChange={(e) => setLinkRole(e.target.value)} className="lg-field lg-select rounded-xl py-2.5 pl-4 pr-9 text-sm flex-1 min-w-0">
                    {ROLES.map((r) => <option key={r} value={r}>Anyone with the link can {r === 'EDITOR' ? 'edit' : r === 'COMMENTER' ? 'comment' : 'view'}</option>)}
                  </select>
                  <button
                    disabled={busy}
                    onClick={() => run(async () => copy((await api(`/api/boards/${boardId}/share-links`, { method: 'POST', body: { role: linkRole } })).link.url))}
                    className="inline-flex items-center shrink-0 gap-2 rounded-xl border lg-bd lg-fill lg-hover px-4 text-sm font-medium lg-ink"
                  >
                    <Link2 className="w-4 h-4" /> Create link
                  </button>
                </div>
                <ul className="space-y-2">
                  {links.map((l) => (
                    <li key={l.id} className="flex items-center gap-3 rounded-xl lg-fill px-4 py-3 text-xs">
                      <span className="font-medium lg-ink">{label(l.role)}</span>
                      <span className="truncate lg-soft flex-1">{l.url}</span>
                      <span className="lg-soft">{l.uses} joined</span>
                      <button onClick={() => copy(l.url)} className="lg-soft lg-hover-ink" aria-label="Copy link"><Copy className="w-3.5 h-3.5" /></button>
                      <button onClick={() => run(() => api(`/api/boards/${boardId}/share-links?id=${l.id}`, { method: 'DELETE' }), 'Link revoked')} className="lg-soft hover:text-rose-600" aria-label="Revoke link">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            </>
          ) : (
            null
          )}

          <section>
            <h3 className="text-sm font-semibold lg-ink mb-3">People with access{live.length ? ` · ${live.length} live now` : ''}</h3>
            <ul className=" lg-divide">
              {members.map((m) => (
                <li key={m.id} className="flex items-center gap-4 py-3.5">
                  <div className="relative w-10 h-10 shrink-0 rounded-full lg-line lg-ink grid place-items-center text-sm font-semibold">
                    {(m.name || '?').slice(0, 1).toUpperCase()}
                    {liveIds.has(m.id) && <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-neutral-900" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm lg-ink truncate">
                      {m.name}{m.id === me?.id ? ' (you)' : ''}
                      {liveIds.has(m.id) && <span className="ml-1.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">Live</span>}
                    </div>
                    {m.email && <div className="mt-0.5 text-xs lg-soft truncate">{m.email}</div>}
                  </div>
                  {owner && m.role !== 'OWNER' && m.id !== me?.id ? (
                    <>
                      <select
                        value={m.role}
                        onChange={(e) => run(() => api(`/api/boards/${boardId}/members`, { method: 'PATCH', body: { userId: m.id, role: e.target.value } }), 'Role updated')}
                        className="lg-field lg-select rounded-full py-1.5 pl-3.5 pr-8 text-xs"
                      >
                        {ROLES.map((r) => <option key={r} value={r}>{label(r)}</option>)}
                      </select>
                      {m.source === 'board' && (
                        <button onClick={() => run(() => api(`/api/boards/${boardId}/members?userId=${m.id}`, { method: 'DELETE' }), 'Removed')} className="lg-soft hover:text-rose-600" aria-label="Remove">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </>
                  ) : (
                    <span className="text-xs lg-soft">{label(m.role)}</span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </div>
      </Glass>
    </div>
  );
}
