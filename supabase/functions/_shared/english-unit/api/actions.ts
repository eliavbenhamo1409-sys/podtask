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
import { TEACHER_CORE_ACTIONS } from "../usecases/teacher.ts";
import type { EuHooks } from "../services.ts";
import { LEARNING_HOOKS } from "../memory/hooks.ts";

export const EU_REGISTRY: ActionRegistry = buildRegistry([ACCOUNT_ACTIONS, STUDENT_ACCOUNT_ACTIONS, STUDENT_SESSION_ACTIONS, TEACHER_CORE_ACTIONS], { complete: false });

/** After an evaluation or a teacher's decision: the learning profile follows (`memory/hooks.ts`). */
export const EU_HOOKS: EuHooks = LEARNING_HOOKS;
