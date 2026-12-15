/**
 * The composition of the unit's API: every action group, the hooks that run
 * after an evaluation or a review, and the built-in content.
 *
 * The edge function and the local development gate both run THIS registry,
 * so there is one implementation of every action and one place where the
 * set of actions is declared complete.
 */
import { buildRegistry, type ActionRegistry } from "./registry.ts";
import { ACCOUNT_ACTIONS } from "../usecases/account.ts";
import { STUDENT_ACCOUNT_ACTIONS } from "../usecases/student-account.ts";
import { STUDENT_SESSION_ACTIONS } from "../usecases/student-sessions.ts";
import { STUDENT_PROJECT_ACTIONS } from "../usecases/student-project.ts";
import { STUDENT_VOICE_ACTIONS } from "../usecases/student-voice.ts";
import { TEACHER_CORE_ACTIONS } from "../usecases/teacher.ts";
import { TEACHER_CLASS_ACTIONS } from "../usecases/teacher-classes.ts";
import { TEACHER_REPORT_ACTIONS } from "../usecases/teacher-report.ts";
import { CONTENT_ACTIONS } from "../usecases/content.ts";
import type { EuHooks } from "../services.ts";
import { writeFeedback } from "../feedback.ts";
import { LEARNING_HOOKS } from "../memory/hooks.ts";

export const EU_REGISTRY: ActionRegistry = buildRegistry(
  [
    ACCOUNT_ACTIONS,
    STUDENT_ACCOUNT_ACTIONS,
    STUDENT_SESSION_ACTIONS,
    STUDENT_PROJECT_ACTIONS,
    STUDENT_VOICE_ACTIONS,
    TEACHER_CORE_ACTIONS,
    TEACHER_CLASS_ACTIONS,
    TEACHER_REPORT_ACTIONS,
    CONTENT_ACTIONS,
  ],
  // Every action of the API has its implementation: a missing one fails here, at load, not as a 404 later.
  { complete: true },
);

/**
 * After an evaluation: feedback for the student (`feedback.ts`), then the
 * learning profile, which reads the latest feedback for its goal
 * (`memory/hooks.ts`). After a teacher's decision: the learning profile.
 * A failure of one never stops the other, and neither ever fails the
 * evaluation or the decision (their callers catch).
 */
export const EU_HOOKS: EuHooks = {
  afterEvaluation: async (input) => {
    try {
      await writeFeedback(input.store, input.services, input.session, input.response);
    } catch {
      // No written feedback this time; the result and its criteria still explain the score.
    }
    await LEARNING_HOOKS.afterEvaluation(input);
  },
  afterReview: async (input) => {
    await LEARNING_HOOKS.afterReview(input);
  },
};
