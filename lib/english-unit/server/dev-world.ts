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
import { dispatch, errorBody } from "@/supabase/functions/_shared/english-unit/api/registry.ts";
import { EU_HOOKS, EU_REGISTRY } from "@/supabase/functions/_shared/english-unit/api/actions.ts";
import { CONSENT_NOTICE_VERSION } from "@/supabase/functions/_shared/english-unit/consent.ts";
import { installBuiltinContent } from "@/supabase/functions/_shared/english-unit/content/install.ts";
import { draft, scriptedAssessor, scriptedSpeech, type AssessorScript } from "@/supabase/functions/_shared/english-unit/evaluation/mock-provider.ts";
import { makeWorld, PEOPLE, type TestWorld } from "@/supabase/functions/_shared/english-unit/testing/world.ts";
import { devGateOpen } from "./backend";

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
}

// On `globalThis`, so that the world survives hot reloads of this module.
const slot = globalThis as unknown as { __euDevWorld?: Promise<DevWorld> };

/**
 * The local gate has no speech or assessment service. So that the screens
 * after an answer can be worked on, a student with AI consent on record
 * (Lior) is "assessed" by a script: the same transcript and the same grades
 * whatever was said. Nothing about it is real, and it exists only here.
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

async function build(): Promise<DevWorld> {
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
  return { world };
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
    const { world } = await devWorld();
    const data = await dispatch(EU_REGISTRY, world.as(personaUserId(personaCookie)), action, JSON.parse(JSON.stringify(input ?? {})));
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
  const { world } = await devWorld();
  const bytes = new Uint8Array(await request.arrayBuffer());
  const service = world.services.recordings.pending.has(token) ? world.services.recordings : world.services.documents.pending.has(token) ? world.services.documents : null;
  if (!service) return json(404, { error: "upload_target_not_found" });
  return service.fulfil(token, bytes) ? json(200, { ok: true }) : json(400, { error: "upload_refused" });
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

export function handleReset(): Response {
  if (!devGateOpen()) return CLOSED();
  slot.__euDevWorld = undefined;
  return json(200, { ok: true });
}
