/**
 * The recorded voice of a simulation: its lines, recorded in advance in
 * Aria's voice and played in place of the device's.
 *
 * No model takes part in a simulation, and that stays true. A line is
 * recorded once, before any simulation that plays it, by an administrator's
 * own action (`content.voice_record`), with the reading provider's speech
 * synthesis: it turns the given text into sound and writes no word of its
 * own. A simulation then plays the stored sound. It is the same for every
 * student, whatever her consent: nothing of hers is sent anywhere, and her
 * session never calls a provider (`student.read_aloud`).
 *
 * What is recorded: the script's spoken lines (`examSpokenScript`), and the
 * lead-in and two questions of every set a person approved that a
 * simulation may use at some level. The wording of those sets, the
 * confidential bank included, is sent to the provider once, when they are
 * recorded: only the line, nothing about any student.
 *
 * A line is stored under a hash of its words and the id of the recorded
 * voice. Its row holds no text, and its sound is kept apart
 * (`eu_reading_audio`), so asking whether lines are recorded loads no sound.
 *
 * One voice per simulation: a session is read by the recorded voice only
 * when every line it will read was recorded before the session was created
 * (`sessionRecorded`). Otherwise the device's voice reads all of it, as
 * before, to its end: lines recorded while she is in it change nothing for
 * her. A changed line, a set approved since, or a new recorded voice are
 * simply not recorded yet.
 */
import { isApproved } from "../content-rules.ts";
import { usableClips, usableSets } from "../content-select.ts";
import type { EuServices, ReadingService } from "../services.ts";
import { examAnswerLines, examChooseLines, examSpokenScript, examVoiceCheckLine, setLines } from "../sessions/exam-script.ts";
import { brokenUniqueRule, type EuStore } from "../store.ts";
import type { EuQuestionSetRow, EuReadingRow, FormSlot } from "../tables.ts";
import { UNIT_LEVELS } from "../types.ts";
import { SPEECH_READING } from "./reading-provider.ts";

export const RECORDED_VOICE = {
  /**
   * The recorded voice in use. A change of provider, model, voice or
   * delivery instruction is a new id: lines recorded under another id are
   * never played, so one simulation never mixes two voices.
   */
  id: "aria-1",
  /**
   * The reading service this voice is recorded with (`ReadingService.name`).
   * Another one is refused (`voice_changed`): it would be a different voice
   * under the same id.
   */
  source: `openai:${SPEECH_READING.model}:${SPEECH_READING.voice}`,
  /** Product decision (ours): lines recorded in one call. An edge function has seconds, not minutes; the screen asks again until none is missing. */
  batch: 8,
} as const;

type Hashing = Pick<EuServices, "sha256">;
type Prompt = Pick<EuQuestionSetRow, "intro" | "questions">;

/** A line as it is read: the spaces between its words do not matter. */
function asRead(line: string): string {
  return line.replace(/\s+/g, " ").trim();
}

/** What a line is stored under: a hash of its words, never the words. */
export function readingKey(services: Hashing, line: string): Promise<string> {
  return services.sha256(`eu-reading\n${asRead(line)}`);
}

/** The lines as they are read, each once, empty ones left out. */
function distinct(lines: Iterable<string>): string[] {
  const seen = new Set<string>();
  for (const line of lines) {
    const text = asRead(line);
    if (text !== "") seen.add(text);
  }
  return [...seen];
}

/** Which of these lines are recorded in the voice in use: the rows by their key. `by`: only what was recorded up to that time. */
async function recordedRows(store: EuStore, services: Hashing, lines: readonly string[], by: string | null): Promise<{ keys: Map<string, string>; rows: Map<string, EuReadingRow> }> {
  const keys = new Map<string, string>();
  for (const line of distinct(lines)) keys.set(line, await readingKey(services, line));
  const rows = new Map<string, EuReadingRow>();
  if (keys.size > 0) {
    const found = await store.find("eu_readings", { where: { voice: RECORDED_VOICE.id }, anyOf: { column: "line_hash", values: [...new Set(keys.values())] } });
    for (const row of found) {
      if (by === null || Date.parse(row.created_at) <= Date.parse(by)) rows.set(row.line_hash, row);
    }
  }
  return { keys, rows };
}

/** How many of the lines are recorded, and which are not. */
async function coverage(store: EuStore, services: Hashing, lines: readonly string[], by: string | null = null): Promise<{ total: number; recorded: number; missing: string[] }> {
  const { keys, rows } = await recordedRows(store, services, lines, by);
  const missing = [...keys].filter(([, key]) => !rows.has(key)).map(([line]) => line);
  return { total: keys.size, recorded: keys.size - missing.length, missing };
}

/* ------------------------------ a simulation ------------------------------ */

/**
 * Every line this simulation reads aloud, from the equipment check to the
 * last set: Part A's offer, the lines of whichever set she chooses, Part B,
 * both sets of Part C. The list is the same before and after her choice,
 * so a session's voice never changes on the way. Null when a set behind
 * the form is gone: nothing can be said of a session that cannot be shown.
 */
export function simulationLines(form: readonly FormSlot[], sets: ReadonlyMap<string, Prompt>): string[] | null {
  const lines: string[] = [examVoiceCheckLine()];
  for (const slot of form) {
    const offered: Prompt[] = [];
    const seen = new Set<string>();
    for (const ref of [...slot.offered, ...(slot.chosen ? [slot.chosen] : [])]) {
      if (seen.has(ref.question_set_id)) continue;
      seen.add(ref.question_set_id);
      const set = sets.get(ref.question_set_id);
      if (!set) return null;
      offered.push(set);
    }
    if (offered.length === 0) return null;
    // A slot with a choice reads the offer first (as the view does while none is chosen); every set that may be answered has its own lines.
    if (slot.chosen === null || slot.offered.length > 1) lines.push(...examChooseLines(offered));
    for (const set of offered) lines.push(...examAnswerLines(slot.response, set));
  }
  return lines;
}

/**
 * Whether every line this simulation reads was recorded, in the voice in
 * use, by the time the session was created. The answer never changes while
 * the session lasts: her choice changes no line of it, and a line recorded
 * later does not count for it.
 */
export async function sessionRecorded(
  store: EuStore,
  services: Hashing,
  session: { form: readonly FormSlot[]; created_at: string },
  sets: ReadonlyMap<string, Prompt>,
): Promise<boolean> {
  const lines = simulationLines(session.form, sets);
  if (lines === null) return false;
  return (await coverage(store, services, lines, session.created_at)).missing.length === 0;
}

/** The recording of one line, or null when it is not recorded in the voice in use. */
export async function recordedLine(store: EuStore, services: Hashing, line: string): Promise<{ audio: string; mime: string } | null> {
  const key = await readingKey(services, line);
  const [row] = await store.find("eu_readings", { where: { voice: RECORDED_VOICE.id, line_hash: key }, limit: 1 });
  if (!row) return null;
  const sound = await store.get("eu_reading_audio", row.id);
  return sound ? { audio: sound.audio, mime: row.mime } : null;
}

/* ------------------------------ recording ------------------------------ */

/** Base64 without Buffer: the same code runs in Deno and in Node. */
function base64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let at = 0; at < bytes.length; at += chunk) binary += String.fromCharCode(...bytes.subarray(at, at + chunk));
  return btoa(binary);
}

/** The sets a person approved that a simulation may use at some level. */
async function simulationSets(store: EuStore): Promise<EuQuestionSetRow[]> {
  const found = new Map<string, EuQuestionSetRow>();
  for (const level of UNIT_LEVELS) {
    for (const part of ["A", "B"] as const) {
      for (const set of await usableSets(store, { part, level, mode: "exam" })) if (isApproved(set)) found.set(set.id, set);
    }
    for (const clip of await usableClips(store, { level, mode: "exam" })) {
      found.set(clip.c1.id, clip.c1);
      found.set(clip.c2.id, clip.c2);
    }
  }
  return [...found.values()];
}

export interface RecordedVoiceStatus {
  /** The script's spoken lines, and how many of them are recorded. */
  script: { total: number; recorded: number };
  /** The lines of the approved sets a simulation may use, and how many are recorded. */
  sets: { total: number; recorded: number };
  /** Lines not recorded yet, the script's first. Never sent to a screen: a set's wording stays where it is. */
  missing: string[];
}

/** What a simulation would read today, and how much of it is recorded. */
export async function recordedVoiceStatus(store: EuStore, services: Hashing): Promise<RecordedVoiceStatus> {
  const script = await coverage(store, services, examSpokenScript());
  const scripted = new Set(distinct(examSpokenScript()));
  // A line the script already has is counted once, with the script.
  const ofSets = distinct((await simulationSets(store)).flatMap(setLines)).filter((line) => !scripted.has(line));
  const sets = await coverage(store, services, ofSets);
  return {
    script: { total: script.total, recorded: script.recorded },
    sets: { total: sets.total, recorded: sets.recorded },
    missing: [...script.missing, ...sets.missing],
  };
}

/** Why nothing can be recorded now, or null. */
export function recordingBlocker(reading: ReadingService | null): "not_configured" | "voice_changed" | null {
  if (!reading) return "not_configured";
  return reading.name === RECORDED_VOICE.source ? null : "voice_changed";
}

/**
 * Records up to `RECORDED_VOICE.batch` of the missing lines and stores
 * them. A line that fails stops the call (the provider is not asked again
 * and again); what was recorded before it stays.
 */
export async function recordMissing(store: EuStore, services: Hashing, reading: ReadingService, missing: readonly string[]): Promise<{ recorded: number; failed: boolean }> {
  let recorded = 0;
  for (const line of missing.slice(0, RECORDED_VOICE.batch)) {
    let clip: { audio: Uint8Array; mime: string };
    try {
      clip = await reading.read(line);
    } catch {
      return { recorded, failed: true };
    }
    const id = store.newId();
    // The sound first: a row of `eu_readings` always has one.
    await store.insert("eu_reading_audio", { id, audio: base64(clip.audio) });
    try {
      await store.insert("eu_readings", {
        id,
        voice: RECORDED_VOICE.id,
        line_hash: await readingKey(services, line),
        chars: line.length,
        mime: clip.mime,
        bytes: clip.audio.byteLength,
        source: reading.name,
        created_at: store.now(),
      });
    } catch (error) {
      // Someone recorded the same line a moment ago: theirs stands, and this sound is not kept.
      await store.remove("eu_reading_audio", id);
      if (brokenUniqueRule(error) !== "eu_readings_voice_line") throw error;
      continue;
    }
    recorded += 1;
  }
  return { recorded, failed: false };
}
