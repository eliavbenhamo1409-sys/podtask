/**
 * A teacher's side of the unit, the core: opening a class and its join
 * code, the school's consent, and reviewing answers (the queue, one answer
 * with everything it rests on, a decision, a new run of the assessment).
 *
 * Every action reaches a student only through the scope rules
 * (`api/scope.ts`): a student the teacher teaches now, an active member of
 * one of her active classes, of the same school. Any other id is answered
 * like an id that does not exist.
 *
 * The audit log gets a row for every listen (before the recording or the
 * transcript is handed over), every decision, every new run, every consent
 * recorded or withdrawn and every change to a class. It holds who did what
 * to which row, never the content: no grades, no words of a student.
 */
import { audit } from "../api/audit.ts";
import { defineAction, type ActionContext, type RegisteredAction } from "../api/registry.ts";
import { actorOf, teacherClass, teacherClassStudents, teacherResponse, teacherRoster, teacherSchool, teacherStudent } from "../api/scope.ts";
import type { Grade, ReviewQueueView, TeacherResponseView } from "../api/types.ts";
import * as v from "../api/validate.ts";
import { formatJoinCode, hashJoinCode, newJoinCode } from "../classes/code.ts";
import { CONSENT_NOTICE_VERSION, loadConsent, schoolMayRecordAi } from "../consent.ts";
import { modePolicy } from "../modes.ts";
import { decideReview, readReviewInput, responseInForce } from "../review/decide.ts";
import { loadReviewQueue, REVIEW_QUEUE_LIMIT } from "../review/queue.ts";
import { getRubric } from "../rubric-registry.ts";
import { EU_LIMITS } from "../services.ts";
import { clipView, setFields } from "../sessions/view.ts";
import { brokenUniqueRule, conflict, notFound, type EuStore } from "../store.ts";
import type { EuClassRow, EuResponseRow, EuSessionRow, IsoTime } from "../tables.ts";
import { BAND_KEYS, CRITERION_KEYS, UNIT_LEVELS } from "../types.ts";
import { evaluationDepsFor } from "./evaluation-deps.ts";
import { evaluateStoredResponse, evaluationStalled } from "./evaluation.ts";

type Ctx = ActionContext;

const GRADES = [10, 11, 12] as const;
/** A new code clashes with a code in use about once in 10^11 tries; a few tries are plenty. */
const JOIN_CODE_TRIES = 3;
/** The most students one record of the school's consent covers (a large class, with room). */
const CONSENT_BATCH_MAX = 200;

/* ------------------------------ input ------------------------------ */

export function className(value: unknown): string {
  return v.text(value, "name", { min: 1, max: 80 });
}

function gradeInput(value: unknown): Grade {
  return v.nullable(value, (x) => v.oneOf(x, "grade", GRADES));
}

export function classIdInput(raw: unknown): { class_id: string } {
  return { class_id: v.uuid(v.object(raw).class_id, "class_id") };
}

function responseIdInput(raw: unknown): { response_id: string } {
  return { response_id: v.uuid(v.object(raw).response_id, "response_id") };
}

/* ------------------------------ shared steps ------------------------------ */

/** A class that still takes students, codes and consent. Her own archived class is no secret to her, so it is named. */
export function stillActive(klass: EuClassRow): EuClassRow {
  if (klass.status !== "active") throw conflict("class_archived");
  return klass;
}

/**
 * Writes a class with a new join code that no other class holds, and
 * returns the code. The code is shown this once; only its hash is kept.
 */
async function withNewJoinCode<T>(ctx: Ctx, write: (hash: string) => Promise<T>): Promise<{ code: string; written: T }> {
  for (let attempt = 1; ; attempt++) {
    const code = newJoinCode(ctx.services);
    try {
      return { code, written: await write(await hashJoinCode(ctx.services, code)) };
    } catch (error) {
      if (attempt < JOIN_CODE_TRIES && brokenUniqueRule(error) === "eu_classes_join_code") continue;
      throw error;
    }
  }
}

/** Whether this is the attempt that counts: the latest one of its slot in the session (the one the results show). */
async function isLatestAttempt(store: EuStore, response: EuResponseRow): Promise<boolean> {
  const attempts = await store.find("eu_responses", { where: { session_id: response.session_id, response_key: response.response_key } });
  return attempts.every((other) => other.attempt <= response.attempt);
}

/**
 * Whether asking for a new run would do anything for this answer now (the
 * screen shows the action only then). It does when no assessment ever ran,
 * when a run died, and, with AI consent and a configured provider, to
 * replace the assessment in force by a new automatic one.
 */
function rerunWouldRun(
  response: EuResponseRow,
  session: Pick<EuSessionRow, "mode">,
  facts: { latest: boolean; aiReady: boolean; now: IsoTime },
): boolean {
  if (!modePolicy(session.mode).assessed || !facts.latest || response.status === "open") return false;
  if (response.status === "evaluating") return evaluationStalled(response, session, facts.now);
  if (response.current_evaluation_id === null) return true;
  return facts.aiReady && response.files.length > 0;
}

function rubricView(rubricId: string): TeacherResponseView["rubric"] {
  const rubric = getRubric(rubricId);
  return {
    id: rubric.id,
    level: rubric.level,
    criteria: CRITERION_KEYS.map((key) => ({
      key,
      weight: rubric.criteria[key].weightPercent,
      bands: BAND_KEYS.map((band) => ({ band, min: rubric.bands[band].min, max: rubric.bands[band].max, descriptor: [...rubric.criteria[key].descriptors[band].points] })),
    })),
    zero_conditions: [...rubric.deductions.zeroConditions],
  };
}

/* ------------------------------ the actions ------------------------------ */

export const TEACHER_CORE_ACTIONS: RegisteredAction[] = [
  defineAction("teacher.class_create", {
    input: (raw) => {
      const o = v.object(raw);
      return { name: className(o.name), unit_level: v.oneOf(o.unit_level, "unit_level", UNIT_LEVELS), grade: gradeInput(o.grade) };
    },
    // A class ties students to a school: a teacher without one cannot open a class.
    scope: async (ctx) => teacherSchool(ctx),
    handler: async (ctx, input, school) => {
      const { store } = ctx;
      const teacher = actorOf(ctx).userId;
      const { code, written } = await withNewJoinCode(ctx, async (hash) => {
        const now = store.now();
        return await store.insert("eu_classes", {
          id: store.newId(),
          institution_id: school,
          teacher_id: teacher,
          name: input.name,
          unit_level: input.unit_level,
          grade: input.grade,
          join_code_hash: hash,
          status: "active",
          created_at: now,
          updated_at: now,
        });
      });
      await audit(ctx, { action: "class.create", role: "teacher", target: "eu_class", id: written.id });
      return { class_id: written.id, join_code: formatJoinCode(code) };
    },
  }),

  defineAction("teacher.class_code_reset", {
    input: classIdInput,
    scope: async (ctx, input) => stillActive(await teacherClass(ctx, input.class_id)),
    handler: async (ctx, _input, klass) => {
      const { store } = ctx;
      // The old code stops working at once: students who already joined stay, nobody new joins with it.
      const { code } = await withNewJoinCode(ctx, async (hash) => {
        const updated = await store.update("eu_classes", klass.id, { join_code_hash: hash, updated_at: store.now() }, { status: "active" });
        if (!updated) throw conflict("class_archived");
        return updated;
      });
      await audit(ctx, { action: "class.code_reset", role: "teacher", target: "eu_class", id: klass.id });
      return { join_code: formatJoinCode(code) };
    },
  }),

  defineAction("teacher.consent_record", {
    input: (raw) => {
      const o = v.object(raw);
      const ids = v.list(o.student_ids, "student_ids", (x) => v.uuid(x, "student_ids"), { min: 1, max: CONSENT_BATCH_MAX });
      return { class_id: v.uuid(o.class_id, "class_id"), student_ids: [...new Set(ids)], reference: v.text(o.reference, "reference", { min: 3, max: 200 }) };
    },
    scope: async (ctx, input) => {
      const klass = stillActive(await teacherClass(ctx, input.class_id));
      return { klass, students: await teacherClassStudents(ctx, klass, input.student_ids) };
    },
    handler: async (ctx, input, { klass, students }) => {
      const { store } = ctx;
      const teacher = actorOf(ctx).userId;
      let recorded = 0;
      for (const student of students) {
        // Never over a "no" of the student or a guardian, and nothing to add to a "yes" (`consent.ts`).
        if (!schoolMayRecordAi(await store.find("eu_consents", { where: { student_id: student.user_id } }))) continue;
        await store.insert("eu_consents", {
          id: store.newId(),
          student_id: student.user_id,
          scope: "ai_processing",
          decision: "granted",
          basis: "school",
          notice_version: CONSENT_NOTICE_VERSION,
          recorded_by: teacher,
          // The school's own reference to the guardians' consent it holds (a file, a form, a date).
          evidence: { reference: input.reference },
          created_at: store.now(),
        });
        await audit(ctx, { action: "consent.record", role: "teacher", target: "eu_student", id: student.user_id, details: { scope: "ai_processing", basis: "school", class_id: klass.id } });
        recorded += 1;
      }
      return { recorded };
    },
  }),

  defineAction("teacher.consent_withdraw", {
    input: (raw) => ({ student_id: v.uuid(v.object(raw).student_id, "student_id") }),
    scope: (ctx, input) => teacherStudent(ctx, input.student_id),
    handler: async (ctx, _input, { student }) => {
      const { store } = ctx;
      const state = await loadConsent(store, student.user_id);
      if (state.ai !== "withdrawn") {
        // Takes effect at once: nothing of hers is sent to an AI service from the next call on.
        await store.insert("eu_consents", {
          id: store.newId(),
          student_id: student.user_id,
          scope: "ai_processing",
          decision: "withdrawn",
          basis: "school",
          notice_version: CONSENT_NOTICE_VERSION,
          recorded_by: actorOf(ctx).userId,
          evidence: {},
          created_at: store.now(),
        });
        await audit(ctx, { action: "consent.withdraw", role: "teacher", target: "eu_student", id: student.user_id, details: { scope: "ai_processing", basis: "school", was: state.ai } });
      }
      return { ok: true as const };
    },
  }),

  defineAction("teacher.review_queue", {
    input: v.nothing,
    scope: (ctx) => teacherRoster(ctx),
    handler: async (ctx, _input, roster): Promise<ReviewQueueView> => {
      const { store } = ctx;
      const entries = (await loadReviewQueue(store, [...roster.students.keys()], store.now())).slice(0, REVIEW_QUEUE_LIMIT);
      const names = await store.displayNames([...new Set(entries.map((entry) => entry.response.student_id))]);
      return {
        items: entries.map((entry) => ({
          response_id: entry.response.id,
          session_id: entry.session.id,
          student_id: entry.response.student_id,
          student_name: names[entry.response.student_id] ?? null,
          class_name: roster.students.get(entry.response.student_id)?.class.name ?? null,
          session_kind: entry.session.kind,
          response: entry.response.response_key,
          submitted_at: entry.response.submitted_at,
          reasons: [...entry.reasons],
        })),
      };
    },
  }),

  defineAction("teacher.response_view", {
    input: responseIdInput,
    scope: (ctx, input) => teacherResponse(ctx, input.response_id),
    handler: async (ctx, _input, { response, session, student }): Promise<TeacherResponseView> => {
      const { store, services } = ctx;
      const now = store.now();
      const set = await store.get("eu_question_sets", response.question_set_id);
      if (!set) throw notFound("question_set_not_found");
      const video = set.part === "C" && set.video_id ? await store.get("eu_videos", set.video_id) : null;
      const evaluation = response.current_evaluation_id ? await store.get("eu_evaluations", response.current_evaluation_id) : null;
      const reviews = await store.find("eu_reviews", { where: { response_id: response.id }, orderBy: "created_at" });
      const names = await store.displayNames([student.user_id, ...new Set(reviews.map((review) => review.reviewer_id))]);
      const deps = evaluationDepsFor(services, await loadConsent(store, student.user_id));
      const latest = await isLatestAttempt(store, response);

      // Her voice and her words are handed over only after the log says who asked (the notice promises it).
      const transcript = evaluation !== null && evaluation.transcript.length > 0;
      if (response.files.length > 0 || transcript) {
        await audit(ctx, {
          action: "recording.access",
          role: "teacher",
          target: "eu_response",
          id: response.id,
          details: { student_id: student.user_id, files: response.files.length, transcript },
        });
      }
      const recordings: TeacherResponseView["recordings"] = [];
      for (const [index, file] of response.files.entries()) {
        recordings.push({ index, url: await services.recordings.signedUrl(file.path, EU_LIMITS.recordingUrlSeconds), duration_ms: file.duration_ms });
      }

      return {
        student: { id: student.user_id, name: names[student.user_id] ?? null },
        session: { id: session.id, kind: session.kind, mode: session.mode, unit_level: session.unit_level, rubric_id: session.rubric_id, started_at: session.started_at, ended_at: session.ended_at },
        response: {
          id: response.id,
          response: response.response_key,
          attempt: response.attempt,
          submitted_at: response.submitted_at,
          status: response.status,
          log: response.log,
          help: response.assistance.events.map((event) => event.action),
          review_requested: response.review_requested,
        },
        // The set her student answered, whatever its bank: grading needs it.
        set: { ...setFields(set), answer_key: set.answer_key },
        clip: video ? clipView(video) : null,
        recordings,
        evaluation,
        rubric: rubricView(session.rubric_id),
        in_force: await responseInForce(store, session, response),
        reviews: reviews.map((review) => ({ ...review, reviewer_name: names[review.reviewer_id] ?? null })),
        can_rerun: rerunWouldRun(response, session, { latest, aiReady: deps.speech !== null && deps.assessor !== null, now }),
      };
    },
  }),

  defineAction("teacher.review_decide", {
    input: readReviewInput,
    scope: (ctx, input) => teacherResponse(ctx, input.response_id),
    handler: async (ctx, input, { response, session }) => {
      const { store, services } = ctx;
      if (!modePolicy(session.mode).assessed) throw conflict("learning_is_never_scored");
      if (!(await isLatestAttempt(store, response))) throw conflict("attempt_superseded");
      const outcome = await decideReview(store, actorOf(ctx).userId, { response, session }, input);
      await audit(ctx, {
        action: "review.decide",
        role: "teacher",
        target: "eu_response",
        id: response.id,
        details: { decision: input.decision, evaluation_id: input.evaluation_id, review_id: outcome.review.id },
      });
      try {
        await ctx.hooks.afterReview({ store, services, session, response: outcome.response });
      } catch {
        // Learning evidence follows a decision; its failure never undoes the decision.
      }
      return { in_force: await responseInForce(store, session, outcome.response) };
    },
  }),

  defineAction("teacher.evaluation_rerun", {
    input: responseIdInput,
    scope: (ctx, input) => teacherResponse(ctx, input.response_id),
    handler: async (ctx, _input, { response, session, student }) => {
      const { store, services } = ctx;
      if (response.status === "open") throw conflict("answer_not_submitted");
      if (!modePolicy(session.mode).assessed) return { status: "skipped" as const };
      if (!(await isLatestAttempt(store, response))) throw conflict("attempt_superseded");
      // What the run may use is decided by her consent, as for her own call.
      const deps = evaluationDepsFor(services, await loadConsent(store, student.user_id));
      // A new run replaces what is in force (a teacher's decision included) only when an automatic
      // assessment can actually run. Otherwise the call starts an assessment that never ran, finishes
      // one that died, and leaves everything else as it is.
      const force = deps.speech !== null && deps.assessor !== null && response.files.length > 0 && response.current_evaluation_id !== null;
      const result = await evaluateStoredResponse(store, deps, response.id, { force });
      const ran = result.status === "evaluated" && !result.reused;
      await audit(ctx, { action: "evaluation.rerun", role: "teacher", target: "eu_response", id: response.id, details: { status: result.status, new_run: ran } });
      if (result.status === "evaluated" && ran) {
        try {
          const evaluated = (await store.get("eu_responses", response.id)) ?? response;
          await ctx.hooks.afterEvaluation({ store, services, session, response: evaluated, evaluation: result.evaluation });
        } catch {
          // Feedback and learning evidence follow an evaluation; their failure never fails it.
        }
      }
      return { status: result.status };
    },
  }),
];
