"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ChevronDown,
  ChevronUp,
  Headphones,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  Video,
  VideoOff,
  Volume2,
} from "lucide-react";
import { MAX_CALL } from "@/lib/boards/model";
import useVoice from "@/app/components/playground/useVoice";
import {
  RemoteAudio,
  playRing,
  unlockRemoteAudio,
} from "@/app/components/playground/callAudio";
import Glass from "./Glass";

const btn = "grid h-9 w-9 place-items-center rounded-full disabled:opacity-40";
const LINK = {
  new: "connecting…",
  connecting: "connecting…",
  disconnected: "reconnecting…",
  failed: "can't connect",
};

function Tile({ name, color, stream, mirrored, muted, speaking, link }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!ref.current || !stream) return;
    ref.current.srcObject = stream;
    ref.current.play().catch(() => {});
  }, [stream]);
  const ring = speaking ? "ring-2 ring-emerald-500" : "";
  const mic = muted && (
    <MicOff
      aria-label="Muted"
      className="h-3.5 w-3.5 shrink-0 text-rose-500 dark:text-rose-300"
    />
  );
  if (!stream) {
    return (
      <div
        className={`flex items-center gap-3 rounded-2xl lg-fill px-3 py-2 ${ring}`}
      >
        <span
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-bold text-white"
          style={{ background: color }}
        >
          {name.slice(0, 1).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-medium">{name}</span>
          {link && <span className="block text-[11px] lg-soft">{link}</span>}
        </span>
        {mic}
      </div>
    );
  }
  return (
    <div
      className={`group relative aspect-video overflow-hidden rounded-2xl bg-black ${ring}`}
    >
      {/* Sound plays through <RemoteAudio>; the video itself stays muted. */}
      <video
        ref={ref}
        autoPlay
        playsInline
        muted
        className={`h-full w-full object-cover ${mirrored ? "-scale-x-100" : ""}`}
      />
      <button
        type="button"
        onClick={() =>
          ref.current.requestFullscreen
            ? ref.current.requestFullscreen().catch(() => {})
            : ref.current.webkitEnterFullscreen?.()
        }
        aria-label={`Show ${name} full screen`}
        className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full bg-black/60 text-white opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
      >
        <Maximize2 className="h-3.5 w-3.5" />
      </button>
      <span className="absolute bottom-2 left-2 flex max-w-[calc(100%-16px)] items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-medium text-white">
        <span className="truncate">{name}</span>
        {muted && (
          <MicOff
            aria-label="Muted"
            className="h-3 w-3 shrink-0 text-rose-300"
          />
        )}
      </span>
    </div>
  );
}

function CallPrompt({ callers, voice, onClose }) {
  useEffect(() => {
    playRing();
    let n = 1;
    const id = setInterval(
      () => (n++ < 4 ? playRing() : clearInterval(id)),
      2800,
    );
    const esc = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => {
      clearInterval(id);
      window.removeEventListener("keydown", esc);
    };
  }, [onClose]);
  const others = callers.length - 1;
  return (
    <Glass
      lens
      deep
      role="alertdialog"
      aria-label="Incoming call"
      data-testid="call-prompt"
      className="lg-pop absolute left-1/2 top-24 z-40 flex w-[380px] max-w-[calc(100vw-32px)] -translate-x-1/2 flex-col gap-5 rounded-[28px] p-6"
    >
      <div className="flex items-center gap-4">
        <span className="relative grid h-12 w-12 shrink-0 place-items-center rounded-full bg-emerald-600 text-white">
          <span className="absolute inset-0 rounded-full bg-emerald-500 opacity-50 motion-safe:animate-ping" />
          <PhoneCall className="relative h-5 w-5" />
        </span>
        <div className="min-w-0">
          <p className="truncate font-semibold">
            {callers[0].name}
            {others > 0 ? ` and ${others} more` : ""}
          </p>
          <p className="text-sm lg-soft">
            {others > 0
              ? "are in a call on this board"
              : "started a call on this board"}
          </p>
        </div>
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={voice.join}
          disabled={voice.joining}
          className="inline-flex flex-1 items-center justify-center gap-2 rounded-full lg-on py-2.5 text-sm font-medium"
        >
          <Mic className="h-4 w-4" /> Join
        </button>
        <button
          type="button"
          onClick={voice.toggleCamera}
          disabled={voice.joining}
          className="inline-flex flex-1 items-center justify-center gap-2 rounded-full border lg-bd lg-hover py-2.5 text-sm font-medium"
        >
          <Video className="h-4 w-4" /> With video
        </button>
        <button
          type="button"
          onClick={onClose}
          className="rounded-full lg-hover px-4 text-sm lg-soft"
        >
          Not now
        </button>
      </div>
    </Glass>
  );
}

/**
 * Voice and video on a board. The buttons sit in the top bar; the people in the
 * call and the ringing card are placed over the canvas (`stageRef`).
 */
export default function BoardCall({
  socket,
  boardId,
  peers,
  me,
  stageRef,
  panelOpen,
}) {
  const myPeerId = me.peerId;
  const voice = useVoice({
    socket,
    peers,
    myPeerId,
    prefix: "board",
    roomId: boardId,
  });
  const [open, setOpen] = useState(true);
  const [prompt, setPrompt] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const onBlocked = useCallback(() => setBlocked(true), []);
  const closePrompt = useCallback(() => setPrompt(false), []);

  // Other people in the call; my own other tabs don't ring me.
  const callers = useMemo(
    () => [
      ...new Map(
        peers
          .filter((p) => p.voice && p.userId !== me.id)
          .map((p) => [p.userId, p]),
      ).values(),
    ],
    [peers, me.id],
  );
  const known = useRef(new Set());
  const { inVoice } = voice;
  useEffect(() => {
    const fresh = callers.some((c) => !known.current.has(c.userId));
    known.current = new Set(callers.map((c) => c.userId));
    if (!callers.length || inVoice) setPrompt(false);
    else if (fresh) setPrompt(true);
  }, [callers, inVoice]);

  const full = peers.filter((p) => p.voice).length >= MAX_CALL;
  const inCall = peers.filter((p) => p.voice && p.peerId !== myPeerId);

  const stage = (
    <>
      {inVoice && (
        <Glass
          lens
          aria-label="Call"
          as="section"
          data-testid="call-stage"
          className={`lg-pop absolute top-[84px] z-20 rounded-[26px] p-3 ${panelOpen ? "right-4 lg:right-[416px]" : "right-4"} ${open && inCall.length > 3 ? "w-[440px]" : "w-60"} max-w-[calc(100vw-32px)]`}
        >
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="flex w-full items-center gap-2 rounded-full px-2 py-1 text-xs font-medium lg-hover"
          >
            <span className="h-2 w-2 rounded-full bg-emerald-500" /> In call ·{" "}
            {inCall.length + 1}
            <span className="ml-auto">
              {open ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </span>
          </button>
          {open && (
            <div
              className={`lg-scroll mt-2 grid max-h-[calc(100vh-260px)] gap-2 overflow-y-auto p-0.5 ${inCall.length > 3 ? "grid-cols-2" : ""}`}
            >
              <Tile
                name={`${me.name} (you)`}
                color={me.color}
                stream={voice.camera ? voice.localStream : null}
                mirrored
                muted={voice.muted}
                speaking={voice.speaking.has(myPeerId)}
              />
              {inCall.map((p) => (
                <Tile
                  key={p.peerId}
                  name={p.name}
                  color={p.color}
                  stream={p.camera ? voice.streams[p.peerId] : null}
                  muted={p.muted}
                  speaking={voice.speaking.has(p.peerId)}
                  link={LINK[voice.connState[p.peerId]]}
                />
              ))}
            </div>
          )}
          {blocked && (
            <button
              type="button"
              onClick={() => {
                unlockRemoteAudio();
                setBlocked(false);
              }}
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-full lg-on py-2 text-xs font-medium"
            >
              <Volume2 className="h-4 w-4" /> Turn on sound
            </button>
          )}
        </Glass>
      )}
      {prompt && callers.length > 0 && (
        <CallPrompt callers={callers} voice={voice} onClose={closePrompt} />
      )}
    </>
  );

  return (
    <>
      {inVoice ? (
        <div
          className="flex items-center gap-1 rounded-full lg-fill p-0.5"
          role="group"
          aria-label="Call controls"
        >
          <button
            type="button"
            onClick={voice.toggleMute}
            aria-pressed={voice.muted}
            title={voice.muted ? "Unmute" : "Mute"}
            aria-label={voice.muted ? "Unmute" : "Mute"}
            className={`${btn} ${voice.muted ? "bg-rose-600 text-white" : "lg-hover"}`}
          >
            {voice.muted ? (
              <MicOff className="h-4 w-4" />
            ) : (
              <Mic className="h-4 w-4" />
            )}
          </button>
          <button
            type="button"
            onClick={voice.toggleCamera}
            aria-pressed={voice.camera}
            title={voice.camera ? "Turn camera off" : "Turn camera on"}
            aria-label={voice.camera ? "Turn camera off" : "Turn camera on"}
            className={`${btn} ${voice.camera ? "lg-on" : "lg-hover"}`}
          >
            {voice.camera ? (
              <Video className="h-4 w-4" />
            ) : (
              <VideoOff className="h-4 w-4" />
            )}
          </button>
          <button
            type="button"
            onClick={voice.leave}
            title="Leave call"
            aria-label="Leave call"
            className={`${btn} bg-rose-600 text-white hover:bg-rose-500`}
          >
            <PhoneOff className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <>
          <button
            type="button"
            onClick={voice.join}
            disabled={voice.joining || full}
            title={
              full
                ? `This call is full (${MAX_CALL} people)`
                : callers.length
                  ? "Join the call"
                  : "Start a call: everyone on this board gets rung"
            }
            aria-label={callers.length ? "Join call" : "Start call"}
            className={
              callers.length
                ? "inline-flex h-9 items-center gap-2 rounded-full bg-emerald-700 px-4 text-sm font-medium text-white hover:bg-emerald-600 disabled:opacity-50"
                : `${btn} lg-hover`
            }
          >
            {voice.joining ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Headphones className="h-4 w-4" />
            )}
            {callers.length > 0 && `Join · ${callers.length}`}
          </button>
          <button
            type="button"
            onClick={voice.toggleCamera}
            disabled={voice.joining || full}
            title={callers.length ? "Join with video" : "Start a video call"}
            aria-label={callers.length ? "Join with video" : "Start video call"}
            className={`${btn} lg-hover`}
          >
            <Video className="h-4 w-4" />
          </button>
        </>
      )}
      {Object.entries(voice.streams).map(([id, stream]) => (
        <RemoteAudio key={id} stream={stream} onBlocked={onBlocked} />
      ))}
      {stageRef.current && createPortal(stage, stageRef.current)}
    </>
  );
}
