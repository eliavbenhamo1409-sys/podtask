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
 *
 * Aria is there from the start of the conversation. A conversation needs
 * the microphone, so where one is offered and switched on the room asks
 * for the microphone as the conversation begins, not at the first
 * recording; and it tells the room's voice that one is on its way before
 * the step is presented on arrival, so the step waits for her hello
 * (`RoomVoice.expect`) and she then presents it herself (`leading`). Where
 * no conversation is offered (an exam, no AI consent, no provider) nothing
 * here asks for anything, and the screen reads its lines aloud.
 */
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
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
  /** The switch is on, but the microphone could not be turned on: the voice waits for the student to turn it on. */
  needsMic: boolean;
  /** The conversation is about to open: the microphone is being asked for, or the voice is wanted and waits its turn to open. */
  joining: boolean;
  /** The session has not begun: Aria joins when it does. */
  waiting: boolean;
  /**
   * A live conversation is on, or on its way: Aria presents each step
   * herself, and the screen's words say so. False once the voice has
   * failed, and while a voice that has never got through is trying again
   * (a network that blocks it): the screen reads aloud then, and its words
   * say that. A voice that was in the room and dropped keeps the words
   * while it comes back.
   */
  leading: boolean;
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
  // A conversation is under way: the session has begun and a step is on screen.
  const conversing = offered && on && online && view.status === "active" && (step === "choose" || step === "answer");
  // The conversation needs the microphone: it is asked for once here. One that was refused or failed is left to the student's own button.
  const micAsk = conversing && mic.status === "off";
  const micPending = micAsk || (conversing && mic.status === "opening");
  const wanted = conversing && micOn;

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

  // Before the step's own effects (it is presented on arrival): a voice is on its way, so the first step waits for Aria's hello.
  const coming = wanted || micPending;
  useLayoutEffect(() => {
    room.expect(coming);
  }, [room, coming]);

  const { open: openMic } = mic;
  useEffect(() => {
    if (micAsk) void openMic();
  }, [micAsk, openMic]);

  useEffect(() => {
    if (ending) room.finish(sessionEndingNote());
    else room.want(wanted);
  }, [room, ending, wanted]);

  useEffect(() => () => room.close(), [room]);

  return {
    room,
    snapshot,
    offered,
    on,
    setOn: writeSwitch,
    needsMic: conversing && !micOn && !micPending,
    // Also a voice that is wanted and not opened yet: the moment before it opens, or while it waits for a reading, a clip or a recording to end.
    joining: micPending || (wanted && snapshot.status === "off"),
    waiting: offered && on && view.status === "created",
    leading: coming && snapshot.status !== "failed" && (snapshot.status !== "reconnecting" || room.joined()),
  };
}
