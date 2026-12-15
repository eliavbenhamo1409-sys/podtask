/**
 * What an evaluation may use for a given student, decided by her consent.
 *
 * Without AI consent on record no provider is handed to the pipeline at
 * all: the recording is measured by code and waits for a teacher. This is
 * the one place that decision is made, for the student's own "evaluate"
 * call and for a teacher's re-run alike.
 */
import { mayUseAi, type ConsentState } from "../consent.ts";
import type { EvaluationDeps } from "../evaluation/types.ts";
import type { EuServices } from "../services.ts";

export function evaluationDepsFor(services: Pick<EuServices, "recordings" | "evaluation">, consent: ConsentState): EvaluationDeps {
  const ai = mayUseAi(consent);
  const configured = services.evaluation;
  return {
    loadAudio: (file) => services.recordings.read(file.path),
    speech: ai ? configured.speech : null,
    assessor: ai ? configured.assessor : null,
    secondAssessor: ai ? configured.secondAssessor : undefined,
    // Without providers the versions say so, which also gives the evaluation its own input hash:
    // once consent or a provider arrives, the next run is a new evaluation, not a reused one.
    versions: ai && configured.speech && configured.assessor ? configured.versions : { engine: configured.versions.engine, prompt: "none", models: {} },
  };
}
