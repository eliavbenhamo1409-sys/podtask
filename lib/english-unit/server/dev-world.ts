import "server-only";
/**
 * The local development gate: the unit's real actions over an in-memory
 * store, so that every screen can be opened and used on a developer's
 * machine without touching the production database.
 *
 * It is reachable only from `next dev` with `EU_DEV_GATEWAY=memory`
 * (`backend.ts`). Every import of this module sits inside an
 * `if (process.env.NODE_ENV === "development")` branch, which a production
 * build removes together with this file, the in-memory store and the test
 * people below. `EU_DEV_SENTINEL` exists to prove that: after `next build`
 * the string must not appear anywhere in the output.
 */
import { call, dispatch, errorBody } from "@/supabase/functions/_shared/english-unit/api/registry.ts";
import { EU_HOOKS, EU_REGISTRY } from "@/supabase/functions/_shared/english-unit/api/actions.ts";
import type { EuActionName, EuInput, EuOutput, ProjectAnalysisProvider, SessionView } from "@/supabase/functions/_shared/english-unit/index.ts";
import { CONSENT_NOTICE_VERSION } from "@/supabase/functions/_shared/english-unit/consent.ts";
import { usableSets } from "@/supabase/functions/_shared/english-unit/content-select.ts";
import { installBuiltinContent } from "@/supabase/functions/_shared/english-unit/content/install.ts";
import { draft, scriptedAssessor, scriptedSpeech, synthRecording, type AssessorScript } from "@/supabase/functions/_shared/english-unit/evaluation/mock-provider.ts";
import { makeWorld, PEOPLE, type TestWorld } from "@/supabase/functions/_shared/english-unit/testing/world.ts";
import { devGateOpen } from "./backend";
import { evaluationForCall } from "./dev-evaluation";
import { syncDevVoice } from "./dev-voice";

export const EU_DEV_SENTINEL = "EU-DEV-WORLD-7f3a91";
export const DEV_PERSONA_COOKIE = "eu_dev_user";

/** A signed-in account that has never opened the unit. */
const FIRST_VISIT = "aaaaaaaa-0000-4000-a000-000000000009";
/** A teacher whose account no school has been linked to yet: she can sign in, but cannot open a class. */
const TEACHER_NO_SCHOOL = "aaaaaaaa-0000-4000-a000-000000000010";

export const DEV_PERSONAS: ReadonlyArray<{ key: string; label: string; userId: string | null }> = [
  { key: "noa", label: "Noa: student in a class (5 units)", userId: PEOPLE.noa },
  { key: "lior", label: "Lior: student with AI consent on record", userId: PEOPLE.lior },
  { key: "dana", label: "Dana: student with no class (4 units)", userId: PEOPLE.dana },
  { key: "new", label: "Shira: first visit, not onboarded", userId: FIRST_VISIT },
  { key: "tamar", label: "Tamar: teacher of Noa and Lior", userId: PEOPLE.tamar },
  { key: "ruth", label: "Ruth: teacher with no school yet", userId: TEACHER_NO_SCHOOL },
  { key: "editor", label: "Content editor", userId: PEOPLE.editor },
  { key: "admin", label: "Unit admin (all roles)", userId: PEOPLE.admin },
  { key: "none", label: "Signed out", userId: null },
];
export const DEV_DEFAULT_PERSONA = "noa";

export function personaUserId(cookieValue: string | undefined): string | null {
  const persona = DEV_PERSONAS.find((p) => p.key === cookieValue) ?? DEV_PERSONAS.find((p) => p.key === DEV_DEFAULT_PERSONA)!;
  return persona.userId;
}

interface DevWorld {
  world: TestWorld;
  /**
   * The recordings that arrived through the browser's upload, by path. With
   * the developer's key only these are sent to the real assessment
   * (`dev-evaluation.ts`); the seeds' tones keep the script.
   */
  uploads?: Set<string>;
}

/** A world built before uploads were kept has none on record: its earlier answers keep the script. */
function uploadsOf(dev: DevWorld): Set<string> {
  dev.uploads ??= new Set();
  return dev.uploads;
}

// On `globalThis`, so that the world survives hot reloads of this module.
const slot = globalThis as unknown as { __euDevWorld?: Promise<DevWorld> };

/**
 * Without the developer's own key the local gate has no speech or
 * assessment service. So that the screens after an answer can be worked
 * on, a student with AI consent on record (Lior) is then "assessed" by a
 * script: the same transcript and the same grades whatever was said.
 * Nothing about it is real, and it exists only here. With the key, an
 * answer recorded in the browser is transcribed and assessed for real
 * (`dev-evaluation.ts`); the seeds' answers keep the script.
 */
const DEV_TRANSCRIPT =
  "I think it depends on the person. For me, the best part of the week is when I have time for my friends and for music. " +
  "For example, last week we played together after school and I felt much better. " +
  "So in my opinion free time is important because it helps me learn better the next day.";
/** Said on every criterion, so that nobody reads the script's grades as an assessment. */
const DEV_RATIONALE = "Local development script: the same grade for every answer. No assessment was made.";
const DEV_SCRIPT: AssessorScript = {
  coverage: {
    questions: [
      { addressed: true, evidence: [{ quote: "the best part of the week is when I have time for my friends and for music" }], note: "" },
      { addressed: true, evidence: [{ quote: "it helps me learn better the next day" }], note: "" },
    ],
    elements_met: [],
    inaccuracies: [],
  },
  criteria: {
    topic_development: draft(78, "For example, last week we played together after school", { rationale: DEV_RATIONALE }),
    vocabulary: draft(70, "it depends on the person", { rationale: DEV_RATIONALE }),
    language: draft(64, "I felt much better", { rationale: DEV_RATIONALE }),
  },
  delivery: draft(74, "", { rationale: DEV_RATIONALE, audio_moments: [{ at: 6, note: "steady pace" }] }),
};

/* ------------------------------ reading project documents (opt-in) ------------------------------ */

/** The fields the script gives its findings, in order. */
const DEV_PROJECT_FIELDS = ["topic", "research_question", "process", "key_information", "conclusions", "challenges"] as const;

/**
 * With `seed=project`, a script reads project documents, so that the
 * project screen's document states (upload, reading, findings, corrections,
 * a flagged or an unreadable file) can be worked on. It reads a text file
 * as UTF-8 (a PDF or Word file reads as no text, so "unreadable"), takes a
 * first line without a full stop as the title, and proposes each of the
 * first full sentences as a finding whose passage is the sentence itself.
 * The engine's own checks still decide what is kept: a passage that is not
 * in the text is dropped, and text aimed at a model flags the file.
 *
 * Never in the default world: there, as in every build, nothing reads
 * documents, and the screen says so.
 */
function devProjectAnalysis(): ProjectAnalysisProvider {
  return {
    name: "dev-script",
    version: "dev-script-1",
    async extractText(bytes, mime) {
      return mime === "text/plain" ? new TextDecoder().decode(bytes) : "";
    },
    async analyze(text) {
      const lines = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== "");
      const title = lines[0] && lines[0].length <= 120 && !/[.!?]$/.test(lines[0]) ? lines[0] : null;
      const sentences = lines.flatMap((line) => line.split(/(?<=[.!?])\s+/)).filter((sentence) => /[.!?]$/.test(sentence) && sentence.length >= 20 && sentence.length <= 300);
      return {
        title,
        facts: sentences.slice(0, DEV_PROJECT_FIELDS.length).map((sentence, index) => ({ field: DEV_PROJECT_FIELDS[index], statement: sentence, quote: sentence })),
        injection_signals: [],
      };
    },
  };
}

/* ------------------------------ answers to review (opt-in) ------------------------------ */

function go<N extends EuActionName>(world: TestWorld, user: string, name: N, input: EuInput<N>): Promise<EuOutput<N>> {
  return call(EU_REGISTRY, world.as(user), name, input);
}

/** Records one synthetic file and submits the answer in front of her, as the browser does. Returns the answer and the step after it. */
async function answerStep(world: TestWorld, user: string, view: SessionView, seconds: number): Promise<{ responseId: string; next: SessionView }> {
  if (view.step.kind !== "answer") throw new Error(`dev seed: expected an answer step, got ${view.step.kind}`);
  const responseId = view.step.response_id;
  const started = await go(world, user, "student.recording_start", { response_id: responseId });
  const bytes = synthRecording({ seconds, speech: [[1, seconds - 1]] });
  if (!world.services.recordings.fulfil(started.upload.url.split("/").pop() ?? "", bytes)) throw new Error("dev seed: the recording was not stored");
  await go(world, user, "student.recording_commit", {
    response_id: responseId,
    path: started.upload.path,
    bytes: bytes.byteLength,
    duration_ms: seconds * 1000,
    signal: { peak_dbfs: -10, rms_dbfs: -22, clipping_ratio: 0 },
  });
  const next = await go(world, user, "student.answer_submit", { response_id: responseId, reason: "done" });
  return { responseId, next };
}

/** An answer to one part, submitted: in practice, or in learning. */
async function practiceAnswer(world: TestWorld, user: string, part: "A" | "B", seconds: number, mode: "practice" | "learning" = "practice"): Promise<string> {
  const { session_id } = await go(world, user, "student.session_start", { kind: "part", mode, part });
  let view = await go(world, user, "student.session_begin", { session_id });
  // Part A starts with the choice of a topic.
  if (view.step.kind === "choose") view = await go(world, user, "student.set_choose", { session_id, set_id: view.step.options[0].set_id });
  return (await answerStep(world, user, view, seconds)).responseId;
}

/** The evaluation an answer's page would show, read from the store: opening the page would log an access nobody made. */
async function evaluationOf(world: TestWorld, responseId: string): Promise<string> {
  const row = await world.store.get("eu_responses", responseId);
  if (!row?.current_evaluation_id) throw new Error("dev seed: the answer has no evaluation");
  return row.current_evaluation_id;
}

/**
 * In this local world only: the content editor approves what a full
 * simulation at level 5 needs, through her own actions: two Part A sets on
 * different topics, one Part B set, and one built-in clip with its two sets,
 * which she marks as played and publishes. Nobody watched or read anything.
 * In production only a person who reviewed the content approves it.
 */
async function approveForSimulation(world: TestWorld): Promise<void> {
  const editor = PEOPLE.editor;
  const level = 5;
  const shown = async (kind: "video" | "set", id: string) =>
    kind === "video" ? (await go(world, editor, "content.video_view", { video_id: id })).video.updated_at : (await go(world, editor, "content.set_view", { set_id: id })).set.updated_at;
  const approve = async (kind: "video" | "set", id: string) => go(world, editor, "content.review", { kind, id, decision: "approved", note: "", updated_at: await shown(kind, id) });

  const partA = await usableSets(world.store, { part: "A", level, mode: "exam" });
  const second = partA.find((set) => set.topic !== partA[0]?.topic);
  const partB = (await usableSets(world.store, { part: "B", level, mode: "exam" }))[0];
  const clip = (await world.store.find("eu_videos", { orderBy: "key" })).find((video) => video.levels.includes(level));
  if (!partA[0] || !second || !partB || !clip) throw new Error("dev seed: the built-in content has no full simulation at level 5");
  for (const set of [partA[0], second, partB]) await approve("set", set.id);

  await go(world, editor, "content.video_playback", { video_id: clip.id, provider_ref: clip.provider_ref, embeddable: true, detail: "local development: not played" });
  await approve("video", clip.id);
  for (const set of await world.store.find("eu_question_sets", { where: { video_id: clip.id } })) await approve("set", set.id);
  const published = await go(world, editor, "content.publish", { kind: "video", id: clip.id, publish: true, updated_at: await shown("video", clip.id) });
  if (!published.published) throw new Error(`dev seed: the clip was not published (${published.blockers.join(", ")})`);
}

/**
 * A full simulation of Lior's, all four answers assessed by the script.
 * Tamar approved Part A's draft and set Part B's grades herself; the two
 * answers on the clip still wait for her, so the total is not in force yet.
 */
async function seedSimulation(world: TestWorld): Promise<void> {
  await approveForSimulation(world);
  const lior = PEOPLE.lior;
  const { session_id } = await go(world, lior, "student.session_start", { kind: "simulation", mode: "exam" });
  let view = await go(world, lior, "student.session_begin", { session_id });
  if (view.step.kind === "choose") view = await go(world, lior, "student.set_choose", { session_id, set_id: view.step.options[0].set_id });
  const answers: string[] = [];
  while (view.step.kind === "answer") {
    const target = view.step.rules.target_seconds;
    const done = await answerStep(world, lior, view, target ? Math.round((target.min + target.max) / 2) : 60);
    answers.push(done.responseId);
    view = done.next;
  }
  if (view.status !== "completed" || answers.length !== 4) throw new Error(`dev seed: the simulation ended at ${view.step.kind} after ${answers.length} answers`);
  for (const responseId of answers) await go(world, lior, "student.evaluate", { response_id: responseId });

  const [partA, partB] = answers;
  await go(world, PEOPLE.tamar, "teacher.review_decide", { response_id: partA, evaluation_id: await evaluationOf(world, partA), decision: "approved" });
  await go(world, PEOPLE.tamar, "teacher.review_decide", {
    response_id: partB,
    evaluation_id: await evaluationOf(world, partB),
    decision: "adjusted",
    criteria: { topic_development: 80, delivery: 75, vocabulary: 72, language: 68 },
    reason: "הדוגמאות מהפרויקט היו ברורות יותר ממה שהטיוטה מתארת.",
  });
}

/**
 * `POST /api/eu-dev/reset?seed=review`: answers waiting for Tamar, made
 * through the students' own actions (the pane cannot record). Noa, with no
 * AI consent: an answer no automatic assessment may score. Lior, with the
 * school's consent: a scored answer she asked a person to look at, and an
 * answer whose results page she never opened.
 * For the teacher's other pages: Noa's learning session (never scored), a
 * practice of Lior's that Tamar approved and gave a school assessment, and a
 * full simulation of Lior's (`seedSimulation`).
 */
async function seedReview(world: TestWorld): Promise<void> {
  const noa = await practiceAnswer(world, PEOPLE.noa, "A", 75);
  await go(world, PEOPLE.noa, "student.evaluate", { response_id: noa });

  const scored = await practiceAnswer(world, PEOPLE.lior, "B", 80);
  await go(world, PEOPLE.lior, "student.evaluate", { response_id: scored });
  await go(world, PEOPLE.lior, "student.review_request", { response_id: scored, reason: "I think my examples were good, can my teacher listen?" });

  const unopened = await practiceAnswer(world, PEOPLE.lior, "A", 65);
  // Submitted ten minutes ago: long enough for the queue to know its assessment is not on its way.
  const earlier = new Date(Date.now() - 10 * 60_000).toISOString();
  await world.store.update("eu_responses", unopened, { submitted_at: earlier }, { status: "submitted" });

  await practiceAnswer(world, PEOPLE.noa, "B", 70, "learning");

  const approved = await practiceAnswer(world, PEOPLE.lior, "B", 85);
  await go(world, PEOPLE.lior, "student.evaluate", { response_id: approved });
  await go(world, PEOPLE.tamar, "teacher.review_decide", { response_id: approved, evaluation_id: await evaluationOf(world, approved), decision: "approved" });
  const row = await world.store.get("eu_responses", approved);
  if (!row) throw new Error("dev seed: the approved answer is gone");
  await go(world, PEOPLE.tamar, "teacher.school_assessment_create", { session_id: row.session_id, title: "הצגה בכיתה", score: 88, max_score: 100, comment: null });

  await seedSimulation(world);
}

async function build(seed: "review" | "project" | null = null): Promise<DevWorld> {
  const world = await makeWorld({
    store: { realClock: true },
    hooks: EU_HOOKS,
    services: {
      evaluation: {
        speech: scriptedSpeech({ text: DEV_TRANSCRIPT }),
        assessor: scriptedAssessor(DEV_SCRIPT, "dev-script"),
        secondAssessor: scriptedAssessor(DEV_SCRIPT, "dev-script-2"),
        versions: { engine: "eu-engine-1", prompt: "dev-script", models: { assessor: "dev-script" } },
      },
      ...(seed === "project" ? { projectAnalysis: devProjectAnalysis() } : {}),
    },
  });
  await installBuiltinContent(world.store);
  world.store.setActor({ userId: FIRST_VISIT, roles: ["student"], institutionId: null, displayName: "Shira Ben-David" });
  // A teacher's account holds the student role too, as production gives it (`sql-store.ts`).
  world.store.setActor({ userId: TEACHER_NO_SCHOOL, roles: ["teacher", "student"], institutionId: null, displayName: "Ruth Amir" });
  // One student whose school recorded consent to AI processing, to see that state next to the one without it.
  await world.store.insert("eu_consents", {
    id: world.store.newId(),
    student_id: PEOPLE.lior,
    scope: "ai_processing",
    decision: "granted",
    basis: "school",
    notice_version: CONSENT_NOTICE_VERSION,
    recorded_by: PEOPLE.tamar,
    evidence: { reference: "local development" },
    created_at: world.store.now(),
  });
  if (seed === "review") await seedReview(world);
  return { world, uploads: new Set() };
}

export function devWorld(): Promise<DevWorld> {
  if (!devGateOpen()) throw new Error("the development gate is closed");
  slot.__euDevWorld ??= build();
  return slot.__euDevWorld;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store", "x-eu-dev": EU_DEV_SENTINEL } });
}

const CLOSED = () => new Response(null, { status: 404 });

function cookieOf(request: Request, name: string): string | undefined {
  const header = request.headers.get("cookie") ?? "";
  const found = header.split(/;\s*/).find((part) => part.startsWith(`${name}=`));
  return found ? decodeURIComponent(found.slice(name.length + 1)) : undefined;
}

/** One action, in process, with the wire's JSON round trip so that it behaves like the edge function. */
export async function devCall(personaCookie: string | undefined, action: string, input: unknown): Promise<{ ok: true; data: unknown } | { ok: false; code: string; status: number }> {
  if (!devGateOpen()) return { ok: false, code: "not_connected", status: 503 };
  try {
    const dev = await devWorld();
    const { world } = dev;
    // Aria's voice follows the developer's own key in `.env.local`, read now (`dev-voice.ts`).
    syncDevVoice(world.services);
    const wire = JSON.parse(JSON.stringify(input ?? {})) as unknown;
    const context = world.as(personaUserId(personaCookie));
    // So does the assessment of an answer recorded in the browser; the choice is this call's alone (`dev-evaluation.ts`).
    const evaluation = await evaluationForCall(world.store, world.services.evaluation, uploadsOf(dev), wire);
    const scoped = evaluation === world.services.evaluation ? context : { ...context, services: { ...context.services, evaluation } };
    const data = await dispatch(EU_REGISTRY, scoped, action, wire);
    return { ok: true, data: data === undefined ? null : JSON.parse(JSON.stringify(data)) };
  } catch (error) {
    const { status, body } = errorBody(error);
    if (status >= 500) console.error(`[eu-dev] ${action} failed`, error);
    return { ok: false, code: body.error, status };
  }
}

export async function handleCall(request: Request): Promise<Response> {
  if (!devGateOpen()) return CLOSED();
  const body = (await request.json().catch(() => null)) as { action?: unknown; input?: unknown } | null;
  if (!body || typeof body.action !== "string") return json(400, { error: "bad_request" });
  const result = await devCall(cookieOf(request, DEV_PERSONA_COOKIE), body.action, body.input);
  return result.ok ? json(200, { data: result.data }) : json(result.status, { error: result.code });
}

export async function handleUpload(request: Request, token: string): Promise<Response> {
  if (!devGateOpen()) return CLOSED();
  const dev = await devWorld();
  const { world } = dev;
  const bytes = new Uint8Array(await request.arrayBuffer());
  const recording = world.services.recordings.pending.get(token);
  const service = recording ? world.services.recordings : world.services.documents.pending.has(token) ? world.services.documents : null;
  if (!service) return json(404, { error: "upload_target_not_found" });
  if (!service.fulfil(token, bytes)) return json(400, { error: "upload_refused" });
  if (recording) uploadsOf(dev).add(recording.path);
  return json(200, { ok: true });
}

const MIME: Record<string, string> = { wav: "audio/wav", pdf: "application/pdf", txt: "text/plain; charset=utf-8", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };

export async function handleFile(bucket: string, segments: string[]): Promise<Response> {
  if (!devGateOpen()) return CLOSED();
  const { world } = await devWorld();
  const service = bucket === "recordings" ? world.services.recordings : bucket === "documents" ? world.services.documents : null;
  if (!service) return CLOSED();
  const path = segments
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    })
    .join("/");
  const bytes = service.objects.get(path);
  if (!bytes) return CLOSED();
  const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  return new Response(bytes.slice().buffer, { status: 200, headers: { "content-type": MIME[extension] ?? "application/octet-stream", "cache-control": "no-store", "content-length": String(bytes.byteLength) } });
}

export function handlePersonas(request: Request): Response {
  if (!devGateOpen()) return CLOSED();
  const cookie = cookieOf(request, DEV_PERSONA_COOKIE);
  const current = DEV_PERSONAS.some((p) => p.key === cookie) ? cookie! : DEV_DEFAULT_PERSONA;
  return json(200, { personas: DEV_PERSONAS.map(({ key, label }) => ({ key, label })), current });
}

/** A new, empty world; with `seed=review`, one with answers waiting for the teacher; with `seed=project`, one where a script reads project documents. */
export async function handleReset(seed: string | null): Promise<Response> {
  if (!devGateOpen()) return CLOSED();
  slot.__euDevWorld = seed === "review" || seed === "project" ? build(seed) : undefined;
  try {
    await slot.__euDevWorld;
  } catch (error) {
    slot.__euDevWorld = undefined;
    console.error("[eu-dev] the seed failed", error);
    return json(500, { error: "seed_failed" });
  }
  return json(200, { ok: true });
}
