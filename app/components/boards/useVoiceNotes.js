'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';

const PREF_KEY = 'mirro:voice-engine';
const SILENCE_MS = 900; 
const MAX_CLIP_MS = 25_000;
const IDLE_RESET_MS = 12_000;
const MIN_SPEECH_MS = 300;

const pickMime = () => {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const t of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']) {
    if (MediaRecorder.isTypeSupported?.(t)) return t;
  }
  return '';
};

const tidy = (text) => {
  const t = String(text || '').trim();
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : '';
};

export default function useVoiceNotes({ boardId, token, onPhrase }) {
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(0);
  const cb = useRef(onPhrase);
  cb.current = onPhrase;
  const stopRef = useRef(null);

  const transcribe = useCallback(
    async (blob) => {
      setBusy((n) => n + 1);
      try {
        const fd = new FormData();
        fd.append('audio', blob, 'speech');
        fd.append('lang', (navigator.language || 'en').slice(0, 2));
        const res = await fetch(`/api/boards/${boardId}/transcribe`, {
          method: 'POST',
          body: fd,
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `transcription failed (${res.status})`);
        const text = tidy(data.text);
        if (text) cb.current(text);
      } catch (err) {
        toast.error(`Voice: ${err.message}`, { id: 'voice-error' });
      } finally {
        setBusy((n) => n - 1);
      }
    },
    [boardId, token],
  );

  const startServer = useCallback(async () => {
    const mime = pickMime();
    if (mime === null || !navigator.mediaDevices?.getUserMedia) {
      toast.error("This browser can't record audio.");
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch {
      toast.error('Allow microphone access to add notes by voice.');
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    const ac = new AC();
    const analyser = ac.createAnalyser();
    analyser.fftSize = 2048;
    ac.createMediaStreamSource(stream).connect(analyser);
    const buf = new Float32Array(analyser.fftSize);

    let rec = null;
    let segStart = 0;
    let speechMs = 0;
    let lastVoice = 0;
    let noise = 0.01; // running noise floor
    let stopped = false;

    // Each clip owns its recorder and its chunk list: the next clip starts
    // before the previous recorder has flushed its last data.
    const startClip = () => {
      const parts = [];
      speechMs = 0;
      lastVoice = 0;
      segStart = performance.now();
      rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      rec.parts = parts;
      rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
      rec.start(250);
    };
    const endClip = (keep) => {
      const r = rec;
      const had = speechMs >= MIN_SPEECH_MS;
      rec = null;
      if (!r || r.state === 'inactive') return;
      r.onstop = () => {
        if (keep && had && r.parts.length) transcribe(new Blob(r.parts, { type: r.mimeType || mime || 'audio/webm' }));
      };
      r.stop();
    };

    startClip();
    let last = performance.now();
    const timer = setInterval(() => {
      if (stopped) return;
      const now = performance.now();
      const dt = now - last;
      last = now;
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
      const rms = Math.sqrt(sum / buf.length);
      const voiced = rms > Math.max(0.012, noise * 2.5);
      if (voiced) {
        speechMs += dt;
        lastVoice = now;
      } else noise = noise * 0.95 + rms * 0.05;

      const len = now - segStart;
      if (speechMs >= MIN_SPEECH_MS && lastVoice && now - lastVoice > SILENCE_MS) {
        endClip(true);
        startClip();
      } else if (len > MAX_CLIP_MS) {
        endClip(true);
        startClip();
      } else if (!speechMs && len > IDLE_RESET_MS) {
        endClip(false);
        startClip();
      }
    }, 80);

    stopRef.current = () => {
      stopped = true;
      clearInterval(timer);
      endClip(true);
      stream.getTracks().forEach((t) => t.stop());
      ac.close().catch(() => {});
      setListening(false);
    };
    setListening(true);
    toast('Listening: pause after each sentence to make a sticky note', { icon: '🎙️', id: 'voice' });
  }, [transcribe]);

  const startBrowser = useCallback(
    (SR) => {
      const r = new SR();
      r.continuous = true;
      r.interimResults = false;
      r.lang = navigator.language || 'en-US';
      let failedOver = false;
      r.onresult = (e) => {
        for (let i = e.resultIndex; i < e.results.length; i++) {
          if (e.results[i].isFinal) {
            const text = tidy(e.results[i][0].transcript);
            if (text) cb.current(text);
          }
        }
      };
      r.onerror = (e) => {
        if (e.error === 'no-speech' || e.error === 'aborted') return;
        if (e.error === 'not-allowed') {
          toast.error('Allow microphone access to add notes by voice.', { id: 'voice' });
          return;
        }
        // "network", "service-not-allowed", "language-not-supported"…: the
        // browser's speech service isn't usable here. Use ours from now on.
        failedOver = true;
        try {
          localStorage.setItem(PREF_KEY, 'server');
        } catch {}
      };
      r.onend = () => {
        setListening(false);
        stopRef.current = null;
        if (failedOver) startServer();
      };
      stopRef.current = () => r.stop();
      r.start();
      setListening(true);
      toast('Listening: each sentence becomes a sticky note', { icon: '🎙️', id: 'voice' });
    },
    [startServer],
  );

  const toggle = useCallback(() => {
    if (listening) {
      stopRef.current?.();
      return;
    }
    let pref = null;
    try {
      pref = localStorage.getItem(PREF_KEY);
    } catch {}
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SR && pref !== 'server') startBrowser(SR);
    else startServer();
  }, [listening, startBrowser, startServer]);

  useEffect(() => () => stopRef.current?.(), []);
  return { listening, busy: busy > 0, toggle };
}
