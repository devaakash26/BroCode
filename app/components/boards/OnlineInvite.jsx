'use client';

import { useCallback, useEffect, useState } from 'react';
import { BellRing, Check, Loader2, Search } from 'lucide-react';
import toast from 'react-hot-toast';

const REFRESH_MS = 10_000;
const COOLDOWN_MS = 10_000; // the server's limit per person
const ERRORS = { forbidden: 'You no longer have access to this board', not_joined: 'Live sync is still connecting, try again in a moment' };

/** People who are online now: one click sends them a pop-up to join this board. */
export default function OnlineInvite({ socket, owner, roles, label, onAdded }) {
  const [users, setUsers] = useState(null); // null while loading
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [role, setRole] = useState('EDITOR');
  const [state, setState] = useState({}); // userId → 'sending' | 'sent'

  const load = useCallback(() => {
    if (!socket?.connected) return setFailed(true);
    socket.timeout(8000).emit('board:online', {}, (err, res) => {
      setFailed(!!err || !res?.ok);
      if (res?.ok) setUsers(res.users);
    });
    return undefined;
  }, [socket]);
  useEffect(() => {
    load();
    const t = setInterval(load, REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  const mark = (id, v) => setState((s) => ({ ...s, [id]: v }));
  const invite = (u) => {
    mark(u.id, 'sending');
    socket.timeout(10_000).emit('board:invite', { userIds: [u.id], role }, (err, res) => {
      if (err || !res?.sent?.includes(u.id)) {
        mark(u.id, null);
        toast.error(ERRORS[res?.error] || (res?.throttled?.length ? `You just invited ${u.name}. Give it a few seconds.` : `Couldn't invite ${u.name}`));
        return;
      }
      mark(u.id, 'sent');
      setTimeout(() => mark(u.id, null), COOLDOWN_MS);
      toast.success(`${u.name} got your invite`);
      if (res.added.length) {
        load();
        onAdded();
      }
    });
  };

  const q = query.trim().toLowerCase();
  const list = (users || []).filter((u) => !q || u.name.toLowerCase().includes(q));

  return (
    <section data-testid="online-invite">
      <h3 className="mb-1 text-sm font-semibold lg-ink">Invite someone online</h3>
      <p className="mb-3 text-xs lg-soft">
        {owner ? 'They get a pop-up right away and can join in one click.' : 'Ring people who already have access. Only the owner can add new people.'}
      </p>
      {users?.length > 0 && (
        <div className="flex gap-3">
          <label className="lg-field flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-4">
            <Search className="h-4 w-4 shrink-0 lg-soft" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search people online" aria-label="Search people online" className="min-w-0 flex-1 bg-transparent py-2.5 text-sm" />
          </label>
          {owner && (
            <select value={role} onChange={(e) => setRole(e.target.value)} aria-label="Role for new people" className="lg-field lg-select rounded-xl py-2.5 pl-4 pr-9 text-sm">
              {roles.map((r) => <option key={r} value={r}>{label(r)}</option>)}
            </select>
          )}
        </div>
      )}
      {!list.length ? (
        <p className="rounded-xl lg-fill px-4 py-3 text-xs lg-soft">
          {failed ? "Can't see who is online: live sync isn't connected." : !users ? 'Looking for people online…' : q ? 'Nobody online matches that name.' : 'Nobody else is online right now.'}
        </p>
      ) : (
        <ul className="lg-scroll mt-2 max-h-56 overflow-y-auto">
          {list.map((u) => (
            <li key={u.id} className="flex items-center gap-4 py-2">
              <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full lg-line text-sm font-semibold lg-ink">
                {u.name.slice(0, 1).toUpperCase()}
                <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-neutral-900" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm lg-ink">{u.name}</span>
                <span className="block text-xs lg-soft">{u.role ? label(u.role) : 'Not on this board yet'}</span>
              </span>
              <button type="button" onClick={() => invite(u)} disabled={!!state[u.id]} aria-label={`Invite ${u.name}`} className="inline-flex items-center gap-1.5 rounded-full lg-on px-4 py-2 text-xs font-medium disabled:opacity-60">
                {state[u.id] === 'sending' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : state[u.id] ? <Check className="h-3.5 w-3.5" /> : <BellRing className="h-3.5 w-3.5" />}
                {state[u.id] === 'sent' ? 'Invited' : 'Invite'}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
