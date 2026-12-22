'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { formatDistanceToNow } from 'date-fns';
import toast from 'react-hot-toast';
import { Plus, Loader2, LayoutGrid, Users, Trash2, UserPlus, X, FolderPlus } from 'lucide-react';
import { templateList } from '@/lib/boards/templates';
import Glass from '@/app/components/boards/Glass';
import BoardThumb from '@/app/components/boards/BoardThumb';
import BoardsHero from '@/app/components/boards/landing/BoardsHero';

async function call(path, method = 'GET', body) {
  const res = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

const ROLE_STYLE = {
  OWNER: 'lg-on',
  EDITOR: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300',
  COMMENTER: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300',
  VIEWER: 'lg-fill lg-soft',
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
    <div className="fixed inset-0 z-50 grid place-items-center lg-scrim p-5" onMouseDown={onClose}>
      <Glass lens deep role="dialog" aria-modal="true" aria-label="New board" className="lg-pop w-full max-w-xl rounded-[30px]" onMouseDown={(e) => e.stopPropagation()}>
        <header className="flex items-center px-7 pt-6 pb-5 border-b lg-bd">
          <h2 className="flex-1 text-lg font-semibold tracking-tight">New board</h2>
          <button onClick={onClose} className="grid h-8 w-8 place-items-center rounded-full lg-hover" aria-label="Close"><X className="w-4 h-4" /></button>
        </header>
        <div className="lg-scroll max-h-[75vh] space-y-5 overflow-y-auto px-7 py-6">
          <input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && create()}
            placeholder="Board name, e.g. Sprint 42 retro"
            className="w-full rounded-xl lg-field px-4 py-3 text-sm"
          />
          {workspaces.length > 1 && (
            <select value={ws} onChange={(e) => setWs(e.target.value)} className="w-full rounded-xl lg-field lg-select py-3 pl-4 pr-9 text-sm">
              {workspaces.filter((w) => w.role === 'OWNER' || w.role === 'EDITOR').map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          )}
          <div className="grid grid-cols-2 gap-3">
            {templateList().map((t) => (
              <button
                key={t.id}
                onClick={() => setTemplate(t.id)}
                className={`text-left rounded-2xl border lg-bd p-4 ${template === t.id ? 'lg-fill lg-ring' : 'lg-hover'}`}
              >
                <div className="text-sm font-medium">{t.name}</div>
                <div className="mt-1 text-xs lg-soft">{t.description}</div>
              </button>
            ))}
          </div>
          <button onClick={create} disabled={busy} className="w-full inline-flex items-center justify-center gap-2 rounded-full lg-on py-3 text-sm font-medium disabled:opacity-60">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />} Create board
          </button>
        </div>
      </Glass>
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
    <div className="fixed inset-0 z-50 grid place-items-center lg-scrim p-5" onMouseDown={onClose}>
      <Glass lens deep role="dialog" aria-modal="true" aria-label="Workspace members" className="lg-pop w-full max-w-md rounded-[30px]" onMouseDown={(e) => e.stopPropagation()}>
        <header className="flex items-center px-7 pt-6 pb-5 border-b lg-bd">
          <h2 className="flex-1 text-lg font-semibold tracking-tight">{ws.name}: members</h2>
          <button onClick={onClose} className="grid h-8 w-8 place-items-center rounded-full lg-hover" aria-label="Close"><X className="w-4 h-4" /></button>
        </header>
        <div className="lg-scroll max-h-[75vh] space-y-5 overflow-y-auto px-7 py-6">
          {ws.role === 'OWNER' && (
            <div className="flex gap-3">
              <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" className="flex-1 min-w-0 rounded-xl lg-field px-4 py-2.5 text-sm" />
              <select value={role} onChange={(e) => setRole(e.target.value)} className="rounded-xl lg-field lg-select py-2.5 pl-4 pr-9 text-sm">
                {['EDITOR', 'COMMENTER', 'VIEWER'].map((r) => <option key={r} value={r}>{r.toLowerCase()}</option>)}
              </select>
              <button onClick={add} disabled={!email.trim()} aria-label="Add member" className="rounded-xl lg-on px-4 text-sm disabled:opacity-50"><UserPlus className="w-4 h-4" /></button>
            </div>
          )}
          <p className="text-xs lg-soft">Workspace members get this role on every board in the workspace.</p>
          <ul className="lg-divide">
            {members.map((m) => (
              <li key={m.id} className="flex items-center justify-between py-3 text-sm">
                <span>{m.name || m.email}</span>
                <span className={`text-[11px] px-2 py-0.5 rounded-full ${ROLE_STYLE[m.role]}`}>{m.role.toLowerCase()}</span>
              </li>
            ))}
          </ul>
        </div>
      </Glass>
    </div>
  );
}

function DeleteDialog({ board, onClose, onDeleted }) {
  const [busy, setBusy] = useState(false);
  const cancelRef = useRef(null);
  useEffect(() => {
    cancelRef.current?.focus();
    const esc = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  const remove = async () => {
    setBusy(true);
    try {
      await call(`/api/boards/${board.id}`, 'DELETE');
      toast.success('Board deleted');
      onDeleted();
    } catch (err) {
      toast.error(err.message);
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center lg-scrim p-5" onMouseDown={onClose}>
      <Glass lens deep role="alertdialog" aria-modal="true" aria-labelledby="delete-title" aria-describedby="delete-text" className="lg-pop w-full max-w-sm rounded-[30px] p-7" onMouseDown={(e) => e.stopPropagation()}>
        <h2 id="delete-title" className="text-lg font-semibold tracking-tight [overflow-wrap:anywhere]">Delete “{board.title}”?</h2>
        <p id="delete-text" className="mt-2 text-sm leading-relaxed lg-soft">It will be removed for everyone who can open it.</p>
        <div className="mt-6 flex justify-end gap-3">
          <button ref={cancelRef} onClick={onClose} className="h-10 rounded-full px-5 text-sm font-medium lq-btn lq-soft">Cancel</button>
          <button onClick={remove} disabled={busy} className="inline-flex h-10 items-center gap-2 rounded-full px-5 text-sm font-medium lq-btn [--lq-bg:rgba(200,30,45,0.92)]">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} Delete board
          </button>
        </div>
      </Glass>
    </div>
  );
}

function LiveRow({ people }) {
  const names = people.map((p) => p.name).filter(Boolean);
  return (
    <div className="mt-3 flex items-center gap-2" title={names.join(', ')}>
      <div className="flex -space-x-1.5">
        {people.slice(0, 4).map((p) => (
          <span key={p.id} className="w-5 h-5 rounded-full grid place-items-center text-[9px] font-bold text-white ring-2 ring-white dark:ring-neutral-900" style={{ background: p.color || '#525252' }}>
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
  const [deleting, setDeleting] = useState(null);
  const listRef = useRef(null);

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

  const defaultWs = wsFilter !== 'all' && wsFilter !== 'shared' ? wsFilter : data?.workspaces.find((w) => w.role === 'OWNER')?.id || data?.workspaces[0]?.id;

  const closeDelete = useCallback(() => setDeleting(null), []);
  const quickCreate = async (title) => {
    try {
      const { board } = await call('/api/boards', 'POST', { title, workspaceId: defaultWs });
      router.push(`/boards/${board.id}`);
      return true;
    } catch (err) {
      toast.error(err.message);
      return false;
    }
  };

  return (
    <div className="lg-ui max-w-7xl mx-auto px-4 md:px-8 py-8 min-h-screen overflow-x-clip">
      <BoardsHero
        ready={!!data}
        boardCount={data?.boards.length || 0}
        liveCount={liveCount}
        onCreate={quickCreate}
        onTemplates={() => setCreating(true)}
        onBrowse={() => listRef.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })}
      />

      <header ref={listRef} className="relative mt-16 scroll-mt-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b lg-bd">
        <div>
          <h2 className="flex items-center gap-3 text-2xl sm:text-3xl font-semibold tracking-[-0.03em] lg-ink">
            Your boards
            {liveCount > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 dark:bg-emerald-500/10 px-3 py-1 text-xs font-medium tracking-normal text-emerald-700 dark:text-emerald-400">
                <span className="w-2 h-2 rounded-full bg-emerald-500" /> {liveCount} live now
              </span>
            )}
          </h2>
        </div>
        <div className="flex gap-2 shrink-0">
          <button
            onClick={newWorkspace}
            disabled={!data}
            className="inline-flex items-center gap-1.5 h-10 px-5 rounded-full text-sm font-medium lg-ink border lg-bd lg-hover disabled:opacity-60"
          >
            <FolderPlus className="w-4 h-4" /> New workspace
          </button>
          <button
            onClick={() => setCreating(true)}
            disabled={!data}
            className="inline-flex items-center gap-1.5 h-10 px-5 rounded-full text-sm font-medium lg-on disabled:opacity-60"
          >
            <Plus className="w-4 h-4" /> New board
          </button>
        </div>
      </header>

      <div className="relative mt-8 flex flex-col lg:flex-row gap-6">
        <nav className="lg:w-60 shrink-0 space-y-1">
          <button onClick={() => setWsFilter('all')} className={`w-full flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm ${wsFilter === 'all' ? 'lg-fill lg-ink font-medium' : 'lg-soft lg-hover'}`}>
            <LayoutGrid className="w-4 h-4" /> All boards
          </button>
          <button onClick={() => setWsFilter('shared')} className={`w-full flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm ${wsFilter === 'shared' ? 'lg-fill lg-ink font-medium' : 'lg-soft lg-hover'}`}>
            <Users className="w-4 h-4" /> Shared with me
          </button>
          <div className="pt-4 pb-1 px-3 flex items-center justify-between text-xs font-semibold lg-soft">
            Workspaces
            <button onClick={newWorkspace} className="lg-hover-ink" aria-label="New workspace"><FolderPlus className="w-3.5 h-3.5" /></button>
          </div>
          {data?.workspaces.map((w) => (
            <div key={w.id} className={`group flex items-center rounded-lg ${wsFilter === w.id ? 'lg-fill' : 'lg-hover'}`}>
              <button onClick={() => setWsFilter(w.id)} className="flex-1 text-left px-3 py-2 text-sm truncate">{w.name}</button>
              <button onClick={() => setMembersOf(w)} className="px-2 lg-soft lg-hover-ink" title="Members" aria-label="Workspace members"><Users className="w-3.5 h-3.5" /></button>
            </div>
          ))}
        </nav>

        <section className="flex-1">
          {!data ? (
            <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-6">
              {[0, 1, 2].map((i) => <div key={i} className="h-64 rounded-[24px] lg-fill animate-pulse" />)}
            </div>
          ) : boards.length === 0 ? (
            <div className="rounded-2xl border border-dashed lg-bd p-10 text-center">
              <p className="lg-soft">No boards here yet.</p>
              <button onClick={() => setCreating(true)} className="mt-3 inline-flex items-center gap-2 rounded-full lg-on px-5 py-2.5 text-sm font-medium"><Plus className="w-4 h-4" /> Create one</button>
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-6">
              {boards.map((b) => (
                <article key={b.id} className="group relative overflow-hidden rounded-[24px] border border-black/10 bg-white transition-[transform,box-shadow] duration-300 hover:-translate-y-1 hover:shadow-[0_24px_50px_-24px_rgba(0,0,0,0.45)] motion-reduce:transform-none dark:border-white/[0.12] dark:bg-[#17171a]">
                  <Link href={`/boards/${b.id}`} className="block rounded-[24px]">
                    <BoardThumb id={b.id} version={b.lastActiveAt} className="aspect-[16/10] border-b border-black/10 dark:border-white/10" />
                    <div className="p-5">
                      <div className="flex items-center gap-2">
                        <h3 className="flex-1 truncate font-semibold lg-ink">{b.title}</h3>
                        {b.role && <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${ROLE_STYLE[b.role]}`}>{b.role.toLowerCase()}</span>}
                      </div>
                      <p className="mt-1.5 truncate text-xs lg-soft">
                        {b.workspaceName} · {b.objectCount} {b.objectCount === 1 ? 'object' : 'objects'} · {formatDistanceToNow(new Date(b.lastActiveAt), { addSuffix: true })}
                      </p>
                      {live[b.id]?.length > 0 && <LiveRow people={live[b.id]} />}
                    </div>
                  </Link>
                  {b.role === 'OWNER' && (
                    <button
                      onClick={() => setDeleting(b)}
                      className="absolute right-3 top-3 grid h-10 w-10 place-items-center rounded-full lq-btn [--lq-bg:rgba(24,24,27,0.8)] hover:[--lq-bg:rgba(200,30,45,0.95)]"
                      title="Delete board"
                      aria-label={`Delete ${b.title}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      </div>

      {creating && data && (
        <NewBoardDialog workspaces={data.workspaces} defaultWs={defaultWs} onClose={() => setCreating(false)} onCreated={(b) => router.push(`/boards/${b.id}`)} />
      )}
      {deleting && (
        <DeleteDialog
          board={deleting}
          onClose={closeDelete}
          onDeleted={() => {
            setDeleting(null);
            load();
          }}
        />
      )}
      {membersOf && <WorkspaceMembers ws={membersOf} onClose={() => setMembersOf(null)} />}
    </div>
  );
}
