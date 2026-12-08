/**
 * A model's draft analysis of a clip, checked before anything of it is
 * stored (`content.video_analyze`, VIDEO-LIBRARY.md §3).
 *
 * The model is pointed at where the clip lives (`VideoAnalysisRequest`):
 * nothing of the video is downloaded or copied. What comes back is a draft,
 * and code keeps the analysis it holds only when:
 *   - the model was given the frames and the sound (the audio track, or
 *     failing that the captions), as the adapter reports from what it sent:
 *     a transcript alone is never an analysis;
 *   - it noticed no instructions inside the clip: any sign of one keeps
 *     nothing;
 *   - its six analysis fields read as an editor's save reads them
 *     (`readVideoFields`), taken one by one, so nothing else the model
 *     returned (a transcript, a note, a field of its own) is ever stored;
 *     and all six are there, so a draft never mixes with the analysis it
 *     replaces;
 *   - what is said in a moment is told briefly (`ANALYSIS_RULES`): a long
 *     line reads as a transcript, which a clip that is only embeddable may
 *     never have;
 *   - it passes the form checks of a clip saved by hand
 *     (`validateAnalysis`): every time inside the part a student is shown,
 *     the moments in order, every word with its meaning.
 *
 * Whether an event really happens in the video is for the person who
 * reviews it, and the record says so: its first limitation tells the
 * reviewer that a model drafted it and that every line is checked against
 * the video, and the row is an AI draft (`ai_draft`) until a person
 * approves it. The limits here are ours, not the Ministry's.
 */
import type { VideoFields } from "../api/types.ts";
import { validateAnalysis } from "../content/validate-video.ts";
import { VIDEO_ANALYSIS_FIELDS } from "../content/versions.ts";
import type { VideoAnalysisProvider } from "../services.ts";
import { EuError, type EuStore } from "../store.ts";
import type { EuVideoRow, IsoTime, VideoAnalysisMeta } from "../tables.ts";
import { readVideoFields } from "./content-input.ts";

export const ANALYSIS_RULES = {
  /** Analyses one editor may ask for in a window, counted from the audit log: each is a paid model call over a whole clip. */
  callsPerWindow: 10,
  windowMs: 60 * 60 * 1000,
  /** What is said in one moment, in the model's words. The longest such line of the built-in clips is 142 characters. */
  spokenMaxChars: 300,
  /** The model's own limitations: at most this many lines, each at most this long. */
  limitationsMax: 20,
  limitationMaxChars: 500,
} as const;

/** The first limitation of every model draft: what the person reviewing it is to do. */
export const MODEL_DRAFT_LIMITATION =
  "Drafted by a model, not by a person. A person checks every event, fact and word against the video, and corrects or removes what is wrong, before approving it.";

/** Added when the model read the captions and did not hear the audio track. */
export const NO_AUDIO_LIMITATION = "The model did not hear the audio track: what is said was read from the captions.";

type AnalysisField = (typeof VIDEO_ANALYSIS_FIELDS)[number];

export type AcceptedAnalysis = { ok: true; fields: Pick<EuVideoRow, AnalysisField>; meta: VideoAnalysisMeta } | { ok: false; problems: string[] };

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** The six fields, when all of them were read. */
function complete(fields: VideoFields): Pick<EuVideoRow, AnalysisField> | null {
  const { events, visual_summary, spoken_summary, main_idea, key_facts, vocabulary } = fields;
  if (events === undefined || visual_summary === undefined || spoken_summary === undefined || main_idea === undefined || key_facts === undefined || vocabulary === undefined) {
    return null;
  }
  return { events, visual_summary, spoken_summary, main_idea, key_facts, vocabulary };
}

/** The model's own limitations, without blank lines. Null when they are not a list of short lines. */
function limitationsOf(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > ANALYSIS_RULES.limitationsMax) return null;
  const lines: string[] = [];
  for (const line of value) {
    if (typeof line !== "string" || line.length > ANALYSIS_RULES.limitationMaxChars) return null;
    if (line.trim() !== "") lines.push(line.trim());
  }
  return lines;
}

/**
 * Checks a model's draft against the clip it describes, as the row is now:
 * its playback range is what every time in the draft is measured against.
 * Accepted, it returns the six analysis fields and the record of how they
 * were made; refused, the problems, and nothing of the draft is kept.
 */
export function acceptAnalysis(raw: unknown, clip: EuVideoRow, provider: Pick<VideoAnalysisProvider, "model" | "prompt_version">, now: IsoTime): AcceptedAnalysis {
  const draft = record(raw);
  if (!draft) return { ok: false, problems: ["analysis_malformed:draft"] };

  // What the model was given, as the adapter reports it. Anything but `true` is "not given".
  const inputs = record(draft.inputs);
  const frames = inputs?.frames === true;
  const audio = inputs?.audio === true;
  const captions = inputs?.captions === true;
  const refused: string[] = [];
  if (!frames) refused.push("analysis_without_frames");
  if (!audio && !captions) refused.push("analysis_without_sound");
  if (!Array.isArray(draft.injection_signals)) refused.push("analysis_malformed:injection_signals");
  else if (draft.injection_signals.length > 0) refused.push("analysis_flagged");
  if (refused.length > 0) return { ok: false, problems: refused };

  // The six fields by name, never the draft as a whole.
  const picked: Record<string, unknown> = {};
  for (const field of VIDEO_ANALYSIS_FIELDS) picked[field] = draft[field];
  let read: VideoFields;
  try {
    read = readVideoFields(picked);
  } catch (error) {
    if (error instanceof EuError) return { ok: false, problems: [`analysis_malformed:${error.code}`] };
    throw error;
  }
  const fields = complete(read);
  if (!fields) return { ok: false, problems: VIDEO_ANALYSIS_FIELDS.filter((field) => read[field] === undefined).map((field) => `analysis_malformed:${field}_missing`) };

  // An account of what is said, not a transcript of it.
  const long = fields.events.flatMap((event, index) => (event.spoken.length > ANALYSIS_RULES.spokenMaxChars ? [`analysis_spoken_too_long:${index + 1}`] : []));
  if (long.length > 0) return { ok: false, problems: long };

  const limitations = limitationsOf(draft.limitations);
  if (limitations === null) return { ok: false, problems: ["analysis_malformed:limitations"] };
  const meta: VideoAnalysisMeta = {
    basis: audio ? "multimodal_model" : "captions_and_frames",
    model: provider.model,
    prompt_version: provider.prompt_version,
    analyzed_at: now,
    limitations: [MODEL_DRAFT_LIMITATION, ...(audio ? [] : [NO_AUDIO_LIMITATION]), ...limitations],
  };

  const problems = validateAnalysis({ ...clip, ...fields, analysis_meta: meta });
  return problems.length > 0 ? { ok: false, problems } : { ok: true, fields, meta };
}

/** Whether the row holds an analysis at all: a new clip holds none until a person writes one or a model drafts one. */
export function holdsAnalysis(row: Pick<EuVideoRow, AnalysisField>): boolean {
  return row.events.length > 0 || row.key_facts.length > 0 || row.vocabulary.length > 0 || [row.visual_summary, row.spoken_summary, row.main_idea].some((text) => text.trim() !== "");
}

/** Whether the editor has asked for as many analyses as a window allows, counted from the audit log (stored, refused and failed alike). */
export async function analysesExhausted(store: EuStore, actorId: string, now: IsoTime): Promise<boolean> {
  const recent = await store.find("eu_audit_log", {
    where: { action: "content.analyze", actor_id: actorId },
    orderBy: "at",
    descending: true,
    limit: ANALYSIS_RULES.callsPerWindow,
  });
  const oldest = recent[recent.length - 1];
  return recent.length >= ANALYSIS_RULES.callsPerWindow && oldest !== undefined && Date.parse(now) - Date.parse(oldest.at) < ANALYSIS_RULES.windowMs;
}
