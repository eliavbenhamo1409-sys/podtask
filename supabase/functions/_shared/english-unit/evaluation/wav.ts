/**
 * Reading a recording by code.
 *
 * Answers are recorded in the browser as uncompressed WAV (16-bit PCM,
 * mono). That costs storage, and buys three things an assessment needs:
 * the audio model accepts it as is, its length is a fact of the file, and
 * the server can measure it without any model: the signal level, and where
 * speech starts and ends.
 *
 * The speech detector is a plain energy detector with an adaptive noise
 * floor. It answers one question, "from when to when was somebody
 * speaking", and errs towards hearing speech: noise that passes for speech
 * can only make an answer look longer, never shorter. It says nothing about
 * what was said or how well.
 */

export interface WavAudio {
  sampleRate: number;
  /** Mono samples, -1..1. Stereo input is averaged. */
  samples: Float32Array;
}

export interface SpeechRegion {
  from: number;
  to: number;
}

/** What code measured in a recording. Describes the recording, never the speaker. */
export interface AudioMeasurement {
  recorded_seconds: number;
  sample_rate: number;
  peak_dbfs: number;
  rms_dbfs: number;
  clipping_ratio: number;
  speech: SpeechRegion[];
}

export class WavError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WavError";
  }
}

const SILENCE_DBFS = -120;

function dbfs(amplitude: number): number {
  return amplitude <= 0 ? SILENCE_DBFS : Math.max(SILENCE_DBFS, 20 * Math.log10(amplitude));
}

function ascii(view: DataView, offset: number, length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) out += String.fromCharCode(view.getUint8(offset + i));
  return out;
}

/** Parses a RIFF/WAVE file with 16-bit PCM audio. Anything else is refused. */
export function parseWav(bytes: Uint8Array): WavAudio {
  if (bytes.byteLength < 44) throw new WavError("file too small to be a WAV recording");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (ascii(view, 0, 4) !== "RIFF" || ascii(view, 8, 4) !== "WAVE") throw new WavError("not a RIFF/WAVE file");
  let offset = 12;
  let format: { channels: number; sampleRate: number; bits: number; code: number } | null = null;
  while (offset + 8 <= view.byteLength) {
    const id = ascii(view, offset, 4);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (id === "fmt ") {
      if (body + 16 > view.byteLength) throw new WavError("truncated format chunk");
      format = {
        code: view.getUint16(body, true),
        channels: view.getUint16(body + 2, true),
        sampleRate: view.getUint32(body + 4, true),
        bits: view.getUint16(body + 14, true),
      };
    } else if (id === "data") {
      if (!format) throw new WavError("audio data before the format chunk");
      if (format.code !== 1 || format.bits !== 16) throw new WavError("only 16-bit PCM recordings are accepted");
      if (format.channels < 1 || format.channels > 2) throw new WavError("only mono or stereo recordings are accepted");
      if (format.sampleRate < 8000 || format.sampleRate > 48000) throw new WavError("unsupported sample rate");
      // A recorder that was cut off leaves a size larger than the file: read what is there.
      const available = Math.min(size, view.byteLength - body);
      const frameBytes = 2 * format.channels;
      const frames = Math.floor(available / frameBytes);
      const samples = new Float32Array(frames);
      for (let i = 0; i < frames; i++) {
        let sum = 0;
        for (let c = 0; c < format.channels; c++) sum += view.getInt16(body + i * frameBytes + c * 2, true);
        samples[i] = sum / format.channels / 32768;
      }
      return { sampleRate: format.sampleRate, samples };
    }
    offset = body + size + (size % 2);
  }
  throw new WavError("no audio data in the file");
}

/** Builds a 16-bit mono WAV file. Used by the recorder and by tests. */
export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const put = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  put(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  put(8, "WAVE");
  put(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  put(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, Math.round(s < 0 ? s * 32768 : s * 32767), true);
  }
  return bytes;
}

export const SPEECH_DETECTION = {
  frameMs: 20,
  /** Speech has to stand this far above the noise floor of the recording. */
  aboveFloorDb: 12,
  /** And above this absolute level, whatever the floor. */
  minimumDbfs: -45,
  /** The noise floor is never assumed quieter than this (a digitally silent room). */
  floorLowestDbfs: -70,
  /** Share of the quietest frames that defines the floor, and of the loudest that defines "loud". */
  floorPercentile: 0.03,
  loudPercentile: 0.95,
  /** Less range than this between floor and loud means the recording has one steady level. */
  flatRangeDb: 6,
  /** The threshold never rises closer than this to the loud level. */
  belowLoudDb: 3,
  /** Gaps shorter than this inside speech are part of the speech. */
  bridgeGapMs: 400,
  /** Bursts shorter than this are clicks, not speech. */
  minimumRegionMs: 150,
} as const;

/** Finds the stretches of speech in a recording. */
export function detectSpeech(audio: WavAudio): SpeechRegion[] {
  const cfg = SPEECH_DETECTION;
  const frame = Math.max(1, Math.round((audio.sampleRate * cfg.frameMs) / 1000));
  const frames = Math.floor(audio.samples.length / frame);
  if (frames === 0) return [];
  const levels = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    for (let i = f * frame; i < (f + 1) * frame; i++) sum += audio.samples[i] * audio.samples[i];
    levels[f] = dbfs(Math.sqrt(sum / frame));
  }
  // Noise floor: the level of the quietest frames. Even continuous speech has
  // a few percent of them (breaths, closures between words), so a low
  // percentile finds the room and not the voice.
  const sorted = Float32Array.from(levels).sort();
  const floor = Math.max(cfg.floorLowestDbfs, sorted[Math.floor(frames * cfg.floorPercentile)]);
  const loud = sorted[Math.min(frames - 1, Math.floor(frames * cfg.loudPercentile))];
  // A recording with no dynamics at all (one steady level) has no floor to
  // stand on: whatever is above the absolute minimum counts as sound.
  const flat = loud - floor < cfg.flatRangeDb;
  const threshold = flat ? cfg.minimumDbfs : Math.min(Math.max(cfg.minimumDbfs, floor + cfg.aboveFloorDb), loud - cfg.belowLoudDb);

  const seconds = (frameIndex: number) => (frameIndex * frame) / audio.sampleRate;
  const raw: SpeechRegion[] = [];
  let start = -1;
  for (let f = 0; f < frames; f++) {
    const loud = levels[f] >= threshold;
    if (loud && start < 0) start = f;
    if (!loud && start >= 0) {
      raw.push({ from: seconds(start), to: seconds(f) });
      start = -1;
    }
  }
  if (start >= 0) raw.push({ from: seconds(start), to: seconds(frames) });

  // Bridge short gaps, then drop clicks.
  const bridged: SpeechRegion[] = [];
  for (const region of raw) {
    const last = bridged[bridged.length - 1];
    if (last && region.from - last.to <= cfg.bridgeGapMs / 1000) last.to = region.to;
    else bridged.push({ ...region });
  }
  return bridged.filter((r) => r.to - r.from >= cfg.minimumRegionMs / 1000);
}

/** Measures one or two files of the same answer as one recording, in order. */
export function measureRecording(files: Uint8Array[]): AudioMeasurement {
  if (files.length === 0) throw new WavError("no recording files");
  let total = 0;
  let sumSquares = 0;
  let peak = 0;
  let clipped = 0;
  let samples = 0;
  let sampleRate = 0;
  const speech: SpeechRegion[] = [];
  for (const bytes of files) {
    const audio = parseWav(bytes);
    sampleRate = sampleRate || audio.sampleRate;
    for (let i = 0; i < audio.samples.length; i++) {
      const a = Math.abs(audio.samples[i]);
      sumSquares += a * a;
      if (a > peak) peak = a;
      if (a >= 0.999) clipped += 1;
    }
    samples += audio.samples.length;
    for (const region of detectSpeech(audio)) speech.push({ from: total + region.from, to: total + region.to });
    total += audio.samples.length / audio.sampleRate;
  }
  return {
    recorded_seconds: total,
    sample_rate: sampleRate,
    peak_dbfs: dbfs(peak),
    rms_dbfs: samples === 0 ? SILENCE_DBFS : dbfs(Math.sqrt(sumSquares / samples)),
    clipping_ratio: samples === 0 ? 0 : clipped / samples,
    speech,
  };
}
