/**
 * What the home, practice and progress screens say about a student: the
 * three part cards, the one next step, and how long it will take.
 *
 * Everything here is counted from rows that exist. A student who has done
 * nothing gets zeros and no level; nothing is filled in to make a screen
 * look alive.
 */
import type { ConsentState } from "../consent.ts";
import { partBlockers } from "../content-select.ts";
import { partPoints } from "../cobe-structure.ts";
import { partLevel } from "../memory/profile.ts";
import { learnerSkill } from "../memory/skills.ts";
import type { EuStore } from "../store.ts";
import type { EuLearningProfileRow, EuResponseRow, EuSessionRow, IsoTime, SessionGoal } from "../tables.ts";
import { EXAM_PARTS, PART_OF_RESPONSE, type ExamPart, type UnitLevel } from "../types.ts";
import type { LiveVoiceView, NextStepView, PartCardView } from "../api/types.ts";
import { sessionPart } from "./shared.ts";

/** Rough lengths of a session, in minutes, for "about N minutes" on a button. Product estimates. */
export const SESSION_MINUTES = { A: 4, B: 5, C: 8, intro: 6, simulation: 30 } as const;

export interface PartActivity {
  sessions: number;
  answers: number;
  last_at: IsoTime | null;
}

export type StudentActivity = Record<ExamPart, PartActivity>;

/** Answers the student recorded and submitted, per exam part. A retry of the same answer in a session counts once. */
export function activityOf(responses: readonly EuResponseRow[]): StudentActivity {
  const seen: Record<ExamPart, { sessions: Set<string>; answers: Set<string>; last: IsoTime | null }> = {
    A: { sessions: new Set(), answers: new Set(), last: null },
    B: { sessions: new Set(), answers: new Set(), last: null },
    C: { sessions: new Set(), answers: new Set(), last: null },
  };
  for (const row of responses) {
    if (row.status === "open" || row.availability !== "recorded") continue;
    const entry = seen[PART_OF_RESPONSE[row.response_key]];
    entry.sessions.add(row.session_id);
    entry.answers.add(`${row.session_id} ${row.response_key}`);
    const at = row.submitted_at ?? row.created_at;
    if (entry.last === null || at > entry.last) entry.last = at;
  }
  const out = {} as StudentActivity;
  for (const part of EXAM_PARTS) out[part] = { sessions: seen[part].sessions.size, answers: seen[part].answers.size, last_at: seen[part].last };
  return out;
}

export async function loadActivity(store: EuStore, studentId: string): Promise<StudentActivity> {
  return activityOf(await store.find("eu_responses", { where: { student_id: studentId } }));
}

export async function partCards(
  store: EuStore,
  input: { level: UnitLevel; consent: ConsentState; profile: EuLearningProfileRow | null; activity: StudentActivity },
): Promise<PartCardView[]> {
  const blocked = await Promise.all(EXAM_PARTS.map((part) => partBlockers(store, part, input.level, "practice")));
  return EXAM_PARTS.map((part, index) => {
    const blockers = [...(input.consent.notice ? [] : ["notice_not_read"]), ...blocked[index]];
    return {
      part,
      points: partPoints(part),
      sessions: input.activity[part].sessions,
      answers: input.activity[part].answers,
      last_at: input.activity[part].last_at,
      level: partLevel(input.profile, part),
      // The notice is one click away on the same screen; only missing content makes a part unavailable.
      available: blocked[index].length === 0,
      blockers,
    };
  });
}

/**
 * Whether a screen can hold the first meeting with Aria. The engine has the
 * meeting (a session kind and its prompts); the room has no screen for it
 * yet. While this is false the home never offers it: a step that no screen
 * can do would stay the next step for ever, in place of the practice her
 * evidence asks for.
 */
export const FIRST_MEETING_SCREEN: boolean = false;

/**
 * The one thing the home screen asks for. In order: finish joining, read the
 * notice, go back to a session that is running, meet Aria (once, only when
 * she can speak, and only where a screen can hold the meeting), then the
 * next practice.
 */
export function nextStep(input: {
  onboarded: boolean;
  consent: ConsentState;
  /** The student's sessions, newest first, already settled. */
  sessions: readonly EuSessionRow[];
  voice: LiveVoiceView;
  goal: SessionGoal | null;
  parts: readonly PartCardView[];
  /** Whether the first meeting may be offered; left out, `FIRST_MEETING_SCREEN` decides. */
  firstMeeting?: boolean;
}): NextStepView {
  if (!input.onboarded) return { kind: "onboard" };
  if (!input.consent.notice) return { kind: "read_notice" };

  const running = input.sessions.find((session) => session.status === "active");
  if (running) {
    const part = sessionPart(running);
    const minutes = running.kind === "simulation" ? SESSION_MINUTES.simulation : running.kind === "intro" ? SESSION_MINUTES.intro : part ? SESSION_MINUTES[part] : SESSION_MINUTES.A;
    return { kind: "resume", session_id: running.id, part, mode: running.mode, minutes };
  }

  if (input.firstMeeting ?? FIRST_MEETING_SCREEN) {
    const metAria = input.sessions.some((session) => session.kind === "intro" && session.status !== "created");
    if (!metAria && input.voice.available) return { kind: "meet_aria", minutes: SESSION_MINUTES.intro };
  }

  const open = input.parts.filter((card) => card.available);
  const candidates = open.length > 0 ? open : input.parts;
  const skill = input.goal ? learnerSkill(input.goal.skill) : null;
  const forGoal = skill ? candidates.filter((card) => skill.parts.includes(card.part)) : [];
  const pool = forGoal.length > 0 ? forGoal : candidates;
  // The part practised least; between equals, the one practised longest ago, then exam order.
  const chosen = [...pool].sort((a, b) => a.answers - b.answers || (a.last_at ?? "").localeCompare(b.last_at ?? ""))[0];
  return { kind: "practice", part: chosen.part, mode: "practice", skill: forGoal.length > 0 && skill ? skill.id : null, minutes: SESSION_MINUTES[chosen.part] };
}
