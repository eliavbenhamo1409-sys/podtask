/**
 * The content that ships with the code: the built-in question sets and clips.
 *
 * Everything here is a draft written with AI assistance (`review_status:
 * "ai_draft"`): it can be practised on, and it enters a scored simulation
 * only after a person has reviewed and approved it in the content area. A
 * person's review is recorded in the database, never in these files.
 */
import type { EuQuestionSetRow, EuVideoRow } from "../tables.ts";
import { PART_A_SETS } from "./part-a.ts";
import { PART_B_SETS } from "./part-b.ts";

export const BUILTIN_VIDEOS: readonly EuVideoRow[] = [];

export const BUILTIN_QUESTION_SETS: readonly EuQuestionSetRow[] = [...PART_A_SETS, ...PART_B_SETS];
