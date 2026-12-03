"use client";

/**
 * The mic + camera check as a hook, for the one-screen prep page (Ocean).
 * Same behaviour as the mic-test screen (`mic-test-client.tsx`, which keeps
 * its own copy so the default skin is untouched):
 *   1. ask for the microphone, then the camera (two requests on purpose: a
 *      combined one fails as a whole, and an optional camera must not block
 *      the mic),
 *   2. record a short clip (max 10 s) with a live input level,
 *   3. play it back; flag a silent clip (muted mic / wrong device),
 *   4. show a mirrored camera preview and check that frames really move.
 * Nothing leaves the browser. The streams are released on unmount or by
 * `release()`; the interview room opens its own.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { MicPermissionState } from "@/lib/student/status";
import type { CameraMode } from "@/lib/integrity/settings";
import { listVideoInputs, videoConstraints } from "@/lib/integrity/camera-monitor";
import { PREFERRED_CAMERA_KEY } from "@/lib/integrity/preferences";

export type RecorderPhase = "idle" | "recording" | "recorded";
export type CameraCheck = "idle" | "starting" | "on" | "denied" | "unavailable";
/** Does a granted camera actually deliver moving frames? */
export type CameraSignal = "unknown" | "ok" | "none";

const FRAME_CHECK_MS = 3000;
export const MAX_RECORD_MS = 10_000;
// RMS below this for the whole clip = nothing reached the mic.
const SILENCE_PEAK = 0.03;
const METER_FPS = 15;

function pickMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  return candidates.find((c) => MediaRecorder.isTypeSupported(c));
}

export function useDeviceCheck(cameraMode: CameraMode) {
  const [micLabel, setMicLabel] = useState<string | null>(null);
  const [perm, setPerm] = useState<MicPermissionState>("permission_required");
  const [cam, setCam] = useState<CameraCheck>("idle");
  const [camSignal, setCamSignal] = useState<CameraSignal>("unknown");
  const [camDevices, setCamDevices] = useState<{ deviceId: string; label: string }[]>([]);
  const [camDeviceId, setCamDeviceId] = useState<string | null>(null);
  const [phase, setPhase] = useState<RecorderPhase>("idle");
  const [playing, setPlaying] = useState(false);
  const [level, setLevel] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [silent, setSilent] = useState(false);
  const [unsupported, setUnsupported] = useState(false);
  const [clipUrl, setClipUrl] = useState<string | null>(null);
  const [activating, setActivating] = useState(false);

  const activatingRef = useRef(false);
  const camStreamRef = useRef<MediaStream | null>(null);
  const camVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const peakRef = useRef(0);
  const clipUrlRef = useRef<string | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const stopTimerRef = useRef<number | null>(null);
  const tickRef = useRef<number | null>(null);

  const stopMeter = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const ctx = audioCtxRef.current;
    audioCtxRef.current = null;
    if (ctx) void ctx.close().catch(() => {});
    setLevel(0);
  }, []);

  const startMeter = useCallback((stream: MediaStream) => {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    audioCtxRef.current = ctx;
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    const buf = new Uint8Array(analyser.fftSize);
    let last = 0;
    const tick = (now: number) => {
      rafRef.current = requestAnimationFrame(tick);
      if (now - last < 1000 / METER_FPS) return;
      last = now;
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) {
        const v = (buf[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.min(1, Math.sqrt(sum / buf.length));
      peakRef.current = Math.max(peakRef.current, rms);
      setLevel(rms);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, []);

  const clearTimers = useCallback(() => {
    if (stopTimerRef.current !== null) {
      window.clearTimeout(stopTimerRef.current);
      stopTimerRef.current = null;
    }
    if (tickRef.current !== null) {
      window.clearInterval(tickRef.current);
      tickRef.current = null;
    }
  }, []);

  const releaseStream = useCallback(() => {
    stopMeter();
    const rec = recorderRef.current;
    recorderRef.current = null;
    if (rec && rec.state !== "inactive") {
      try {
        rec.stop();
      } catch {
        /* already stopped */
      }
    }
    streamRef.current?.getTracks().forEach((tk) => tk.stop());
    streamRef.current = null;
    camStreamRef.current?.getTracks().forEach((tk) => tk.stop());
    camStreamRef.current = null;
  }, [stopMeter]);

  // The preview element is read on every tick, not captured once: it can
  // mount after the stream started.
  async function checkFrames(stream: MediaStream) {
    const started = performance.now();
    const first = camVideoRef.current;
    const t0 = first && first.srcObject === stream ? first.currentTime : 0;
    while (performance.now() - started < FRAME_CHECK_MS) {
      await new Promise((r) => window.setTimeout(r, 250));
      if (camStreamRef.current !== stream) return; // superseded
      const el = camVideoRef.current;
      if (
        el &&
        el.srcObject === stream &&
        el.readyState >= 2 &&
        el.videoWidth > 0 &&
        el.currentTime > t0
      ) {
        setCamSignal("ok");
        return;
      }
    }
    if (camStreamRef.current === stream) setCamSignal("none");
  }

  async function requestCamera(deviceId: string | null = camDeviceId) {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCam("unavailable");
      return;
    }
    setCam("starting");
    setCamSignal("unknown");
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints(deviceId),
          audio: false,
        });
      } catch (err) {
        // The remembered camera is gone: fall back to any front camera.
        if (deviceId && err instanceof Error && err.name === "OverconstrainedError") {
          stream = await navigator.mediaDevices.getUserMedia({
            video: videoConstraints(null),
            audio: false,
          });
        } else {
          throw err;
        }
      }
      camStreamRef.current?.getTracks().forEach((tk) => tk.stop());
      camStreamRef.current = stream;
      const el = camVideoRef.current;
      if (el) {
        el.srcObject = stream;
        void el.play().catch(() => {});
      }
      setCam("on");
      const activeId = stream.getVideoTracks()[0]?.getSettings().deviceId ?? deviceId ?? null;
      setCamDeviceId(activeId);
      try {
        if (activeId) window.sessionStorage.setItem(PREFERRED_CAMERA_KEY, activeId);
      } catch {
        /* private mode */
      }
      setCamDevices(await listVideoInputs());
      void checkFrames(stream);
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      setCam(name === "NotAllowedError" || name === "SecurityError" ? "denied" : "unavailable");
    }
  }

  // Attach the live camera stream to a preview that mounted after it started.
  useEffect(() => {
    if (cam !== "on") return;
    const el = camVideoRef.current;
    const stream = camStreamRef.current;
    if (el && stream && el.srcObject !== stream) {
      el.srcObject = stream;
      void el.play().catch(() => {});
    }
  }, [cam, perm]);

  async function requestMic(): Promise<boolean> {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setPerm("permission_denied");
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current?.getTracks().forEach((tk) => tk.stop());
      streamRef.current = stream;
      setMicLabel(stream.getAudioTracks()[0]?.label || null);
      setUnsupported(typeof MediaRecorder === "undefined");
      setPerm("permission_granted");
      return true;
    } catch {
      setPerm("permission_denied");
      return false;
    }
  }

  /** One button turns on everything the check needs: the mic, then the camera. */
  async function activateDevices() {
    if (activatingRef.current) return;
    activatingRef.current = true;
    setActivating(true);
    try {
      const micOk = await requestMic();
      if (micOk && cameraMode !== "off") await requestCamera();
    } finally {
      activatingRef.current = false;
      setActivating(false);
    }
  }

  const stopRecording = useCallback(() => {
    clearTimers();
    const rec = recorderRef.current;
    if (rec && rec.state === "recording") rec.stop();
  }, [clearTimers]);

  function startRecording() {
    const stream = streamRef.current;
    if (!stream || typeof MediaRecorder === "undefined") {
      setUnsupported(true);
      return;
    }
    const mime = pickMimeType();
    let rec: MediaRecorder;
    try {
      rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    } catch {
      setUnsupported(true);
      return;
    }
    chunksRef.current = [];
    peakRef.current = 0;
    setSilent(false);
    setSeconds(0);
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    rec.onstop = () => {
      stopMeter();
      const blob = new Blob(chunksRef.current, { type: rec.mimeType || mime || "audio/webm" });
      const url = URL.createObjectURL(blob);
      if (clipUrlRef.current) URL.revokeObjectURL(clipUrlRef.current);
      clipUrlRef.current = url;
      setClipUrl(url);
      setSilent(peakRef.current < SILENCE_PEAK);
      setPhase("recorded");
    };
    recorderRef.current = rec;
    rec.start(250);
    setPhase("recording");
    startMeter(stream);
    const startedAt = Date.now();
    tickRef.current = window.setInterval(() => {
      setSeconds(Math.floor((Date.now() - startedAt) / 1000));
    }, 250);
    stopTimerRef.current = window.setTimeout(stopRecording, MAX_RECORD_MS);
  }

  function recordAgain() {
    const el = audioElRef.current;
    if (el) {
      el.pause();
      el.removeAttribute("src");
    }
    setPlaying(false);
    if (clipUrlRef.current) URL.revokeObjectURL(clipUrlRef.current);
    clipUrlRef.current = null;
    setClipUrl(null);
    setSilent(false);
    setSeconds(0);
    setPhase("idle");
  }

  // From "recorded" (including a silent clip) the record button discards the
  // old clip and starts a fresh take, same as "record again".
  function toggleRecording() {
    if (phase === "recording") {
      stopRecording();
      return;
    }
    if (phase === "recorded") recordAgain();
    startRecording();
  }

  function togglePlayback() {
    const el = audioElRef.current;
    if (!el || !clipUrl) return;
    if (playing) {
      el.pause();
      setPlaying(false);
      return;
    }
    el.src = clipUrl;
    el.currentTime = 0;
    void el
      .play()
      .then(() => setPlaying(true))
      .catch(() => setPlaying(false));
  }

  /** Stop everything (before navigating to the room, which opens its own). */
  const release = useCallback(() => {
    clearTimers();
    releaseStream();
  }, [clearTimers, releaseStream]);

  // Release everything on unmount (back link, navigation).
  useEffect(() => {
    return () => {
      clearTimers();
      releaseStream();
      if (clipUrlRef.current) URL.revokeObjectURL(clipUrlRef.current);
    };
  }, [clearTimers, releaseStream]);

  return {
    // state
    micLabel,
    perm,
    cam,
    camSignal,
    camDevices,
    camDeviceId,
    phase,
    recording: phase === "recording",
    recorded: phase === "recorded",
    playing,
    level,
    seconds,
    silent,
    unsupported,
    activating,
    // refs for the <video> preview and the hidden <audio> player
    camVideoRef,
    audioElRef,
    // actions
    activateDevices,
    requestMic,
    requestCamera,
    declineDevices: () => setPerm("permission_denied"),
    toggleRecording,
    togglePlayback,
    onPlaybackEnded: () => setPlaying(false),
    release,
  };
}

export type DeviceCheck = ReturnType<typeof useDeviceCheck>;
