'use client';

import { useMemo, useRef, useState } from 'react';
import { MessageSquare, X, Check, RotateCcw, Trash2, Crosshair, Send, AtSign } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import Glass from './Glass';

function Body({ text, names }) {
  if (!names.length) return <>{text}</>;
  const re = new RegExp(`(@(?:${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}))`, 'g');
  return text.split(re).map((part, i) =>
    re.test(part) ? (
      <span key={i} className="font-medium lg-ink">{part}</span>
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
        <ul className="absolute bottom-full mb-2 left-0 right-0 rounded-2xl border lg-bd p-1 bg-white dark:bg-neutral-900 shadow-lg z-10 overflow-hidden">
          {options.map((m) => (
            <li key={m.id}>
              <button onMouseDown={(e) => e.preventDefault()} onClick={() => pick(m)} className="w-full text-left rounded-xl px-3 py-2 text-sm lg-hover flex items-center gap-2">
                <AtSign className="w-3 h-3 lg-soft" /> {m.name}
                <span className="ml-auto text-[10px] uppercase lg-soft">{m.role?.toLowerCase()}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-end gap-2 rounded-[22px] lg-field py-1.5 pl-4 pr-1.5">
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
          className="flex-1 resize-none bg-transparent py-1.5 text-sm outline-none lg-ink max-h-28"
        />
        <button onClick={send} disabled={!text.trim()} className="grid h-8 w-8 place-items-center rounded-full lg-on disabled:opacity-30" aria-label="Send comment">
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
    <Glass as="aside" deep className="lg-slide absolute right-4 top-[84px] bottom-4 z-30 flex w-[384px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-[26px]" aria-label="Comments">
      <header className="flex items-center gap-3 border-b lg-bd px-5 py-4">
        <MessageSquare className="w-5 h-5" />
        <h2 className="text-sm font-semibold lg-ink flex-1">Comments</h2>
        <button onClick={onClose} className="grid h-8 w-8 place-items-center rounded-full lg-hover lg-soft" aria-label="Close comments">
          <X className="w-4 h-4" />
        </button>
      </header>
      <div className="flex items-center gap-1.5 px-5 py-3 border-b lg-bd text-xs">
        {['open', 'resolved', 'all'].map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={`px-3 py-1.5 rounded-full capitalize ${filter === f ? 'lg-on' : 'lg-soft lg-hover'}`}>
            {f}
          </button>
        ))}
        {focusObjectId && (
          <button onClick={onClearFocus} className="ml-auto inline-flex items-center gap-1 px-2 py-1 rounded-full bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
            On “{objectLabel(focusObjectId)}” <X className="w-3 h-3" />
          </button>
        )}
      </div>

      <div className="lg-scroll flex-1 overflow-y-auto p-5 space-y-4">
        {!threads.length && (
          <p className="text-xs lg-soft text-center py-6">
            {focusObjectId ? 'No comments on this object yet.' : 'No comments yet. Select an object and start a thread.'}
          </p>
        )}
        {threads.map((t) => (
          <article key={t.id} className={`rounded-2xl border p-4 lg-fill ${highlightId === t.id ? 'lg-bd lg-ring' : 'lg-bd'} ${t.resolved ? 'opacity-70' : ''}`}>
            {t.objectId && (
              <button onClick={() => onFocusObject(t.objectId)} className="mb-1.5 inline-flex items-center gap-1 text-[11px] lg-soft lg-hover-ink">
                <Crosshair className="w-3 h-3" /> {objectLabel(t.objectId)}
              </button>
            )}
            {[t, ...t.replies].map((c) => (
              <div key={c.id} className="group mb-2 last:mb-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold lg-ink">{c.author?.name || 'Someone'}</span>
                  <span className="text-[10px] lg-soft">{formatDistanceToNow(new Date(c.createdAt), { addSuffix: true })}</span>
                  {(c.authorId === me?.id || role === 'OWNER') && (
                    <button onClick={() => remove(c.id)} className="ml-auto opacity-0 group-hover:opacity-100 lg-soft hover:text-rose-500" aria-label="Delete comment">
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
                <p className="text-sm lg-ink whitespace-pre-wrap break-words">
                  <Body text={c.body} names={names} />
                </p>
              </div>
            ))}
            <div className="flex items-center gap-2 mt-2">
              {(isEditor || t.authorId === me?.id) && (
                <button onClick={() => patch(t.id, { resolved: !t.resolved })} className="inline-flex items-center gap-1 text-[11px] px-3 py-1.5 rounded-full lg-fill lg-hover lg-soft">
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
        <div className="p-5 border-t lg-bd">
          <p className="text-[11px] lg-soft mb-2.5">
            {focusObjectId ? `New thread on “${objectLabel(focusObjectId)}”` : 'New board comment (select an object to pin it)'}
          </p>
          <Composer members={members} me={me} placeholder="Comment… use @ to mention" onSend={(p) => post({ ...p, objectId: focusObjectId || undefined })} autoFocus={!!focusObjectId} />
        </div>
      ) : (
        <p className="p-5 border-t lg-bd text-xs lg-soft">Viewers can read comments but not write them.</p>
      )}
    </Glass>
  );
}
