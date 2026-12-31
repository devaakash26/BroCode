"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as Y from "yjs";

// Transaction origins. The UndoManager tracks LOCAL (my edits) and MyAiEdit
// (AI results I asked for), never REMOTE, so undo is per user.
export const LOCAL = { local: true };
export const REMOTE = { remote: true };
export const CACHE = { cache: true };
export class MyAiEdit {
  constructor(jobId) {
    this.ai = jobId;
  }
}

const SEND_MS = 40;
const CACHE_MS = 1500;
const MAX_CACHE_BYTES = 3_000_000;
const JOIN_TIMEOUT_MS = 12_000;
// Under the sync server's ROLE_TRUST_MS (2 min), with room for clock skew.
const TOKEN_FRESH_MS = 90_000;
const UNREACHABLE_MS = 45_000; // a sleeping server has normally answered by now
const REJECTED_RETRY_MAX_MS = 15_000;

const b64 = {
  enc(u8) {
    let s = "";
    for (let i = 0; i < u8.length; i += 0x8000)
      s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  },
  dec(str) {
    const bin = atob(str);
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  },
};
export { b64 };

function socketUrl() {
  return process.env.NEXT_PUBLIC_SOCKET_URL || window.location.origin;
}

/**
 * Joins a board over socket.io and keeps a local Y.Doc in sync.
 *
 * Opening: the saved board comes over plain HTTP together with the access
 * check, so it can be seen and edited at once. The live connection is set up
 * in the background: the sync server may be asleep and take a while to answer.
 *
 * Offline: edits keep landing in the local doc (and a localStorage copy, so a
 * reload doesn't lose them). On (re)connect the server sends its full state;
 * we merge it and send back only what the server is missing — computed from
 * the server's state vector — so offline edits from both sides merge cleanly.
 */
export default function useBoardSync({ boardId, token }) {
  const [doc] = useState(() => new Y.Doc());
  const [status, setStatus] = useState("loading"); // loading | connecting | waking | unreachable | synced | offline | degraded | misconfigured | error
  const [error, setError] = useState(null);
  const [info, setInfo] = useState(null); // { board, role, me }
  const [peers, setPeers] = useState([]);
  const [socket, setSocket] = useState(null);
  const [stored, setStored] = useState(true); // false while the server can't save to its database
  const socketRef = useRef(null);
  const joinedRef = useRef(false);
  const roleRef = useRef(null);
  const listeners = useRef({
    cursor: new Set(),
    event: new Set(),
    ai: new Set(),
    peerLeft: new Set(),
  });
  const cursors = useRef(new Map()); // peerId → { x, y, sel, at }

  const api = useCallback(
    async (path, { method = "GET", body } = {}) => {
      const headers = { "Content-Type": "application/json" };
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(path, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
        cache: "no-store",
      });
      let data = {};
      try {
        data = await res.json();
      } catch {}
      if (!res.ok) {
        const err = new Error(data.error || `Request failed (${res.status})`);
        err.status = res.status;
        throw err;
      }
      return data;
    },
    [token],
  );

  const on = useCallback((kind, fn) => {
    listeners.current[kind].add(fn);
    return () => listeners.current[kind].delete(fn);
  }, []);
  const emit = (kind, payload) =>
    listeners.current[kind].forEach((fn) => fn(payload));

  useEffect(() => {
    let cancelled = false;
    let socket = null;
    let sendTimer = null;
    let cacheTimer = null;
    let queue = [];
    let cacheKey = null;
    let everJoined = false;
    let failedOnce = false;
    let slowTimer = null;
    let unreachableTimer = null;
    let unreachable = false;
    let retryTimer = null;
    let syncToken = null;
    let tokenAt = 0;
    let tokenRenewed = false; // renewed since the server last accepted us
    let rejections = 0;
    let seeded = false; // we have the saved board, so joining needn't wait for the server to load it

    // The board itself can't be opened: no access, deleted, or signed out.
    const fail = (err) => {
      if (cancelled) return;
      if (err.status === 401 && !token) {
        window.location.href = `/auth/signin?callbackUrl=${encodeURIComponent(window.location.pathname + window.location.search)}`;
        return;
      }
      setError(
        err.status === 404
          ? "not_found"
          : err.status === 401 || err.status === 403
            ? "forbidden"
            : err.message,
      );
      setStatus("error");
    };

    // socket.io doesn't retry after the server itself turned us away, so we do.
    const retryRejected = (nextStatus) => {
      setStatus(nextStatus);
      const delay = Math.min(1000 * 2 ** rejections++, REJECTED_RETRY_MAX_MS);
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => !socket.connected && socket.connect(), delay);
    };

    // Tokens last 12 hours, so a tab left open needs a new one to reconnect.
    // If a brand new token is refused too, the servers don't share a secret.
    const renewToken = async () => {
      if (tokenRenewed) return retryRejected("misconfigured");
      tokenRenewed = true;
      try {
        syncToken = (await api(`/api/boards/${boardId}`)).syncToken;
        tokenAt = Date.now();
        if (!cancelled) socket.connect();
      } catch (err) {
        if (cancelled) return;
        if ([401, 403, 404].includes(err.status)) return fail(err);
        tokenRenewed = false; // the request failed, not the token
        retryRejected("offline");
      }
    };

    const flush = () => {
      sendTimer = null;
      if (!queue.length || !socket?.connected || !joinedRef.current) return;
      if (!["OWNER", "EDITOR"].includes(roleRef.current)) {
        queue = [];
        return;
      }
      const update = queue.length === 1 ? queue[0] : Y.mergeUpdates(queue);
      queue = [];
      socket.emit("board:update", update, (res) => {
        if (res?.error === "read_only") setError("read_only");
      });
    };

    const saveCache = () => {
      cacheTimer = null;
      if (!cacheKey) return;
      try {
        const state = Y.encodeStateAsUpdate(doc);
        if (state.byteLength < MAX_CACHE_BYTES)
          localStorage.setItem(cacheKey, b64.enc(state));
      } catch {}
    };

    const onDocUpdate = (update, origin) => {
      if (!cacheTimer) cacheTimer = setTimeout(saveCache, CACHE_MS);
      if (
        origin === REMOTE ||
        origin === CACHE ||
        origin instanceof MyAiEdit ||
        origin?.fromServer
      )
        return;
      queue.push(update);
      if (!sendTimer) sendTimer = setTimeout(flush, SEND_MS);
    };
    doc.on("update", onDocUpdate);

    (async () => {
      // Start these now rather than after the board request: any request wakes a
      // sleeping sync server, and the socket client is a separate chunk.
      const awake = fetch(`${socketUrl()}/health`, {
        mode: "no-cors",
        cache: "no-store",
      }).catch(() => {});
      const ioModule = import("socket.io-client");
      ioModule.catch(() => {});
      let meta;
      try {
        meta = await api(`/api/boards/${boardId}?state=1`);
      } catch (err) {
        return fail(err);
      }
      if (cancelled) return;
      syncToken = meta.syncToken;
      tokenAt = Date.now();
      roleRef.current = meta.role;
      setInfo({ board: meta.board, role: meta.role, me: meta.me });

      cacheKey = `mirro:board:${boardId}:${meta.me.id}`;
      try {
        const cached = localStorage.getItem(cacheKey);
        if (cached) Y.applyUpdate(doc, b64.dec(cached), CACHE);
      } catch {}
      try {
        if (meta.state) Y.applyUpdate(doc, b64.dec(meta.state), CACHE);
        seeded = meta.stateComplete === true;
      } catch {}

      setStatus("connecting");
      slowTimer = setTimeout(
        () => setStatus((s) => (s === "connecting" ? "waking" : s)),
        5000,
      );
      unreachableTimer = setTimeout(() => {
        unreachable = true;
        setStatus((s) =>
          s === "waking" || s === "connecting" ? "unreachable" : s,
        );
      }, UNREACHABLE_MS);
      let io;
      try {
        ({ io } = await ioModule);
      } catch {
        if (!cancelled) setStatus("offline");
        return;
      }
      if (cancelled) return;
      socket = io(`${socketUrl()}/boards`, {
        path: "/socket.io",
        transports: ["websocket", "polling"],
        // Read on every (re)connect. A fresh token lets the sync server skip its
        // database (it trusts the signed role for a couple of minutes), so
        // after a longer break get a new one from the app first.
        auth: (send) => {
          if (Date.now() - tokenAt < TOKEN_FRESH_MS) return send({ token: syncToken });
          api(`/api/boards/${boardId}`)
            .then((m) => {
              syncToken = m.syncToken;
              tokenAt = Date.now();
            })
            .catch(() => {})
            .finally(() => send({ token: syncToken }));
        },
        reconnectionDelay: 500,
        reconnectionDelayMax: 4000,
      });
      socketRef.current = socket;
      setSocket(socket);
      // The moment the server is up, connect instead of sitting out a backoff.
      awake.then(() => {
        if (!cancelled && failedOnce && !socket.connected)
          socket.disconnect().connect();
      });

      const join = () => {
        socket
          .timeout(JOIN_TIMEOUT_MS)
          // Our state vector: the server answers with only what we're missing.
          .emit("board:join", { boardId, sv: Y.encodeStateVector(doc), seeded }, (err, res) => {
            if (cancelled) return;
            if (res?.error === "server_error") {
              // The server had to ask its database for our role and couldn't. It
              // trusts a newly signed role without asking, so get a new token.
              tokenAt = 0;
              socket.disconnect();
              return retryRejected("degraded");
            }
            if (err) {
              if (!socket.connected) return;
              retryTimer = setTimeout(
                () => !cancelled && socket.connected && join(),
                2000,
              );
              return;
            }
            if (!res || res.error) {
              setError(res?.error || "join_failed");
              setStatus("error");
              return;
            }
            const serverState = new Uint8Array(res.state);
            Y.applyUpdate(doc, serverState, REMOTE);
            roleRef.current = res.role;
            setInfo((cur) => ({
              ...cur,
              board: res.board || cur?.board,
              role: res.role,
              me: { ...cur?.me, ...res.me },
            }));
            setStored(res.stored !== false);
            joinedRef.current = true;
            everJoined = true;
            tokenRenewed = false;
            rejections = 0;
            clearTimeout(slowTimer);
            clearTimeout(unreachableTimer);
            queue = [];
            // Everything I have that the server doesn't: offline edits, or edits
            // made while the connection was down.
            if (["OWNER", "EDITOR"].includes(res.role)) {
              const missing = Y.encodeStateAsUpdate(
                doc,
                res.sv
                  ? new Uint8Array(res.sv)
                  : Y.encodeStateVectorFromUpdate(serverState),
              );
              if (missing.byteLength > 2) socket.emit("board:update", missing);
            }
            setStatus("synced");
            setError(null);
          });
      };

      socket.on("connect", join);
      socket.on("disconnect", () => {
        joinedRef.current = false;
        // Before the first join this is still part of connecting.
        if (!cancelled && everJoined) setStatus("offline");
      });
      socket.on("connect_error", (err) => {
        if (cancelled) return;
        failedOnce = true;
        if (err?.message === "unauthorized") renewToken();
        else if (err?.message === "sync_misconfigured")
          retryRejected("misconfigured");
        else if (err?.message === "server_error") retryRejected("degraded");
        else if (everJoined || navigator.onLine === false)
          setStatus("offline");
        else setStatus(unreachable ? "unreachable" : "waking");
      });
      socket.on("board:update", (update, metaInfo) => {
        const u = new Uint8Array(update);
        const mine = metaInfo?.ai && metaInfo.by === meta.me.id;
        Y.applyUpdate(
          doc,
          u,
          mine
            ? new MyAiEdit(metaInfo.ai)
            : metaInfo?.ai
              ? { fromServer: true, ai: metaInfo.ai }
              : REMOTE,
        );
      });
      socket.on("board:peers", (list) =>
        setPeers(Array.isArray(list) ? list : []),
      );
      socket.on("board:peerLeft", ({ peerId }) => {
        cursors.current.delete(peerId);
        emit("peerLeft", peerId);
      });
      socket.on("board:cursor", (c) => {
        cursors.current.set(c.peerId, { ...c, at: Date.now() });
        emit("cursor", c);
      });
      socket.on("board:role", ({ role }) => {
        roleRef.current = role;
        setInfo((cur) => (cur ? { ...cur, role } : cur));
        emit("event", { type: "role", role });
      });
      socket.on("board:kicked", ({ reason }) => {
        setError(reason || "kicked");
        setStatus("error");
      });
      socket.on("board:storage", ({ ok }) => setStored(ok));
      socket.on("board:event", (e) => emit("event", e));
      socket.on("board:ai", (job) => emit("ai", job));
    })();

    return () => {
      cancelled = true;
      doc.off("update", onDocUpdate);
      clearTimeout(sendTimer);
      clearTimeout(slowTimer);
      clearTimeout(unreachableTimer);
      clearTimeout(retryTimer);
      if (cacheTimer) {
        clearTimeout(cacheTimer);
        saveCache();
      }
      socket?.disconnect();
      socketRef.current = null;
      setSocket(null);
      joinedRef.current = false;
    };
  }, [boardId, token, doc, api]);

  const lastCursor = useRef(0);
  const sendCursor = useCallback((p, force = false) => {
    const now = Date.now();
    if (!force && now - lastCursor.current < 45) return;
    lastCursor.current = now;
    const s = socketRef.current;
    if (s?.connected && joinedRef.current) s.volatile.emit("board:cursor", p);
  }, []);

  return useMemo(
    () => ({
      doc,
      status,
      stored,
      error,
      info,
      role: info?.role,
      me: info?.me,
      board: info?.board,
      peers,
      api,
      on,
      cursors,
      sendCursor,
      socket,
    }),
    [doc, status, stored, error, info, peers, api, on, sendCursor, socket],
  );
}
