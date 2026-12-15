"use client";

/**
 * The room's two devices as React state: the microphone (one recorder for
 * the whole session, released when the room is left) and the reading voice
 * (`Reader`: the natural voice where the session allows it, the device's
 * own voice everywhere else).
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Reader } from "@/lib/english-unit/client/reading-voice";
import { MicError, MicRecorder, type MicErrorCode } from "@/lib/english-unit/client/recorder";
import { SPEAKER_IDLE, type SpeakerSnapshot } from "@/lib/english-unit/client/speech";

export type MicStatus = "off" | "opening" | "on" | MicErrorCode;

export interface Mic {
  recorder: MicRecorder;
  status: MicStatus;
  /** Asks for the microphone. Resolves true when it is on. */
  open(): Promise<boolean>;
}

export function useMic(): Mic {
  const [recorder] = useState(() => new MicRecorder());
  const [status, setStatus] = useState<MicStatus>("off");

  const open = useCallback(async () => {
    if (!MicRecorder.supported()) {
      setStatus("unsupported");
      return false;
    }
    if (!recorder.isOpen) setStatus("opening");
    try {
      await recorder.open();
      setStatus("on");
      return true;
    } catch (error) {
      setStatus(error instanceof MicError ? error.code : "failed");
      return false;
    }
  }, [recorder]);

  // A microphone that went away is off: the next `open` asks for it again.
  useEffect(
    () =>
      recorder.onInterrupted((reason) => {
        if (reason === "device_lost") setStatus("off");
      }),
    [recorder],
  );

  // Leaving the room lets go of the microphone.
  useEffect(() => () => recorder.close(), [recorder]);

  return { recorder, status, open };
}

export interface Voice {
  speaker: Reader;
  speaking: boolean;
  line: number | null;
}

const serverSnapshot = (): SpeakerSnapshot => SPEAKER_IDLE;

export function useVoice(): Voice {
  const [speaker] = useState(() => new Reader());
  const snapshot = useSyncExternalStore(speaker.subscribe, speaker.getSnapshot, serverSnapshot);
  useEffect(() => () => speaker.stop(), [speaker]);
  return { speaker, speaking: snapshot.speaking, line: snapshot.line };
}

/** Whether the browser says it is connected. */
export function useOnline(): boolean {
  return useSyncExternalStore(
    (listener) => {
      window.addEventListener("online", listener);
      window.addEventListener("offline", listener);
      return () => {
        window.removeEventListener("online", listener);
        window.removeEventListener("offline", listener);
      };
    },
    () => navigator.onLine,
    () => true,
  );
}
