/**
 * Records a student's answer in the browser as the file the engine expects:
 * WAV, 16 kHz, mono, 16-bit.
 *
 * - Samples are captured on the audio thread (an AudioWorklet), so the
 *   screen's own work never costs a sample. Browsers without worklets get
 *   the older main-thread capture.
 * - The microphone is captured at the device's own rate and converted to
 *   16 kHz once, when the recording ends.
 * - Three measurements are taken of the finished recording (peak, average
 *   level, clipping). They describe the recording, never the speaker, and
 *   are only used to tell a broken recording from an answer.
 *
 * Nothing here talks to the server, and nothing is kept after `stop()`
 * returns the file.
 */
import type { RecordingSignal } from "@/lib/english-unit/types";

export type MicErrorCode = "unsupported" | "denied" | "no_device" | "in_use" | "failed";

export type MicInterruption = "device_lost" | "suspended";

export class MicError extends Error {
  readonly code: MicErrorCode;

  constructor(code: MicErrorCode) {
    super(code);
    this.name = "MicError";
    this.code = code;
  }
}

export interface Recording {
  blob: Blob;
  bytes: number;
  durationMs: number;
  signal: RecordingSignal;
}

export const RECORDING_SAMPLE_RATE = 16_000;
const WORKLET_URL = "/english-unit/recorder-worklet.js";
const SILENCE_DBFS = -120;

type WorkletMessage = { type: "chunk"; id: number; samples: Float32Array; last: boolean } | { type: "level"; rms: number };

function audioContextClass(): typeof AudioContext | null {
  if (typeof window === "undefined") return null;
  const scope = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  return scope.AudioContext ?? scope.webkitAudioContext ?? null;
}

function micError(error: unknown): MicError {
  const name = error instanceof DOMException || error instanceof Error ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return new MicError("denied");
  if (name === "NotFoundError" || name === "OverconstrainedError") return new MicError("no_device");
  if (name === "NotReadableError" || name === "AbortError") return new MicError("in_use");
  return new MicError("failed");
}

function decibels(value: number): number {
  if (!(value > 0)) return SILENCE_DBFS;
  return Math.max(SILENCE_DBFS, Math.round(20 * Math.log10(value) * 10) / 10);
}

/** Peak, average level and clipping of a finished recording. */
export function measureSignal(samples: Float32Array): RecordingSignal {
  let peak = 0;
  let sum = 0;
  let clipped = 0;
  for (let i = 0; i < samples.length; i++) {
    const magnitude = Math.abs(samples[i]);
    if (magnitude > peak) peak = magnitude;
    if (magnitude >= 0.999) clipped += 1;
    sum += samples[i] * samples[i];
  }
  const count = Math.max(1, samples.length);
  return {
    peak_dbfs: Math.min(0, decibels(peak)),
    rms_dbfs: Math.min(0, decibels(Math.sqrt(sum / count))),
    clipping_ratio: Math.round((clipped / count) * 10_000) / 10_000,
  };
}

/** A WAV file (PCM, 16-bit, mono) of the samples. */
export function encodeWav(samples: Float32Array, sampleRate: number): Blob {
  const bytes = samples.length * 2;
  const buffer = new ArrayBuffer(44 + bytes);
  const view = new DataView(buffer);
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + bytes, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, bytes, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff), true);
    offset += 2;
  }
  return new Blob([buffer], { type: "audio/wav" });
}

/** The fallback conversion: each output sample is the average of the input samples it covers. */
function resampleByAveraging(chunks: readonly Float32Array[], total: number, from: number, to: number): Float32Array {
  const merged = new Float32Array(total);
  let at = 0;
  for (const chunk of chunks) {
    merged.set(chunk, at);
    at += chunk.length;
  }
  if (from === to) return merged;
  const ratio = from / to;
  const out = new Float32Array(Math.floor(total / ratio));
  for (let i = 0; i < out.length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(total, Math.max(start + 1, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let j = start; j < end; j++) sum += merged[j];
    out[i] = sum / (end - start);
  }
  return out;
}

/** Converts what was captured to the engine's rate, with the browser's own resampler where it has one. */
async function toRecordingRate(chunks: readonly Float32Array[], total: number, rate: number): Promise<Float32Array> {
  if (total === 0) return new Float32Array(0);
  const Offline = typeof OfflineAudioContext !== "undefined" ? OfflineAudioContext : null;
  if (Offline && rate !== RECORDING_SAMPLE_RATE) {
    try {
      const length = Math.max(1, Math.ceil((total * RECORDING_SAMPLE_RATE) / rate));
      const offline = new Offline(1, length, RECORDING_SAMPLE_RATE);
      const buffer = offline.createBuffer(1, total, rate);
      const channel = buffer.getChannelData(0);
      let at = 0;
      for (const chunk of chunks) {
        channel.set(chunk, at);
        at += chunk.length;
      }
      const source = offline.createBufferSource();
      source.buffer = buffer;
      source.connect(offline.destination);
      source.start();
      const rendered = await offline.startRendering();
      return rendered.getChannelData(0);
    } catch {
      // This browser cannot render at 16 kHz: convert by hand.
    }
  }
  return resampleByAveraging(chunks, total, rate, RECORDING_SAMPLE_RATE);
}

export class MicRecorder {
  /** The latest level of the microphone, 0..1 (root mean square). Updated about twenty times a second while the microphone is open. */
  level = 0;
  private readonly interruptListeners = new Set<(reason: MicInterruption) => void>();

  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private worklet: AudioWorkletNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private sink: GainNode | null = null;
  private chunks: Float32Array[] = [];
  private total = 0;
  private recording = false;
  /** The number of the current recording: blocks of an earlier one are ignored. */
  private take = 0;
  private startedAt = 0;
  private flushed: (() => void) | null = null;
  private opening: Promise<void> | null = null;
  /** The room was left while the microphone was still being asked for: when it arrives, it is let go at once. */
  private abandoned = false;

  /** Tells the listener when the microphone goes away while it is open (unplugged, taken by a call, the tab's audio suspended). Returns the way to stop listening. */
  onInterrupted(listener: (reason: MicInterruption) => void): () => void {
    this.interruptListeners.add(listener);
    return () => {
      this.interruptListeners.delete(listener);
    };
  }

  private interrupted(reason: MicInterruption): void {
    for (const listener of [...this.interruptListeners]) listener(reason);
  }

  static supported(): boolean {
    return typeof navigator !== "undefined" && !!navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === "function" && audioContextClass() !== null;
  }

  get isOpen(): boolean {
    return this.stream !== null && this.context !== null;
  }

  get isRecording(): boolean {
    return this.recording;
  }

  /**
   * The microphone's track while it is open and live, for Aria's live voice:
   * it sends a copy (`clone()`), which it stops itself, so the recorder keeps
   * its own. Null while the microphone is closed or gone.
   */
  get liveTrack(): MediaStreamTrack | null {
    const track = this.stream?.getAudioTracks()[0];
    return track && track.readyState === "live" ? track : null;
  }

  /** Milliseconds since the recording began (0 when not recording). */
  get elapsedMs(): number {
    return this.recording ? performance.now() - this.startedAt : 0;
  }

  /** Asks for the microphone and prepares to record. Safe to call again; throws `MicError`. */
  open(): Promise<void> {
    if (this.isOpen && this.stream?.getAudioTracks().some((track) => track.readyState === "live")) return this.resume();
    // The device went away (unplugged, taken by another app): let go of what is left and ask again.
    if (this.isOpen && !this.recording) this.close();
    // Asked for (again): a microphone on its way is kept when it arrives.
    this.abandoned = false;
    this.opening ??= this.doOpen().finally(() => {
      this.opening = null;
    });
    return this.opening;
  }

  private async resume(): Promise<void> {
    if (this.context && this.context.state === "suspended") {
      try {
        await this.context.resume();
      } catch {
        // The next recording will find out.
      }
    }
  }

  private async doOpen(): Promise<void> {
    const Context = audioContextClass();
    if (!MicRecorder.supported() || !Context) throw new MicError("unsupported");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    } catch (error) {
      throw micError(error);
    }
    if (this.abandoned) {
      for (const track of stream.getTracks()) track.stop();
      throw new MicError("failed");
    }
    try {
      const context = new Context({ latencyHint: "interactive" });
      if (context.state === "suspended") await context.resume();
      const source = context.createMediaStreamSource(stream);
      // The capture node is pulled through a silent output, so that every browser keeps it running and nothing is played back.
      const sink = context.createGain();
      sink.gain.value = 0;
      sink.connect(context.destination);

      let worklet: AudioWorkletNode | null = null;
      if (context.audioWorklet && typeof AudioWorkletNode !== "undefined") {
        try {
          await context.audioWorklet.addModule(WORKLET_URL);
          worklet = new AudioWorkletNode(context, "eu-recorder", { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: "explicit", channelInterpretation: "speakers" });
        } catch {
          worklet = null;
        }
      }
      if (worklet) {
        worklet.port.onmessage = (event: MessageEvent<WorkletMessage>) => this.onWorklet(event.data);
        source.connect(worklet);
        worklet.connect(sink);
      } else {
        const processor = context.createScriptProcessor(4096, 1, 1);
        processor.onaudioprocess = (event) => this.onProcess(event.inputBuffer.getChannelData(0));
        source.connect(processor);
        processor.connect(sink);
        this.processor = processor;
      }

      const track = stream.getAudioTracks()[0];
      track?.addEventListener("ended", () => {
        if (this.stream === stream) this.interrupted("device_lost");
      });
      context.addEventListener("statechange", () => {
        if (this.context === context && this.recording && context.state !== "running") this.interrupted("suspended");
      });

      if (this.abandoned) {
        void context.close().catch(() => {});
        throw new MicError("failed");
      }
      this.stream = stream;
      this.context = context;
      this.source = source;
      this.worklet = worklet;
      this.sink = sink;
    } catch (error) {
      for (const track of stream.getTracks()) track.stop();
      throw error instanceof MicError ? error : new MicError("failed");
    }
  }

  private onWorklet(message: WorkletMessage): void {
    if (message.type === "level") {
      this.level = message.rms;
      return;
    }
    if (message.id !== this.take) return;
    if (message.samples.length > 0) {
      this.chunks.push(message.samples);
      this.total += message.samples.length;
    }
    if (message.last) {
      const done = this.flushed;
      this.flushed = null;
      done?.();
    }
  }

  private onProcess(input: Float32Array): void {
    let sum = 0;
    for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
    this.level = Math.sqrt(sum / Math.max(1, input.length));
    if (!this.recording) return;
    // The browser reuses the buffer: keep a copy.
    this.chunks.push(new Float32Array(input));
    this.total += input.length;
  }

  /** Begins a recording. The microphone has to be open. */
  start(): void {
    if (!this.isOpen) throw new MicError("failed");
    this.chunks = [];
    this.total = 0;
    this.recording = true;
    this.take += 1;
    this.startedAt = performance.now();
    this.worklet?.port.postMessage({ type: "start", id: this.take });
  }

  /** Ends the recording and returns the file. */
  async stop(): Promise<Recording> {
    const context = this.context;
    if (!context || !this.recording) throw new MicError("failed");
    this.recording = false;
    if (this.worklet) {
      await new Promise<void>((resolve) => {
        // The last block is on its way from the audio thread; a second is far more than it needs.
        const timer = setTimeout(() => {
          this.flushed = null;
          resolve();
        }, 1000);
        this.flushed = () => {
          clearTimeout(timer);
          resolve();
        };
        this.worklet?.port.postMessage({ type: "stop" });
      });
    }
    const chunks = this.chunks;
    const total = this.total;
    this.chunks = [];
    this.total = 0;
    const samples = await toRecordingRate(chunks, total, context.sampleRate);
    const blob = encodeWav(samples, RECORDING_SAMPLE_RATE);
    return { blob, bytes: blob.size, durationMs: Math.round((samples.length / RECORDING_SAMPLE_RATE) * 1000), signal: measureSignal(samples) };
  }

  /** Drops a recording in progress. */
  cancel(): void {
    if (!this.recording) return;
    this.recording = false;
    this.flushed = null;
    // Whatever the audio thread still sends of this recording is ignored.
    this.take += 1;
    this.worklet?.port.postMessage({ type: "stop" });
    this.chunks = [];
    this.total = 0;
  }

  /** Lets go of the microphone (the browser's recording indicator goes off). */
  close(): void {
    // A microphone still being asked for must not stay open once it is granted.
    this.abandoned = this.opening !== null;
    this.cancel();
    this.level = 0;
    try {
      this.source?.disconnect();
      this.worklet?.disconnect();
      this.processor?.disconnect();
      this.sink?.disconnect();
    } catch {
      // Already disconnected.
    }
    if (this.worklet) this.worklet.port.onmessage = null;
    if (this.processor) this.processor.onaudioprocess = null;
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    void this.context?.close().catch(() => {});
    this.stream = null;
    this.context = null;
    this.source = null;
    this.worklet = null;
    this.processor = null;
    this.sink = null;
  }
}
