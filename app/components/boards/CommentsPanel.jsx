'use client';

import { useMemo, useRef, useState } from 'react';
import { MessageSquare, X, Check, RotateCcw, Trash2, Crosshair, Send, AtSign } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';

function Body({ text, names }) {
  if (!names.length) return <>{text}</>;
  const re = new RegExp(`(@(?:${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}))`, 'g');
  return text.split(re).map((part, i) =>
    re.test(part) ? (
      <span key={i} className="font-medium text-indigo-600 dark:text-indigo-400">{part}</span>
    ) : (
      <span key={i}>{part}</span>
    ),
  );
}

/** Text box with an @mention picker. Returns { body, mentions } on send. */
function Composer({ members, me, placeholder, onSend, autoFocus }) {
  const [text, setText] = useState('');
  const [mentions, setMentions] = useState([]);
  const [query, setQuery] = useState(null);
  const ref = useRef(null);
  const options = useMemo(() => {
    if (query == null) return [];
    const q = query.toLowerCase();
    return members.filter((m) => m.id !== me?.id && (m.name || '').toLowerCase().includes(q)).slice(0, 6);
  }, [query, members, me]);

  const onChange = (e) => {
    const v = e.target.value;
    setText(v);
    const upto = v.slice(0, e.target.selectionStart);
    const m = upto.match(/@([\w .'-]{0,30})$/);
    setQuery(m ? m[1] : null);
  };
  const pick = (m) => {
    const el = ref.current;
    const caret = el.selectionStart;
    const before = text.slice(0, caret).replace(/@([\w .'-]{0,30})$/, `@${m.name} `);
    setText(before + text.slice(caret));
    setMentions((cur) => [...new Set([...cur, m.id])]);
    setQuery(null);
    requestAnimationFrame(() => el.focus());
  };
  const send = async () => {
    const body = text.trim();
    if (!body) return;
    const used = mentions.filter((id) => {
      const m = members.find((x) => x.id === id);
      return m && body.includes(`@${m.name}`);
    });
    await onSend({ body, mentions: used });
    setText('');
    setMentions([]);
  };

  return (
    <div className="relative">
      {options.length > 0 && (
        <ul className="absolute bottom-full mb-1 left-0 right-0 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 shadow-lg z-10 overflow-hidden">
          {options.map((m) => (
            <li key={m.id}>
              <button onMouseDown={(e) => e.preventDefault()} onClick={() => pick(m)} className="w-full text-left px-3 py-1.5 text-sm hover:bg-indigo-50 dark:hover:bg-gray-800 flex items-center gap-2">
                <AtSign className="w-3 h-3 text-gray-400" /> {m.name}
                <span className="ml-auto text-[10px] uppercase text-gray-400">{m.role?.toLowerCase()}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-end gap-2 rounded-lg border border-gray-200 dark:border-gray-700 px-2 py-1.5 focus-within:ring-2 focus-within:ring-indigo-400/40">
        <textarea
          ref={ref}
          value={text}
          onChange={onChange}
          autoFocus={autoFocus}
          rows={1}
          placeholder={placeholder}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !options.length) {
              e.preventDefault();
              send();
            }
            if (e.key === 'Escape') setQuery(null);
          }}
          className="flex-1 resize-none bg-transparent text-sm outline-none text-gray-900 dark:text-gray-100 max-h-28"
        />
        <button onClick={send} disabled={!text.trim()} className="p-1.5 rounded-md bg-indigo-600 text-white disabled:opacity-30" aria-label="Send comment">
          <Send className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export default function CommentsPanel({ comments, members, me, role, focusObjectId, highlightId, objectLabel, onFocusObject, onClose, api, boardId, onChanged, onClearFocus }) {
  const [filter, setFilter] = useState('open');
  const canComment = role && role !== 'VIEWER';
  const isEditor = role === 'OWNER' || role === 'EDITOR';
  const names = useMemo(() => members.map((m) => m.name).filter(Boolean), [members]);

  const threads = useMemo(() => {
    const roots = comments.filter((c) => !c.parentId);
    const replies = new Map();
    for (const c of comments) if (c.parentId) (replies.get(c.parentId) || replies.set(c.parentId, []).get(c.parentId)).push(c);
    return roots
      .filter((t) => (focusObjectId ? t.objectId === focusObjectId : true))
      .filter((t) => (filter === 'open' ? !t.resolved : filter === 'resolved' ? t.resolved : true))
      .map((t) => ({ ...t, replies: replies.get(t.id) || [] }))
      .reverse();
  }, [comments, focusObjectId, filter]);

  const post = async (payload) => {
    await api(`/api/boards/${boardId}/comments`, { method: 'POST', body: payload });
    onChanged();
  };
  const patch = async (id, body) => {
    await api(`/api/boards/${boardId}/comments/${id}`, { method: 'PATCH', body });
    onChanged();
  };
  const remove = async (id) => {
    await api(`/api/boards/${boardId}/comments/${id}`, { method: 'DELETE' });
    onChanged();
  };

  return (
    <aside className="absolute right-3 top-16 bottom-3 z-30 w-[360px] flex flex-col rounded-2xl border border-gray-200 dark:border-gray-800 bg-white/95 dark:bg-gray-900/95 backdrop-blur shadow-2xl overflow-hidden">
      <header className="flex items-center gap-2 px-4 py-3 border-b border-gray-100 dark:border-gray-800">
        <MessageSquare className="w-4 h-4 text-amber-500" />
        <h2 className="text-sm font-semibold text-gray-900 dark:text-gray-100 flex-1">Comments</h2>
        <button onClick={onClose} className="p-1.5 rounded-md hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-500" aria-label="Close comments">
          <X className="w-4 h-4" />
        </button>
      </header>
      <div className="flex items-center gap-1 px-3 py-2 border-b border-gray-100 dark:border-gray-800 text-xs">
        {['open', 'resolved', 'all'].map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={`px-2.5 py-1 rounded-full capitalize ${filter === f ? 'bg-gray-900 text-white dark:bg-white dark:text-gray-900' : 'text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800'}`}>
            {f}
          </button>
        ))}
        {focusObjectId && (
          <button onClick={onClearFocus} className="ml-auto inline-flex items-center gap-1 px-2 py-1 rounded-full bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
            On “{objectLabel(focusObjectId)}” <X className="w-3 h-3" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {!threads.length && (
          <p className="text-xs text-gray-500 text-center py-6">
            {focusObjectId ? 'No comments on this object yet.' : 'No comments yet. Select an object and start a thread.'}
          </p>
        )}
        {threads.map((t) => (
          <article key={t.id} className={`rounded-xl border p-3 ${highlightId === t.id ? 'border-indigo-400 ring-2 ring-indigo-400/30' : 'border-gray-200 dark:border-gray-800'} ${t.resolved ? 'opacity-70' : ''}`}>
            {t.objectId && (
              <button onClick={() => onFocusObject(t.objectId)} className="mb-1.5 inline-flex items-center gap-1 text-[11px] text-gray-500 hover:text-indigo-600">
                <Crosshair className="w-3 h-3" /> {objectLabel(t.objectId)}
              </button>
            )}
            {[t, ...t.replies].map((c) => (
              <div key={c.id} className="group mb-2 last:mb-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-gray-800 dark:text-gray-200">{c.author?.name || 'Someone'}</span>
                  <span className="text-[10px] text-gray-400">{formatDistanceToNow(new Date(c.createdAt), { addSuffix: true })}</span>
                  {(c.authorId === me?.id || role === 'OWNER') && (
                    <button onClick={() => remove(c.id)} className="ml-auto opacity-0 group-hover:opacity-100 text-gray-400 hover:text-rose-500" aria-label="Delete comment">
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap break-words">
                  <Body text={c.body} names={names} />
                </p>
              </div>
            ))}
            <div className="flex items-center gap-2 mt-2">
              {(isEditor || t.authorId === me?.id) && (
                <button onClick={() => patch(t.id, { resolved: !t.resolved })} className="inline-flex items-center gap-1 text-[11px] px-2 py-1 rounded-md bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300">
                  {t.resolved ? <RotateCcw className="w-3 h-3" /> : <Check className="w-3 h-3" />} {t.resolved ? 'Reopen' : 'Resolve'}
                </button>
              )}
            </div>
            {canComment && !t.resolved && (
              <div className="mt-2">
                <Composer members={members} me={me} placeholder="Reply… use @ to mention" onSend={(p) => post({ ...p, parentId: t.id })} />
              </div>
            )}
          </article>
        ))}
      </div>

      {canComment ? (
        <div className="p-3 border-t border-gray-100 dark:border-gray-800">
          <p className="text-[11px] text-gray-500 mb-1.5">
            {focusObjectId ? `New thread on “${objectLabel(focusObjectId)}”` : 'New board comment (select an object to pin it)'}
          </p>
          <Composer members={members} me={me} placeholder="Comment… use @ to mention" onSend={(p) => post({ ...p, objectId: focusObjectId || undefined })} autoFocus={!!focusObjectId} />
        </div>
      ) : (
        <p className="p-3 border-t border-gray-100 dark:border-gray-800 text-xs text-gray-500">Viewers can read comments but not write them.</p>
      )}
    </aside>
  );
}
