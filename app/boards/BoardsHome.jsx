'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { formatDistanceToNow } from 'date-fns';
import toast from 'react-hot-toast';
import { Plus, Loader2, LayoutGrid, Users, Trash2, UserPlus, X, FolderPlus } from 'lucide-react';
import { templateList } from '@/lib/boards/templates';

async function call(path, method = 'GET', body) {
  const res = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

const ROLE_STYLE = {
  OWNER: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300',
  EDITOR: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300',
  COMMENTER: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300',
  VIEWER: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
};

function NewBoardDialog({ workspaces, defaultWs, onClose, onCreated }) {
  const [title, setTitle] = useState('');
  const [template, setTemplate] = useState('blank');
  const [ws, setWs] = useState(defaultWs);
  const [busy, setBusy] = useState(false);
  const create = async () => {
    setBusy(true);
    try {
      const { board } = await call('/api/boards', 'POST', { title, template, workspaceId: ws });
      onCreated(board);
    } catch (err) {
      toast.error(err.message);
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onMouseDown={onClose}>
      <div className="w-full max-w-xl rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <header className="flex items-center px-5 py-4 border-b border-gray-100 dark:border-gray-800">
          <h2 className="font-semibold flex-1">New board</h2>
          <button onClick={onClose} className="p-1.5 rounded-md hover:bg-gray-100 dark:hover:bg-gray-800" aria-label="Close"><X className="w-4 h-4" /></button>
        </header>
        <div className="p-5 space-y-4">
          <input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && create()}
            placeholder="Board name, e.g. Sprint 42 retro"
            className="w-full rounded-lg border border-gray-200 dark:border-gray-700 bg-transparent px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-indigo-400/40"
          />
          {workspaces.length > 1 && (
            <select value={ws} onChange={(e) => setWs(e.target.value)} className="w-full rounded-lg border border-gray-200 dark:border-gray-700 bg-transparent px-3 py-2 text-sm">
              {workspaces.filter((w) => w.role === 'OWNER' || w.role === 'EDITOR').map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          )}
          <div className="grid grid-cols-2 gap-2">
            {templateList().map((t) => (
              <button
                key={t.id}
                onClick={() => setTemplate(t.id)}
                className={`text-left rounded-xl border p-3 transition ${template === t.id ? 'border-indigo-500 ring-2 ring-indigo-500/20' : 'border-gray-200 dark:border-gray-800 hover:border-gray-300'}`}
              >
                <div className="text-sm font-medium">{t.name}</div>
                <div className="text-xs text-gray-500">{t.description}</div>
              </button>
            ))}
          </div>
          <button onClick={create} disabled={busy} className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white py-2.5 text-sm font-medium disabled:opacity-60">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />} Create board
          </button>
        </div>
      </div>
    </div>
  );
}

function WorkspaceMembers({ ws, onClose }) {
  const [members, setMembers] = useState([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('EDITOR');
  const load = useCallback(async () => {
    try {
      setMembers((await call(`/api/workspaces/${ws.id}/members`)).members);
    } catch (err) {
      toast.error(err.message);
    }
  }, [ws.id]);
  useEffect(() => {
    load();
  }, [load]);
  const add = async () => {
    try {
      await call(`/api/workspaces/${ws.id}/members`, 'POST', { email, role });
      setEmail('');
      toast.success('Member added');
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onMouseDown={onClose}>
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
        <header className="flex items-center px-5 py-4 border-b border-gray-100 dark:border-gray-800">
          <h2 className="font-semibold flex-1">{ws.name}: members</h2>
          <button onClick={onClose} className="p-1.5 rounded-md hover:bg-gray-100 dark:hover:bg-gray-800" aria-label="Close"><X className="w-4 h-4" /></button>
        </header>
        <div className="p-5 space-y-4">
          {ws.role === 'OWNER' && (
            <div className="flex gap-2">
              <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className="flex-1 min-w-0 rounded-lg border border-gray-200 dark:border-gray-700 bg-transparent px-3 py-2 text-sm" />
              <select value={role} onChange={(e) => setRole(e.target.value)} className="rounded-lg border border-gray-200 dark:border-gray-700 bg-transparent px-2 text-sm">
                {['EDITOR', 'COMMENTER', 'VIEWER'].map((r) => <option key={r} value={r}>{r.toLowerCase()}</option>)}
              </select>
              <button onClick={add} disabled={!email.trim()} className="rounded-lg bg-indigo-600 text-white px-3 text-sm disabled:opacity-50"><UserPlus className="w-4 h-4" /></button>
            </div>
          )}
          <p className="text-xs text-gray-500">Workspace members get this role on every board in the workspace.</p>
          <ul className="divide-y divide-gray-100 dark:divide-gray-800">
            {members.map((m) => (
              <li key={m.id} className="flex items-center justify-between py-2 text-sm">
                <span>{m.name || m.email}</span>
                <span className={`text-[11px] px-2 py-0.5 rounded-full ${ROLE_STYLE[m.role]}`}>{m.role.toLowerCase()}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

function LiveRow({ people }) {
  const names = people.map((p) => p.name).filter(Boolean);
  return (
    <div className="mt-3 flex items-center gap-2" title={names.join(', ')}>
      <div className="flex -space-x-1.5">
        {people.slice(0, 4).map((p) => (
          <span key={p.id} className="w-5 h-5 rounded-full grid place-items-center text-[9px] font-bold text-white ring-2 ring-white dark:ring-gray-900" style={{ background: p.color || '#6366f1' }}>
            {(p.name || '?').slice(0, 1).toUpperCase()}
          </span>
        ))}
      </div>
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
        {people.length === 1 ? `${names[0] || '1 person'} is here` : `${people.length} people here now`}
      </span>
    </div>
  );
}

export default function BoardsHome() {
  const router = useRouter();
  const { status } = useSession();
  const [data, setData] = useState(null);
  const [wsFilter, setWsFilter] = useState('all');
  const [creating, setCreating] = useState(false);
  const [membersOf, setMembersOf] = useState(null);

  const load = useCallback(async () => {
    try {
      setData(await call('/api/boards'));
    } catch (err) {
      toast.error(err.message);
    }
  }, []);

  useEffect(() => {
    if (status === 'unauthenticated') router.replace('/auth/signin?callbackUrl=/boards');
    if (status === 'authenticated') load();
  }, [status, load, router]);

  // Live presence per board, refreshed while the tab is visible.
  const [live, setLive] = useState({});
  const boardIds = useMemo(() => (data?.boards || []).map((b) => b.id).slice(0, 60).join(','), [data]);
  useEffect(() => {
    if (!boardIds) return undefined;
    let stop = false;
    const tick = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const res = await call(`/api/boards/presence?ids=${boardIds}`);
        if (!stop) setLive(res.boards || {});
      } catch {}
    };
    tick();
    const t = setInterval(tick, 15000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      stop = true;
      clearInterval(t);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [boardIds]);
  const liveCount = Object.keys(live).length;

  const boards = useMemo(() => {
    if (!data) return [];
    if (wsFilter === 'all') return data.boards;
    if (wsFilter === 'shared') return data.boards.filter((b) => b.shared);
    return data.boards.filter((b) => b.workspaceId === wsFilter);
  }, [data, wsFilter]);

  const newWorkspace = async () => {
    const name = window.prompt('Workspace name');
    if (!name?.trim()) return;
    try {
      const { workspace } = await call('/api/workspaces', 'POST', { name });
      await load();
      setWsFilter(workspace.id);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const remove = async (b) => {
    if (!window.confirm(`Delete “${b.title}” for everyone?`)) return;
    try {
      await call(`/api/boards/${b.id}`, 'DELETE');
      load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const defaultWs = wsFilter !== 'all' && wsFilter !== 'shared' ? wsFilter : data?.workspaces.find((w) => w.role === 'OWNER')?.id || data?.workspaces[0]?.id;

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-8 py-8 min-h-screen">
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-gray-200 dark:border-white/[0.07]">
        <div>
          <p className="flex items-center gap-2 text-sm font-medium text-indigo-600 dark:text-indigo-400">
            Mirro boards
            {liveCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-700 dark:text-emerald-400">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> {liveCount} board{liveCount === 1 ? '' : 's'} live
              </span>
            )}
          </p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-semibold tracking-[-0.03em] text-gray-900 dark:text-white">Whiteboards for your team</h1>
          <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-gray-500 dark:text-gray-400">
            Retros, brainstorms and system design on one shared canvas. Edits sync live, work offline, and the AI facilitator can group notes, draw diagrams and write the summary.
          </p>
        </div>
        <div className="flex gap-2 shrink-0">
          <button
            onClick={newWorkspace}
            disabled={!data}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-lg text-sm font-medium text-gray-700 dark:text-gray-300 bg-white dark:bg-white/[0.04] border border-gray-300 dark:border-white/10 hover:bg-gray-50 dark:hover:bg-white/[0.08] transition-colors disabled:opacity-60"
          >
            <FolderPlus className="w-4 h-4" /> New workspace
          </button>
          <button
            onClick={() => setCreating(true)}
            disabled={!data}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-lg text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-500 transition-colors disabled:opacity-60 shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_1px_2px_rgba(0,0,0,0.2)]"
          >
            <Plus className="w-4 h-4" /> New board
          </button>
        </div>
      </header>

      <div className="mt-8 flex flex-col lg:flex-row gap-6">
        <nav className="lg:w-60 shrink-0 space-y-1">
          <button onClick={() => setWsFilter('all')} className={`w-full flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${wsFilter === 'all' ? 'bg-gray-100 text-gray-900 font-medium dark:bg-white/[0.08] dark:text-white' : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-white/[0.05]'}`}>
            <LayoutGrid className="w-4 h-4" /> All boards
          </button>
          <button onClick={() => setWsFilter('shared')} className={`w-full flex items-center gap-2 rounded-lg px-3 py-2 text-sm ${wsFilter === 'shared' ? 'bg-gray-100 text-gray-900 font-medium dark:bg-white/[0.08] dark:text-white' : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-white/[0.05]'}`}>
            <Users className="w-4 h-4" /> Shared with me
          </button>
          <div className="pt-4 pb-1 px-3 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-gray-400">
            Workspaces
            <button onClick={newWorkspace} className="hover:text-indigo-600" aria-label="New workspace"><FolderPlus className="w-3.5 h-3.5" /></button>
          </div>
          {data?.workspaces.map((w) => (
            <div key={w.id} className={`group flex items-center rounded-lg ${wsFilter === w.id ? 'bg-gray-100 dark:bg-white/[0.08]' : 'hover:bg-gray-100 dark:hover:bg-white/[0.05]'}`}>
              <button onClick={() => setWsFilter(w.id)} className="flex-1 text-left px-3 py-2 text-sm truncate">{w.name}</button>
              <button onClick={() => setMembersOf(w)} className="px-2 text-gray-400 hover:text-indigo-600" title="Members" aria-label="Workspace members"><Users className="w-3.5 h-3.5" /></button>
            </div>
          ))}
        </nav>

        <section className="flex-1">
          {!data ? (
            <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
              {[0, 1, 2].map((i) => <div key={i} className="h-40 rounded-2xl bg-gray-100 dark:bg-gray-800 animate-pulse" />)}
            </div>
          ) : boards.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-gray-300 dark:border-gray-700 p-10 text-center">
              <p className="text-gray-500">No boards here yet.</p>
              <button onClick={() => setCreating(true)} className="mt-3 inline-flex items-center gap-2 rounded-lg bg-indigo-600 text-white px-4 py-2 text-sm"><Plus className="w-4 h-4" /> Create one</button>
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
              {boards.map((b) => (
                <div key={b.id} className="group relative rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-white/[0.02] dark:border-white/[0.07] hover:border-gray-300 dark:hover:border-white/15 transition-colors overflow-hidden">
                  <Link href={`/boards/${b.id}`} className="block">
                    <div className="h-24 bg-gray-50 dark:bg-white/[0.02] border-b border-gray-100 dark:border-white/[0.05] relative" style={{ backgroundImage: 'radial-gradient(circle at 1px 1px, #cbd5e1 1px, transparent 0)', backgroundSize: '16px 16px' }}>
                      <div className="absolute left-5 top-5 w-10 h-10 bg-amber-200 rotate-[-4deg] shadow" />
                      <div className="absolute left-14 top-9 w-10 h-10 bg-pink-200 rotate-[3deg] shadow" />
                      <div className="absolute right-6 top-6 w-16 h-9 rounded-md border-2 border-slate-500 bg-white" />
                    </div>
                    <div className="p-4">
                      <div className="flex items-center gap-2">
                        <h3 className="font-semibold truncate flex-1">{b.title}</h3>
                        {b.role && <span className={`text-[10px] px-2 py-0.5 rounded-full ${ROLE_STYLE[b.role]}`}>{b.role.toLowerCase()}</span>}
                      </div>
                      <p className="mt-1 text-xs text-gray-500 truncate">
                        {b.workspaceName} · {b.objectCount} objects · {formatDistanceToNow(new Date(b.lastActiveAt), { addSuffix: true })}
                      </p>
                      {live[b.id]?.length > 0 && <LiveRow people={live[b.id]} />}
                    </div>
                  </Link>
                  {b.role === 'OWNER' && (
                    <button onClick={() => remove(b)} className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 p-1.5 rounded-md bg-white/90 text-gray-500 hover:text-rose-600" aria-label="Delete board">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {creating && data && (
        <NewBoardDialog workspaces={data.workspaces} defaultWs={defaultWs} onClose={() => setCreating(false)} onCreated={(b) => router.push(`/boards/${b.id}`)} />
      )}
      {membersOf && <WorkspaceMembers ws={membersOf} onClose={() => setMembersOf(null)} />}
    </div>
  );
}
