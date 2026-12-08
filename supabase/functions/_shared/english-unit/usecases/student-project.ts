/**
 * Her project (Part B): what she writes about it, the document she uploads,
 * the analysis that reads it, and her corrections of what it found. What is
 * kept, and what a model may read, is decided in `project/facts.ts`.
 *
 * Nothing here is needed to practise: Part B works with no project at all,
 * and with whatever she has given so far.
 *
 *  - Uploading a document needs the notice on record, as recording does.
 *  - The analysis sends her document to an AI service, so it needs the same
 *    AI consent as her voice, and a configured provider. Without them she
 *    writes her project in by hand, and Aria uses that.
 *  - A new document is uploaded to the slot the one in use is not in
 *    (uploads overwrite), and replaces it only when committed. Every path a
 *    document of the project can have is removed with the project and with
 *    her data, so a file uploaded and never committed goes too.
 *  - The analysis claims the row with its start time in `analysis_meta`, a
 *    field only the analysis writes: her edits while it runs never cost its
 *    result, a document committed meanwhile does, and a claim left behind
 *    by a run that died is taken over after `analysisStaleMs`.
 */
import { audit } from "../api/audit.ts";
import { defineAction, type ActionContext, type RegisteredAction } from "../api/registry.ts";
import { ownStudent } from "../api/scope.ts";
import type { ProjectView } from "../api/types.ts";
import * as v from "../api/validate.ts";
import { loadConsent, mayUseAi, type ConsentState } from "../consent.ts";
import {
  analysisText,
  documentTypeOf,
  judgeAnalysis,
  projectDocumentPaths,
  projectReady,
  PROJECT_CORRECTION_FIELDS,
  PROJECT_DETAIL_FIELDS,
  PROJECT_DOCUMENT_MIMES,
  PROJECT_RULES,
  readable,
  uploadPath,
  uploadPaths,
} from "../project/facts.ts";
import { EU_LIMITS, type ProjectAnalysisProvider } from "../services.ts";
import { brokenUniqueRule, conflict, forbidden, invalid, type EuStore } from "../store.ts";
import type { EuProjectRow, IsoTime, ProjectCorrection, ProjectDetails } from "../tables.ts";

type Ctx = ActionContext;
type Blocker = NonNullable<ProjectView["analysis_blocker"]>;
type Gate = { ok: true; provider: ProjectAnalysisProvider; project: EuProjectRow; path: string } | { ok: false; blocker: Blocker };

/* ------------------------------ shared steps ------------------------------ */

async function ownProject(store: EuStore, studentId: string): Promise<EuProjectRow | null> {
  return (await store.find("eu_projects", { where: { student_id: studentId }, limit: 1 }))[0] ?? null;
}

/** Her project row, made empty the first time she needs one. Two first calls at once make one row (a unique index). */
async function ensureProject(store: EuStore, studentId: string): Promise<EuProjectRow> {
  const found = await ownProject(store, studentId);
  if (found) return found;
  const now = store.now();
  try {
    return await store.insert("eu_projects", {
      id: store.newId(),
      student_id: studentId,
      title: "",
      details: {},
      document_path: null,
      document_name: null,
      analysis_status: "none",
      facts: [],
      analysis_meta: null,
      corrections: [],
      created_at: now,
      updated_at: now,
    });
  } catch (error) {
    if (brokenUniqueRule(error) !== "eu_projects_student") throw error;
    const made = await ownProject(store, studentId);
    if (!made) throw error;
    return made;
  }
}

/** An analysis is under way: claimed, and not so long ago that it must have died. */
function analysisRunning(project: EuProjectRow, now: IsoTime): boolean {
  if (project.analysis_status !== "pending" || !project.analysis_meta) return false;
  return Date.parse(now) - Date.parse(project.analysis_meta.analyzed_at) < PROJECT_RULES.analysisStaleMs;
}

/** Whether the analysis may run now, and for what. The same rule for the view and for the action. */
function analysisGate(consent: ConsentState, provider: ProjectAnalysisProvider | null, project: EuProjectRow | null, now: IsoTime): Gate {
  if (!consent.notice) return { ok: false, blocker: "notice_not_read" };
  if (consent.ai !== "granted") return { ok: false, blocker: "no_ai_consent" };
  if (!provider) return { ok: false, blocker: "analysis_not_configured" };
  if (!project || project.document_path === null) return { ok: false, blocker: "no_document" };
  if (analysisRunning(project, now)) return { ok: false, blocker: "analysis_running" };
  // Analysed already: a new analysis comes with a new document.
  if (project.analysis_status === "ready" || project.analysis_status === "flagged") return { ok: false, blocker: "already_analyzed" };
  return { ok: true, provider, project, path: project.document_path };
}

/** Her project screen. `row` is the project as just written; omitted, it is read. */
async function projectView(ctx: Ctx, studentId: string, row?: EuProjectRow | null): Promise<ProjectView> {
  const { store, services } = ctx;
  const [consent, project] = await Promise.all([loadConsent(store, studentId), row === undefined ? ownProject(store, studentId) : row]);
  const gate = analysisGate(consent, services.projectAnalysis, project, store.now());
  return {
    // Never the storage path, and never what an analysis noticed in the file.
    project: project
      ? {
          id: project.id,
          title: project.title,
          details: project.details,
          document_name: project.document_name,
          analysis_status: project.analysis_status,
          facts: project.facts,
          corrections: project.corrections,
          updated_at: project.updated_at,
        }
      : null,
    analysis_available: mayUseAi(consent) && services.projectAnalysis !== null,
    analysis_blocker: gate.ok ? null : gate.blocker,
    analysis_problem: project && project.analysis_status === "failed" ? (project.analysis_meta?.problem ?? "error") : null,
    ready_for_practice: projectReady(project),
  };
}

/** The details she sends: only our fields, each her own text; empty ones are dropped. */
function detailsInput(raw: unknown): ProjectDetails {
  const o = v.object(raw, "details");
  const out: ProjectDetails = {};
  for (const key of Object.keys(o)) {
    const field = PROJECT_DETAIL_FIELDS.find((known) => known === key);
    if (!field) throw invalid("details_unknown_field");
    if (o[key] === undefined || o[key] === null) continue;
    const value = v.text(o[key], `details_${field}`, { max: PROJECT_RULES.detailMaxChars });
    if (value !== "") out[field] = value;
  }
  return out;
}

/* ------------------------------ the actions ------------------------------ */

export const STUDENT_PROJECT_ACTIONS: RegisteredAction[] = [
  defineAction("student.project_view", {
    input: v.nothing,
    scope: (ctx) => ownStudent(ctx),
    handler: async (ctx, _input, student) => await projectView(ctx, student.user_id),
  }),

  defineAction("student.project_save", {
    input: (raw) => {
      const o = v.object(raw);
      return { title: v.text(o.title, "title", { max: PROJECT_RULES.titleMaxChars }), details: detailsInput(o.details) };
    },
    scope: (ctx) => ownStudent(ctx),
    handler: async (ctx, input, student) => {
      const { store } = ctx;
      // Nothing to keep, and nothing kept yet: no empty project is made.
      if (input.title === "" && Object.keys(input.details).length === 0 && !(await ownProject(store, student.user_id))) return await projectView(ctx, student.user_id, null);
      const project = await ensureProject(store, student.user_id);
      // Title and details are replaced as a whole: the screen sends all of them. Nothing else of the row changes.
      const saved = await store.update("eu_projects", project.id, { title: input.title, details: input.details, updated_at: store.now() });
      return await projectView(ctx, student.user_id, saved);
    },
  }),

  defineAction("student.project_document_start", {
    input: (raw) => {
      const o = v.object(raw);
      return {
        name: v.text(o.name, "name", { min: 1, max: 200 }),
        mime: v.oneOf(o.mime, "mime", PROJECT_DOCUMENT_MIMES),
        bytes: v.integer(o.bytes, "bytes", { min: 1, max: EU_LIMITS.projectDocumentMaxBytes }),
      };
    },
    scope: (ctx) => ownStudent(ctx),
    handler: async (ctx, input, student) => {
      const { store, services } = ctx;
      // The notice says what is kept about her; it has to be on record before her document is.
      if (!(await loadConsent(store, student.user_id)).notice) throw forbidden("notice_not_read");
      const project = await ensureProject(store, student.user_id);
      const upload = await services.documents.createUpload(uploadPath(student.user_id, project.id, project.document_path, input.mime), {
        contentType: input.mime,
        maxBytes: EU_LIMITS.projectDocumentMaxBytes,
      });
      return { upload };
    },
  }),

  defineAction("student.project_document_commit", {
    input: (raw) => {
      const o = v.object(raw);
      return { path: v.text(o.path, "path", { min: 1, max: 400, trim: false }), name: v.text(o.name, "name", { min: 1, max: 200 }) };
    },
    scope: (ctx) => ownStudent(ctx),
    handler: async (ctx, input, student) => {
      const { store, services } = ctx;
      const project = await ownProject(store, student.user_id);
      if (!project) throw conflict("no_project");
      // The same commit again (a reply that was lost on the way) changes nothing.
      if (input.path === project.document_path) return await projectView(ctx, student.user_id, project);
      // The server chose the path; the browser only sends it back. A new document is in the free slot.
      if (!uploadPaths(student.user_id, project.id, project.document_path).includes(input.path)) throw invalid("path_not_expected");
      const stored = await services.documents.stat(input.path);
      if (!stored) throw conflict("document_not_uploaded");
      // The size is the stored object's, never the one the browser reported.
      if (stored.bytes === 0 || stored.bytes > EU_LIMITS.projectDocumentMaxBytes) {
        await services.documents.remove([input.path]);
        throw invalid(stored.bytes === 0 ? "document_empty" : "document_too_large");
      }
      // A new document starts unread. Her details and corrections are hers and stay (a correction
      // names its fact by content, so it finds the same fact again, or nothing).
      const saved = await store.update(
        "eu_projects",
        project.id,
        { document_path: input.path, document_name: input.name, analysis_status: "none", facts: [], analysis_meta: null, updated_at: store.now() },
        { document_path: project.document_path },
      );
      if (!saved) throw conflict("project_changed");
      // Only now does the document it replaces go, with anything uploaded and never committed.
      await services.documents.remove(projectDocumentPaths(student.user_id, project.id).filter((path) => path !== input.path));
      return await projectView(ctx, student.user_id, saved);
    },
  }),

  defineAction("student.project_analyze", {
    input: v.nothing,
    scope: (ctx) => ownStudent(ctx),
    handler: async (ctx, _input, student) => {
      const { store, services } = ctx;
      const [consent, current] = await Promise.all([loadConsent(store, student.user_id), ownProject(store, student.user_id)]);
      const gate = analysisGate(consent, services.projectAnalysis, current, store.now());
      if (!gate.ok) throw gate.blocker === "notice_not_read" || gate.blocker === "no_ai_consent" ? forbidden(gate.blocker) : conflict(gate.blocker);
      const { provider, project, path } = gate;

      const started: NonNullable<EuProjectRow["analysis_meta"]> = { model: provider.name, prompt_version: provider.version, analyzed_at: store.now(), injection_signals: [] };
      const claimed = await store.update(
        "eu_projects",
        project.id,
        { analysis_status: "pending", facts: [], analysis_meta: started, updated_at: started.analyzed_at },
        { document_path: path, analysis_status: project.analysis_status, analysis_meta: project.analysis_meta },
      );
      if (!claimed) throw conflict("project_changed");

      const failed = (problem: "unreadable" | "error"): Pick<EuProjectRow, "analysis_status" | "facts" | "analysis_meta"> => ({
        analysis_status: "failed",
        facts: [],
        analysis_meta: { ...started, analyzed_at: store.now(), problem },
      });
      let outcome: Pick<EuProjectRow, "analysis_status" | "facts" | "analysis_meta">;
      let title: string | null = null;
      try {
        const text = analysisText(await provider.extractText(await services.documents.read(path), documentTypeOf(path)));
        if (!readable(text)) {
          outcome = failed("unreadable");
        } else {
          const judged = judgeAnalysis(text, await provider.analyze(text));
          outcome = { analysis_status: judged.status, facts: judged.facts, analysis_meta: { ...started, analyzed_at: store.now(), injection_signals: judged.signals } };
          title = judged.title;
        }
      } catch {
        // Nothing of the service's error reaches her screen; she may try again.
        outcome = failed("error");
      }
      // The claim must still be this run's: a document committed meanwhile, or a run that took over
      // a claim this one left too long, wins, and this result is dropped.
      const finished = await store.update("eu_projects", project.id, { ...outcome, updated_at: store.now() }, { document_path: path, analysis_status: "pending", analysis_meta: started });
      // A title from the document only fills an empty one: never over what she wrote.
      if (finished && title !== null) await store.update("eu_projects", project.id, { title, updated_at: store.now() }, { title: "", document_path: path });
      return await projectView(ctx, student.user_id);
    },
  }),

  defineAction("student.project_correct", {
    input: (raw) => {
      const o = v.object(raw);
      return {
        fact_id: v.nullable(o.fact_id, (x) => v.text(x, "fact_id", { min: 1, max: 20 })),
        field: v.oneOf(o.field, "field", PROJECT_CORRECTION_FIELDS),
        correction: v.text(o.correction, "correction", { min: PROJECT_RULES.correctionMinChars, max: PROJECT_RULES.correctionMaxChars }),
      };
    },
    scope: (ctx) => ownStudent(ctx),
    handler: async (ctx, input, student) => {
      const { store } = ctx;
      const project = await ownProject(store, student.user_id);
      if (!project) throw conflict("no_project");
      if (input.fact_id !== null && !project.facts.some((fact) => fact.id === input.fact_id)) throw conflict("fact_not_found");
      // One correction per fact: a new one replaces the one before. Corrections of the project in general add up.
      const kept = input.fact_id === null ? project.corrections : project.corrections.filter((entry) => entry.fact_id !== input.fact_id);
      if (kept.length >= PROJECT_RULES.maxCorrections) throw conflict("too_many_corrections");
      const now = store.now();
      const entry: ProjectCorrection = { fact_id: input.fact_id, field: input.field, correction: input.correction, at: now };
      // Guarded on what this correction read: the corrections (none may be lost), and the facts when it names one.
      const saved = await store.update(
        "eu_projects",
        project.id,
        { corrections: [...kept, entry], updated_at: now },
        input.fact_id === null ? { corrections: project.corrections } : { corrections: project.corrections, facts: project.facts },
      );
      if (!saved) throw conflict("project_changed");
      return await projectView(ctx, student.user_id, saved);
    },
  }),

  defineAction("student.project_delete", {
    input: v.nothing,
    scope: (ctx) => ownStudent(ctx),
    handler: async (ctx, _input, student) => {
      const { store, services } = ctx;
      const project = await ownProject(store, student.user_id);
      if (!project) return { ok: true as const };
      // Files first: a file is never left behind without the row that leads to it.
      await services.documents.remove(projectDocumentPaths(student.user_id, project.id));
      await store.remove("eu_projects", project.id);
      // That it was deleted, never what it said.
      await audit(ctx, { action: "project.delete", role: "student", target: "eu_project", id: project.id, details: { had_document: project.document_path !== null } });
      return { ok: true as const };
    },
  }),
];
