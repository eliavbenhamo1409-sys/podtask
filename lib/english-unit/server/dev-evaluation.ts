import "server-only";
/**
 * Which assessment an answer gets in the local development gate.
 *
 * With the developer's own key in `.env.local` (`EU_DEV_OPENAI_API_KEY`),
 * an answer whose recording arrived from the browser is transcribed and
 * assessed by the real providers (`evaluation/openai-assessor.ts`): what is
 * graded is what was said. Everything else keeps the script of
 * `dev-world.ts`, which gives every answer the same transcript and grades:
 * - with no key;
 * - the answers the seeds make, whose "recordings" are tones made by code.
 *   Sent to a provider they would come back as "no words heard" and change
 *   the states a seed exists to show;
 * - an answer recorded before the world kept track of uploads (a world
 *   built by an earlier version of this file): record a new one.
 *
 * The choice is made for each call (`student.evaluate`,
 * `teacher.response_view`, `teacher.evaluation_rerun`: the three actions
 * that hand an evaluation its providers, each by `response_id`), on a copy
 * of the services, so that two calls at once never see each other's choice.
 *
 * Only `dev-world.ts` imports this module, inside the gate: a production
 * build has none of it. The key goes to the provider and nowhere else.
 */
import type { EvaluationService } from "@/supabase/functions/_shared/english-unit/services.ts";
import type { EuStore } from "@/supabase/functions/_shared/english-unit/store.ts";
import { openAiEvaluation } from "@/supabase/functions/_shared/english-unit/evaluation/openai-assessor.ts";
import { devKey, telling } from "./dev-voice";

let current: { key: string; service: EvaluationService } | null = null;

/** The real providers for the key set now, or null with no key. */
function realEvaluation(): EvaluationService | null {
  const key = devKey();
  if (!key) {
    current = null;
    return null;
  }
  if (!current || current.key !== key) current = { key, service: openAiEvaluation({ apiKey: key, fetch: telling("assessment") }) };
  return current.service;
}

function responseIdOf(input: unknown): string | null {
  if (typeof input !== "object" || input === null) return null;
  const id = (input as { response_id?: unknown }).response_id;
  return typeof id === "string" ? id : null;
}

/**
 * The evaluation this call may hand over: the real one for an answer every
 * file of which arrived through the browser's upload (`uploads`, by path),
 * the scripted one otherwise.
 */
export async function evaluationForCall(store: EuStore, scripted: EvaluationService, uploads: ReadonlySet<string>, input: unknown): Promise<EvaluationService> {
  const responseId = responseIdOf(input);
  if (!responseId) return scripted;
  const real = realEvaluation();
  if (!real) return scripted;
  const response = await store.get("eu_responses", responseId).catch(() => null);
  if (!response || response.files.length === 0) return scripted;
  return response.files.every((file) => uploads.has(file.path)) ? real : scripted;
}
