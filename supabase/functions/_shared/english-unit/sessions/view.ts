/**
 * Where a session stands, and what its screen may show.
 *
 * The step is never stored: it is read off the form and the responses.
 *
 *   created                                   "ready"
 *   active, the first slot in form order
 *   whose latest attempt is not submitted:
 *     no set chosen yet                       "choose"
 *     a set chosen, its answer open           "answer"
 *   no slot left, or the session has ended    "finished"
 *
 * `buildSessionView` is a security boundary. What a mode forbids is not in
 * the object that leaves the server, so no screen has to remember to hide
 * it: a view never carries an answer key, expected elements, anything of a
 * clip beyond what plays it, written support the student did not ask for,
 * or the lead-in and questions of any slot other than the one she is at.
 * Whole content rows are loaded here and projected field by field; nothing
 * is ever spread into a view.
 *
 * A view writes nothing, with one exception: `settleSession` closes an exam
 * whose time ran out and that nobody closed.
 */
import type { ClipView, SessionStep, SessionView, SetPromptView } from "../api/types.ts";
import { COBE_EXAM } from "../cobe-structure.ts";
import { loadConsent } from "../consent.ts";
import { modePolicy, type ModePolicy } from "../modes.ts";
import { getRubric } from "../rubric-registry.ts";
import type { ResponseAvailability } from "../scoring.ts";
import type { EuServices } from "../services.ts";
import { conflict, type EuStore } from "../store.ts";
import type { EuQuestionSetRow, EuResponseRow, EuSessionRow, EuStudentRow, EuVideoRow, FormSlot, HelpAction, IsoTime, QuestionSupport, ResponseEvent } from "../tables.ts";
import type { LocalizedText, ResponseKey, SessionMode } from "../types.ts";
import { liveVoiceView, sessionPart } from "../views/shared.ts";
import { sessionRecorded } from "../voice/recorded.ts";
import { examAnswerLines, examChooseLines, examReadyLines, setLines } from "./exam-script.ts";
import { isPracticeMaterial, loadFormContent, type SetRef } from "./form.ts";
import { clockView, deadlineMs, pastGrace, recordingRules, sessionEnded } from "./rules.ts";

/* ------------------------------ where the session stands ------------------------------ */

/** The latest attempt of each answer. */
export function latestAttempts(responses: readonly EuResponseRow[]): Map<ResponseKey, EuResponseRow> {
  const latest = new Map<ResponseKey, EuResponseRow>();
  for (const response of responses) {
    const current = latest.get(response.response_key);
    if (!current || response.attempt > current.attempt) latest.set(response.response_key, response);
  }
  return latest;
}

/** Submitted, in any later state (being evaluated, evaluated, waiting for a teacher). */
export function isSubmitted(response: Pick<EuResponseRow, "status"> | null | undefined): boolean {
  return !!response && response.status !== "open";
}

/** The slot the session is at: the first in form order whose latest attempt is not submitted. */
export function currentSlot(form: readonly FormSlot[], latest: ReadonlyMap<ResponseKey, EuResponseRow>): FormSlot | null {
  return form.find((slot) => !isSubmitted(latest.get(slot.response))) ?? null;
}

/** A response row as it is first written: open, nothing recorded, nothing known. */
export function blankResponse(
  store: Pick<EuStore, "newId">,
  session: Pick<EuSessionRow, "id" | "student_id">,
  key: ResponseKey,
  ref: SetRef,
  attempt: number,
  now: IsoTime,
): EuResponseRow {
  return {
    id: store.newId(),
    session_id: session.id,
    student_id: session.student_id,
    response_key: key,
    question_set_id: ref.question_set_id,
    content_version: ref.content_version,
    attempt,
    files: [],
    signal: null,
    assistance: { level: "independent", events: [] },
    log: [],
    // Decided when the answer is submitted, from what the server saw (`availability.ts`). Nothing reads it while the answer is open.
    availability: "recorded",
    review_requested: null,
    status: "open",
    claimed_at: null,
    current_evaluation_id: null,
    created_at: now,
    submitted_at: null,
  };
}

/**
 * Closes one slot's answer as submitted with the given outcome, creating the
 * row when the slot was never reached. A Part A slot that was never chosen
 * is recorded against the first offered set; the form itself is not touched.
 */
export async function closeSlot(
  store: EuStore,
  session: Pick<EuSessionRow, "id" | "student_id">,
  slot: FormSlot,
  row: EuResponseRow | null,
  outcome: { availability: ResponseAvailability; event: ResponseEvent["type"] | null; detail?: string },
  now: IsoTime,
): Promise<void> {
  const events: ResponseEvent[] = outcome.event ? [{ type: outcome.event, at: now, ...(outcome.detail ? { detail: outcome.detail } : {}) }] : [];
  if (row) {
    await store.update(
      "eu_responses",
      row.id,
      { log: [...row.log, ...events], availability: outcome.availability, status: "submitted", submitted_at: now },
      { status: "open" },
    );
    return;
  }
  const ref = slot.chosen ?? slot.offered[0];
  if (!ref) return;
  await store.insert("eu_responses", {
    ...blankResponse(store, session, slot.response, ref, 1, now),
    log: events,
    availability: outcome.availability,
    status: "submitted",
    submitted_at: now,
  });
}

/** Every slot without a submitted answer is closed as a technical failure: a session that disappeared is never a zero. */
async function closeInterrupted(store: EuStore, session: EuSessionRow, now: IsoTime): Promise<void> {
  const latest = latestAttempts(await store.find("eu_responses", { where: { session_id: session.id } }));
  for (const slot of session.form) {
    const row = latest.get(slot.response) ?? null;
    if (isSubmitted(row)) continue;
    await closeSlot(store, session, slot, row, { availability: "technical_failure", event: "session_interrupted" }, now);
  }
}

/**
 * Called at the start of every session action and view. An exam whose time
 * ran out more than the grace ago, and that is still running, was not closed
 * by its browser: it becomes "interrupted", and whatever was not submitted
 * is recorded as a technical failure, whether or not a file had arrived.
 * Only an answer the student herself submitted is assessed.
 *
 * Returns the same object when nothing changed.
 */
export async function settleSession(store: EuStore, session: EuSessionRow, now: IsoTime): Promise<EuSessionRow> {
  if (session.status === "interrupted") {
    // Finishes a settlement that was cut short after the session row was written.
    await closeInterrupted(store, session, now);
    return session;
  }
  if (session.status !== "active" || !pastGrace(session, now)) return session;
  const deadline = deadlineMs(session);
  const endedAt = deadline === null ? now : new Date(deadline).toISOString();
  // The session row first, and only if it is still active: two callers cannot both settle it.
  const interrupted = await store.update("eu_sessions", session.id, { status: "interrupted", ended_at: endedAt }, { status: "active" });
  if (!interrupted) return (await store.get("eu_sessions", session.id)) ?? session;
  await closeInterrupted(store, interrupted, now);
  return interrupted;
}

/**
 * The sessions as they stand now, in the order given: `settleSession` for
 * every one that has not ended. A list of a student's sessions (hers or her
 * teacher's) reads them through this, so that both show an exam whose time
 * ran out the same way.
 */
export async function settleSessions(store: EuStore, sessions: readonly EuSessionRow[], now: IsoTime): Promise<EuSessionRow[]> {
  const out: EuSessionRow[] = [];
  for (const session of sessions) out.push(sessionEnded(session) ? session : await settleSession(store, session, now));
  return out;
}

/* ------------------------------ what a student may see ------------------------------ */

/**
 * The label of a set's topic. The topic taxonomy is not part of the
 * committed contract yet, so there is no label to give; this is the one
 * place to wire it.
 */
function topicLabel(_set: Pick<EuQuestionSetRow, "part" | "topic">): LocalizedText | null {
  return null;
}

/**
 * The confidential bank is exam material. Its questions never leave the
 * server in another mode, even for a set that was moved there after the
 * session was built.
 */
export function mayShowPrompt(set: Pick<EuQuestionSetRow, "bank">, mode: SessionMode): boolean {
  return set.bank !== "confidential" || mode === "exam";
}

/** A set as a student sees it: the lead-in and the two questions, field by field. */
export function promptView(set: EuQuestionSetRow, mode: SessionMode): SetPromptView {
  if (!mayShowPrompt(set, mode)) throw conflict("content_withdrawn");
  return setFields(set);
}

/**
 * The lead-in and the two questions of a set, field by field, whatever its
 * bank. Students get it only through `promptView`; a teacher gets it for
 * the set her student answered, which she needs in order to grade.
 */
export function setFields(set: EuQuestionSetRow): SetPromptView {
  return {
    set_id: set.id,
    intro: set.intro,
    questions: [set.questions[0], set.questions[1]],
    keywords: set.keywords ? [[...set.keywords[0]], [...set.keywords[1]]] : null,
    topic: topicLabel(set),
    sensitive: set.sensitive,
  };
}

/**
 * How the questions of a session are put on screen: by the mode's policy,
 * unless a teacher set for this student that the wording stays visible.
 */
export function questionTextFor(policy: Pick<ModePolicy, "questionText">, student: Pick<EuStudentRow, "accommodations"> | null): "shown" | "keywords" {
  if (policy.questionText === "shown") return "shown";
  return student && student.accommodations.question_text === true ? "shown" : "keywords";
}

/**
 * Whether the clip's own captions may be turned on: in learning and
 * practice, yes; in a simulation, which shows no captions, only when a
 * teacher set it for this student as an accommodation.
 */
export function clipCaptionsFor(mode: SessionMode, student: Pick<EuStudentRow, "accommodations"> | null): boolean {
  if (mode !== "exam") return true;
  return !!student && student.accommodations.clip_captions === true;
}

/** What the player needs, field by field. Nothing of the clip's analysis. */
export function clipView(video: EuVideoRow): ClipView {
  return {
    video_id: video.id,
    provider: video.provider,
    provider_ref: video.provider_ref,
    title: video.title,
    creator: video.creator,
    source_url: video.source_url,
    start: video.playback_start,
    end: video.playback_end,
  };
}

/** The written support the student asked for on this answer, and no more. Null in a mode without support. */
export function revealedSupport(
  policy: Pick<ModePolicy, "support">,
  support: QuestionSupport | null,
  events: ReadonlyArray<{ action: HelpAction }>,
): Partial<QuestionSupport> | null {
  if (!policy.support || !support) return null;
  const shown: Partial<QuestionSupport> = {};
  if (events.some((event) => event.action === "explain_question")) shown.simpler = [support.simpler[0], support.simpler[1]];
  if (events.some((event) => event.action === "help")) {
    shown.ideas = [...support.ideas];
    shown.language = [...support.language];
  }
  return Object.keys(shown).length > 0 ? shown : null;
}

/** Nothing is waiting for an assessment that has not run yet. */
function resultsReady(session: Pick<EuSessionRow, "mode">, latest: ReadonlyMap<ResponseKey, EuResponseRow>): boolean {
  if (!modePolicy(session.mode).assessed) return true;
  for (const response of latest.values()) {
    if (response.status === "submitted" || response.status === "evaluating") return false;
  }
  return true;
}

export interface ViewContext {
  store: EuStore;
  services: Pick<EuServices, "voice" | "sha256">;
}

export async function buildSessionView(ctx: ViewContext, session: EuSessionRow, now: IsoTime): Promise<SessionView> {
  const { store } = ctx;
  const policy = modePolicy(session.mode);
  // Exam mode: fixed lines, read as written. Elsewhere only the set itself is read.
  const scripted = session.mode === "exam";
  const [consent, responses, content, student] = await Promise.all([
    loadConsent(store, session.student_id),
    store.find("eu_responses", { where: { session_id: session.id } }),
    loadFormContent(store, session.form),
    store.get("eu_students", session.student_id),
  ]);
  const latest = latestAttempts(responses);
  const current = session.status === "active" ? currentSlot(session.form, latest) : null;

  let step: SessionStep;
  if (session.status === "created") {
    step = { kind: "ready", say: scripted ? examReadyLines(session.time_limit_seconds ?? 0) : [] };
  } else if (!current) {
    step = { kind: "finished", results_ready: resultsReady(session, latest) };
  } else if (!current.chosen) {
    const offered: EuQuestionSetRow[] = [];
    for (const ref of current.offered) {
      const set = content.sets.get(ref.question_set_id);
      if (set) offered.push(set);
    }
    if (offered.length === 0) throw conflict("content_withdrawn");
    const options = offered.map((set) => promptView(set, session.mode));
    step = { kind: "choose", response: current.response, say: scripted ? examChooseLines(offered) : offered.flatMap(setLines), options };
  } else {
    const open = latest.get(current.response);
    const set = content.sets.get(current.chosen.question_set_id);
    if (!set) throw conflict("content_withdrawn");
    if (!open || open.status !== "open") {
      // The answer of this slot was never opened (a call was cut short). A view creates nothing:
      // it shows the step whose one action, "begin", opens the answer.
      step = { kind: "ready", say: [] };
    } else {
      const video = current.video ? (content.videos.get(current.video.video_id) ?? null) : null;
      const prompt = promptView(set, session.mode);
      step = {
        kind: "answer",
        response: current.response,
        response_id: open.id,
        attempt: open.attempt,
        say: scripted ? examAnswerLines(current.response, set) : setLines(set),
        set: prompt,
        clip: video ? clipView(video) : null,
        replay: !scripted || (video !== null && COBE_EXAM.clipMayBeReplayed),
        rules: recordingRules(getRubric(session.rubric_id), current.response),
        files: open.files.length,
        support: revealedSupport(policy, set.support, open.assistance.events),
        help_used: open.assistance.events.map((event) => event.action),
      };
    }
  }

  return {
    id: session.id,
    mode: session.mode,
    kind: session.kind,
    status: session.status,
    unit_level: session.unit_level,
    part: sessionPart(session),
    goal: session.goal,
    help: [...policy.help],
    question_text: questionTextFor(policy, student),
    clip_captions: clipCaptionsFor(session.mode, student),
    // One voice from the first line to the last: the recorded one only when every line this simulation reads was recorded before it was created.
    recorded_reading: scripted && (session.status === "created" || session.status === "active") && (await sessionRecorded(store, ctx.services, session, content.sets)),
    voice: liveVoiceView(session.mode, consent, ctx.services),
    practice_material: isPracticeMaterial(session.form, content),
    clock: clockView(session, now),
    progress: session.form.map((slot) => ({
      response: slot.response,
      state: isSubmitted(latest.get(slot.response)) ? "done" : current !== null && current.response === slot.response ? "current" : "upcoming",
    })),
    step,
  };
}
