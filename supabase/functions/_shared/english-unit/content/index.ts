/**
 * The content that ships with the code: the built-in question sets and clips.
 *
 * Everything here is a draft written with AI assistance (`review_status:
 * "ai_draft"`). The sets of Parts A and B ship published, for learning and
 * practice. The clips of Part C and their sets ship unpublished: an editor
 * plays each clip in the product's own player, which records that it plays,
 * and then publishes it with its two sets (`part-c.ts`). Nothing here enters
 * a scored simulation before a person has reviewed and approved it in the
 * content area. A person's review is recorded in the database, never in
 * these files.
 */
import type { EuQuestionSetRow, EuVideoRow } from "../tables.ts";
import { PART_A_SETS } from "./part-a.ts";
import { PART_B_SETS } from "./part-b.ts";
import { PART_C_SETS, PART_C_VIDEOS } from "./part-c.ts";

export const BUILTIN_VIDEOS: readonly EuVideoRow[] = PART_C_VIDEOS;

export const BUILTIN_QUESTION_SETS: readonly EuQuestionSetRow[] = [...PART_A_SETS, ...PART_B_SETS, ...PART_C_SETS];
