"use client";

/**
 * Aria's live voice as React state (`lib/english-unit/client/room-voice.ts`).
 *
 * The room asks for a live voice only where the server offers one
 * (`view.voice`: learning and practice, AI consent, the current notice, a
 * configured provider), while the student's switch is on, the microphone is
 * on, the browser is online and the session is under way. The switch is kept
 * for the browser tab (sessionStorage, "off" only), so a shared school
 * computer forgets it with the tab.
 */
import { useEffect, useState, useSyncExternalStore } from "react";
import { sessionEndingNote } from "@/lib/english-unit/client/live-voice-core";
import { LIVE_OFF, type LiveVoiceSnapshot } from "@/lib/english-unit/client/live-voice";
import { RoomVoice } from "@/lib/english-unit/client/room-voice";
import type { EuActionName, EuInput, EuOutput, SessionView } from "@/lib/english-unit/types";
import type { Mic } from "./use-devices";

export interface LiveRoom {
  /** The room's voice: notes, hushes, help. */
  room: RoomVoice;
  snapshot: LiveVoiceSnapshot;
  /** The server offers a live voice in this session: the room shows its switch. */
  offered: boolean;
  /** The student's switch. */
  on: boolean;
  setOn(on: boolean): void;
  /** The switch is on, but the microphone is not: the voice waits for it. */
  needsMic: boolean;
}

const SWITCH_KEY = "eu.live-voice";
const switchListeners = new Set<() => void>();

function readSwitch(): boolean {
  try {
    return window.sessionStorage.getItem(SWITCH_KEY) !== "off";
  } catch {
    return true;
  }
}

function writeSwitch(on: boolean): void {
  try {
    if (on) window.sessionStorage.removeItem(SWITCH_KEY);
    else window.sessionStorage.setItem(SWITCH_KEY, "off");
  } catch {
    // Storage refused (a private window): the switch still works for this page.
  }
  for (const listener of [...switchListeners]) listener();
}

function subscribeSwitch(listener: () => void): () => void {
  switchListeners.add(listener);
  return () => {
    switchListeners.delete(listener);
  };
}

const serverOn = () => true;
const serverSnapshot = (): LiveVoiceSnapshot => LIVE_OFF;

type Call = <N extends EuActionName>(action: N, input: EuInput<N>) => Promise<EuOutput<N>>;

export function useLiveVoice({ view, mic, online, call }: { view: SessionView; mic: Mic; online: boolean; call: Call }): LiveRoom {
  const [room] = useState(() => new RoomVoice());
  const snapshot = useSyncExternalStore(room.subscribe, room.getSnapshot, serverSnapshot);
  const on = useSyncExternalStore(subscribeSwitch, readSwitch, serverOn);

  const sessionId = view.id;
  const offered = view.voice.available && view.voice.engine === "live" && view.mode !== "exam";
  const step = view.step.kind;
  const micOn = mic.status === "on";
  const ending = step === "finished";
  const wanted = offered && on && micOn && online && view.status === "active" && (step === "choose" || step === "answer");

  // The latest ways to reach the server and the microphone, before anything is opened with them.
  const { recorder } = mic;
  const help = view.help;
  useEffect(() => {
    room.update({
      open: (sdp) => call("student.session_voice", { session_id: sessionId, sdp }),
      track: () => recorder.liveTrack,
      studentLevel: () => recorder.level,
      help,
      onMetric: (metric) => {
        void call("student.voice_metric", { session_id: sessionId, metric: metric.metric, value: metric.value }).catch(() => {});
      },
    });
  });

  useEffect(() => {
    if (ending) room.finish(sessionEndingNote());
    else room.want(wanted);
  }, [room, ending, wanted]);

  useEffect(() => () => room.close(), [room]);

  return { room, snapshot, offered, on, setOn: writeSwitch, needsMic: offered && on && !micOn && step !== "finished" };
}
