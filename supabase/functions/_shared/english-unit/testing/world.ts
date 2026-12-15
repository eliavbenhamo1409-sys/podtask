/**
 * A small world for tests: two schools, their teachers and students, a
 * content editor, and a little content. Tests of every action group build
 * on the same people, so "another school", "another class" and "a student
 * with no class" mean the same thing everywhere.
 *
 * Rows are inserted directly (not through actions), so that a group's tests
 * do not depend on another group's code. Never imported by app code.
 */
import { CONSENT_NOTICE_VERSION } from "../consent.ts";
import { MemoryEuStore, type MemoryStoreOptions } from "../memory-store.ts";
import { memoryServices, NO_HOOKS, type MemoryServices } from "../memory-services.ts";
import type { EuHooks, EuServices } from "../services.ts";
import type { EuStore } from "../store.ts";
import type { ConsentBasis, EuActor, EuClassRow, EuQuestionSetRow, EuStudentRow, EuTable, EuVideoRow, ReviewStatus } from "../tables.ts";
import type { UnitLevel } from "../types.ts";
import type { DispatchContext } from "../api/registry.ts";

export const SCHOOL_1 = "5c000000-0000-4000-a000-000000000001";
export const SCHOOL_2 = "5c000000-0000-4000-a000-000000000002";

export const PEOPLE = {
  /** A student of school 1, in teacher Tamar's class. */
  noa: "aaaaaaaa-0000-4000-a000-000000000001",
  /** Another student of the same class. */
  lior: "aaaaaaaa-0000-4000-a000-000000000002",
  /** A student of school 2, in teacher Rami's class. */
  maya: "aaaaaaaa-0000-4000-a000-000000000003",
  /** A student with no class and no school. */
  dana: "aaaaaaaa-0000-4000-a000-000000000004",
  /** Teaches Noa and Lior, school 1. */
  tamar: "bbbbbbbb-0000-4000-a000-000000000001",
  /** A teacher of school 1 with a different class (teaches neither Noa nor Lior). */
  yael: "bbbbbbbb-0000-4000-a000-000000000002",
  /** Teaches Maya, school 2. */
  rami: "bbbbbbbb-0000-4000-a000-000000000003",
  /** Content editor, no classes. */
  editor: "cccccccc-0000-4000-a000-000000000001",
  /** English Unit administrator. */
  admin: "cccccccc-0000-4000-a000-000000000002",
} as const;

/**
 * What a test needs of a store besides the contract: the people it knows
 * (`actor`), a clock to move and to read without moving, row counts. The
 * in-memory store has all of it; the SQL run of the suites gives the same
 * over Postgres (tests/english-unit/sql-harness.ts).
 */
export interface WorldStore extends EuStore {
  setActor(actor: EuActor): void;
  advance(ms: number): void;
  /** The time `now()` would return, without moving the clock. */
  peek(): string;
  count(table: EuTable): number | Promise<number>;
}

type StoreFactory = (options?: MemoryStoreOptions) => Promise<WorldStore>;
let storeFactory: StoreFactory | null = null;

/** The store every world gets from now on (null: the in-memory store). Only the SQL run of the suites sets it. */
export function useWorldStore(factory: StoreFactory | null): void {
  storeFactory = factory;
}

/** A new, empty store of the kind the suites run on. */
export async function worldStore(options?: MemoryStoreOptions): Promise<WorldStore> {
  return storeFactory ? await storeFactory(options) : new MemoryEuStore(options);
}

export interface TestWorld {
  store: WorldStore;
  services: MemoryServices;
  hooks: EuHooks;
  /** The dispatch context of a signed-in user (or of nobody). */
  as(userId: string | null): DispatchContext;
  classes: { tamar: EuClassRow; yael: EuClassRow; rami: EuClassRow };
}

export interface WorldOptions {
  hooks?: EuHooks;
  services?: Partial<Omit<EuServices, "recordings" | "documents">>;
  /** Students get a student row, the notice on record and their class membership. Default true. */
  students?: boolean;
  /** AI consent of Noa, Lior and Maya (school basis). Dana never has it. Default false. */
  aiConsent?: boolean;
  /** Options of the store (the development gate asks for the real clock). */
  store?: MemoryStoreOptions;
}

export async function makeWorld(options: WorldOptions = {}): Promise<TestWorld> {
  const store = await worldStore(options.store);
  const services = memoryServices({ clock: () => Date.parse(store.peek()), ...options.services });
  const hooks = options.hooks ?? NO_HOOKS;

  store.setActor({ userId: PEOPLE.noa, roles: ["student"], institutionId: SCHOOL_1, displayName: "Noa Levi" });
  store.setActor({ userId: PEOPLE.lior, roles: ["student"], institutionId: SCHOOL_1, displayName: "Lior Cohen" });
  store.setActor({ userId: PEOPLE.maya, roles: ["student"], institutionId: SCHOOL_2, displayName: "Maya Haddad" });
  store.setActor({ userId: PEOPLE.dana, roles: ["student"], institutionId: null, displayName: "Dana Mizrahi" });
  store.setActor({ userId: PEOPLE.tamar, roles: ["teacher", "student"], institutionId: SCHOOL_1, displayName: "Tamar Golan" });
  store.setActor({ userId: PEOPLE.yael, roles: ["teacher", "student"], institutionId: SCHOOL_1, displayName: "Yael Stern" });
  store.setActor({ userId: PEOPLE.rami, roles: ["teacher", "student"], institutionId: SCHOOL_2, displayName: "Rami Nassar" });
  store.setActor({ userId: PEOPLE.editor, roles: ["content_admin"], institutionId: null, displayName: "Content Editor" });
  store.setActor({ userId: PEOPLE.admin, roles: ["teacher", "student", "content_admin", "eu_admin"], institutionId: SCHOOL_1, displayName: "Unit Admin" });

  const classes = {
    tamar: await addClass(store, PEOPLE.tamar, SCHOOL_1, "Yud-Alef 3", 5),
    yael: await addClass(store, PEOPLE.yael, SCHOOL_1, "Yud-Bet 1", 4),
    rami: await addClass(store, PEOPLE.rami, SCHOOL_2, "Grade 11 B", 5),
  };

  if (options.students !== false) {
    await addStudent(store, PEOPLE.noa, { level: 5, institution: SCHOOL_1, ai: options.aiConsent ? "school" : null, recordedBy: PEOPLE.tamar });
    await addStudent(store, PEOPLE.lior, { level: 5, institution: SCHOOL_1, ai: options.aiConsent ? "school" : null, recordedBy: PEOPLE.tamar });
    await addStudent(store, PEOPLE.maya, { level: 5, institution: SCHOOL_2, ai: options.aiConsent ? "school" : null, recordedBy: PEOPLE.rami });
    await addStudent(store, PEOPLE.dana, { level: 4, institution: null, ai: null, recordedBy: null });
    await addMember(store, classes.tamar.id, PEOPLE.noa);
    await addMember(store, classes.tamar.id, PEOPLE.lior);
    await addMember(store, classes.rami.id, PEOPLE.maya);
  }

  return { store, services, hooks, as: (userId) => ({ store, services, hooks, userId }), classes };
}

export async function addClass(store: EuStore, teacherId: string, institutionId: string, name: string, level: UnitLevel): Promise<EuClassRow> {
  const now = store.now();
  return await store.insert("eu_classes", {
    id: store.newId(),
    institution_id: institutionId,
    teacher_id: teacherId,
    name,
    unit_level: level,
    grade: 11,
    join_code_hash: null,
    status: "active",
    created_at: now,
    updated_at: now,
  });
}

export async function addStudent(
  store: EuStore,
  userId: string,
  options: { level: UnitLevel; institution: string | null; notice?: boolean; ai: ConsentBasis | null; recordedBy: string | null },
): Promise<EuStudentRow> {
  const now = store.now();
  const row = await store.insert("eu_students", {
    user_id: userId,
    institution_id: options.institution,
    grade: 11,
    unit_level: options.level,
    ui_language: "he",
    feedback_language: "he",
    onboarded_at: now,
    accommodations: {},
    created_at: now,
    updated_at: now,
  });
  if (options.notice !== false) {
    await store.insert("eu_consents", {
      id: store.newId(),
      student_id: userId,
      scope: "notice",
      decision: "granted",
      basis: "student",
      notice_version: CONSENT_NOTICE_VERSION,
      recorded_by: userId,
      evidence: {},
      created_at: store.now(),
    });
  }
  if (options.ai) {
    await store.insert("eu_consents", {
      id: store.newId(),
      student_id: userId,
      scope: "ai_processing",
      decision: "granted",
      basis: options.ai,
      notice_version: CONSENT_NOTICE_VERSION,
      recorded_by: options.recordedBy,
      evidence: { reference: "test" },
      created_at: store.now(),
    });
  }
  return row;
}

export async function addMember(store: EuStore, classId: string, studentId: string): Promise<void> {
  await store.insert("eu_class_members", { id: store.newId(), class_id: classId, student_id: studentId, status: "active", joined_at: store.now(), removed_at: null });
}

/* ------------------------------ content ------------------------------ */

/** Fixtures made for each store so far, to number them (keys are unique per store). */
const made = new WeakMap<EuStore, { sets: number; videos: number }>();

function nextFixture(store: EuStore, kind: "sets" | "videos"): number {
  const counts = made.get(store) ?? { sets: 0, videos: 0 };
  counts[kind] += 1;
  made.set(store, counts);
  return counts[kind];
}

export function fixtureSet(store: EuStore, part: "A" | "B" | "C", over: Partial<EuQuestionSetRow> = {}): EuQuestionSetRow {
  const now = "2026-12-07T00:00:00.000Z";
  const n = nextFixture(store, "sets");
  return {
    id: store.newId(),
    key: `${part.toLowerCase()}.fixture.${n}`,
    part,
    set_no: null,
    video_id: null,
    levels: [4, 5],
    topic: "school",
    skills: ["opinion", "explanation"],
    intro: `Fixture ${part} set ${n}: I'd like you to talk about this topic.`,
    questions: [`Fixture ${part}${n} question one: what do you think about it?`, `Fixture ${part}${n} question two: how does it affect your daily life?`],
    keywords: [["think"], ["affect", "daily life"]],
    answer_key: {
      questions: [
        { expected: [{ id: `${part}${n}-q1-e1`, element: "ANSWER-KEY-ELEMENT states a position", alternatives: ["ANSWER-KEY-ALTERNATIVE any reasoned view"], open: true }], notes: "ANSWER-KEY-NOTE" },
        { expected: [{ id: `${part}${n}-q2-e1`, element: "ANSWER-KEY-ELEMENT gives an effect", alternatives: [], open: true }], notes: "ANSWER-KEY-NOTE" },
      ],
      guidance: ["ANSWER-KEY-GUIDANCE never grade the opinion itself"],
    },
    support: {
      simpler: [`SUPPORT-SIMPLER ${part}${n} one`, `SUPPORT-SIMPLER ${part}${n} two`],
      ideas: ["SUPPORT-IDEA think of last week"],
      language: ["SUPPORT-LANGUAGE In my opinion..."],
    },
    sensitive: false,
    bank: "practice",
    origin: "builtin",
    review_status: "ai_draft",
    publication_status: "published",
    content_version: 1,
    created_by: null,
    reviewed_by: null,
    reviewed_at: null,
    created_at: now,
    updated_at: now,
    ...over,
  };
}

export function fixtureVideo(store: EuStore, over: Partial<EuVideoRow> = {}): EuVideoRow {
  const now = "2026-12-07T00:00:00.000Z";
  return {
    id: store.newId(),
    key: `fixture-clip-${nextFixture(store, "videos")}`,
    title: "Fixture clip",
    source_url: "https://www.youtube.com/watch?v=aaaaaaaaaaa",
    provider: "youtube",
    provider_ref: "aaaaaaaaaaa",
    creator: "Fixture Channel",
    rights_status: "embed_only",
    rights_notes: "Public video with embedding enabled; played only through the provider's player.",
    official_reference: null,
    duration_seconds: 180,
    playback_start: 0,
    playback_end: null,
    cefr_level: "B1",
    levels: [4, 5],
    transcript: null,
    transcript_status: "not_stored",
    events: [{ from: 0, to: 30, visual: "CLIP-ANALYSIS-VISUAL a village well", spoken: "CLIP-ANALYSIS-SPOKEN the narrator introduces the problem" }],
    visual_summary: "CLIP-ANALYSIS-VISUAL-SUMMARY",
    spoken_summary: "CLIP-ANALYSIS-SPOKEN-SUMMARY",
    main_idea: "CLIP-ANALYSIS-MAIN-IDEA",
    key_facts: ["CLIP-ANALYSIS-KEY-FACT one", "CLIP-ANALYSIS-KEY-FACT two"],
    vocabulary: [{ term: "well", meaning: "CLIP-ANALYSIS-VOCABULARY a deep hole for water", at: 12 }],
    analysis_meta: { basis: "captions_and_frames", model: null, prompt_version: null, analyzed_at: now, limitations: ["audio not heard directly"] },
    availability: { checked_at: now, embeddable: true, detail: "played in the editor's browser" },
    bank: "practice",
    review_status: "ai_draft",
    publication_status: "published",
    content_version: 1,
    created_by: null,
    reviewed_by: null,
    reviewed_at: null,
    created_at: now,
    updated_at: now,
    ...over,
  };
}

export interface FixtureContent {
  partA: EuQuestionSetRow[];
  partB: EuQuestionSetRow[];
  video: EuVideoRow;
  c1: EuQuestionSetRow;
  c2: EuQuestionSetRow;
}

/**
 * Published practice content: four Part A sets on four topics, two Part B
 * sets, one clip with its two sets. `review` is the review status of all of
 * it ("approved" makes a full simulation possible).
 *
 * The strings ANSWER-KEY-, SUPPORT- and CLIP-ANALYSIS- mark what a student
 * view must never carry; the projection tests search for them.
 */
export async function addContent(store: EuStore, review: ReviewStatus = "ai_draft"): Promise<FixtureContent> {
  const status = { review_status: review, reviewed_by: review === "approved" ? PEOPLE.editor : null, reviewed_at: review === "approved" ? "2026-12-07T00:00:00.000Z" : null };
  const partA: EuQuestionSetRow[] = [];
  for (const topic of ["school", "friends", "free-time", "technology"]) partA.push(await store.insert("eu_question_sets", fixtureSet(store, "A", { topic, ...status })));
  const partB: EuQuestionSetRow[] = [];
  for (const topic of ["project-topic", "project-process"]) partB.push(await store.insert("eu_question_sets", fixtureSet(store, "B", { topic, skills: ["description", "reflection"], ...status })));
  const video = await store.insert("eu_videos", fixtureVideo(store, status));
  const c1 = await store.insert("eu_question_sets", fixtureSet(store, "C", { set_no: 1, video_id: video.id, topic: "clip", skills: ["comprehension", "description"], ...status }));
  const c2 = await store.insert("eu_question_sets", fixtureSet(store, "C", { set_no: 2, video_id: video.id, topic: "clip", skills: ["interpretation", "opinion"], ...status }));
  return { partA, partB, video, c1, c2 };
}
