/**
 * Puts the built-in content into the database, and keeps it in step with
 * the code without ever overriding a person.
 *
 * A built-in row has a fixed id, so the same content is never installed
 * twice. A row that exists is refreshed from the code only while nobody has
 * touched it: still an unreviewed draft, and not changed since it was
 * installed (every human action stamps `updated_at` with the time it
 * happened; the installer keeps the content's own date). Anything a person
 * reviewed, edited, published or disabled stays exactly as she left it; the
 * content area then shows it as "outdated" and the editor decides.
 */
import type { EuStore } from "../store.ts";
import type { EuQuestionSetRow, EuVideoRow } from "../tables.ts";
import { BUILTIN_QUESTION_SETS, BUILTIN_VIDEOS } from "./index.ts";
import { sameContent, SET_CONTENT_FIELDS, VIDEO_CONTENT_FIELDS } from "./versions.ts";

export interface BuiltinStatus {
  /** Built-in rows in the code. */
  available: number;
  /** Of them, in the database. */
  installed: number;
  /** In the database with content that differs from the code's. */
  outdated: number;
}

type Touchable = Pick<EuVideoRow, "review_status" | "reviewed_by" | "created_at" | "updated_at">;

/** No person has acted on this row since the installer wrote it. */
export function untouchedBuiltin(row: Touchable & { origin?: EuQuestionSetRow["origin"] }): boolean {
  if (row.origin !== undefined && row.origin !== "builtin") return false;
  return row.review_status === "ai_draft" && row.reviewed_by === null && row.updated_at === row.created_at;
}

function pick<R extends object, K extends keyof R>(row: R, fields: ReadonlyArray<K>): Pick<R, K> {
  const out = {} as Pick<R, K>;
  for (const field of fields) out[field] = structuredClone(row[field]);
  return out;
}

async function existing<T extends "eu_videos" | "eu_question_sets">(store: EuStore, table: T, ids: readonly string[]) {
  const rows = ids.length === 0 ? [] : await store.find(table, { anyOf: { column: "id", values: ids } } as never);
  return new Map(rows.map((row) => [row.id, row]));
}

export async function installBuiltinContent(store: EuStore): Promise<{ installed: number; updated: number }> {
  let installed = 0;
  let updated = 0;

  const videos = (await existing(store, "eu_videos", BUILTIN_VIDEOS.map((v) => v.id))) as Map<string, EuVideoRow>;
  for (const video of BUILTIN_VIDEOS) {
    const row = videos.get(video.id);
    if (!row) {
      await store.insert("eu_videos", structuredClone(video));
      installed += 1;
    } else if (untouchedBuiltin(row) && !sameContent(row, video, VIDEO_CONTENT_FIELDS)) {
      await store.update("eu_videos", video.id, { ...pick(video, VIDEO_CONTENT_FIELDS), created_at: video.created_at, updated_at: video.updated_at });
      updated += 1;
    }
  }

  const sets = (await existing(store, "eu_question_sets", BUILTIN_QUESTION_SETS.map((s) => s.id))) as Map<string, EuQuestionSetRow>;
  for (const set of BUILTIN_QUESTION_SETS) {
    const row = sets.get(set.id);
    if (!row) {
      await store.insert("eu_question_sets", structuredClone(set));
      installed += 1;
      continue;
    }
    if (!untouchedBuiltin(row)) continue;
    // A set the code retired is taken out of use; nothing else about publication is the installer's to change.
    const retire = set.publication_status === "disabled" && row.publication_status !== "disabled";
    if (retire || !sameContent(row, set, SET_CONTENT_FIELDS)) {
      await store.update("eu_question_sets", set.id, {
        ...pick(set, SET_CONTENT_FIELDS),
        ...(retire ? { publication_status: "disabled" as const } : {}),
        created_at: set.created_at,
        updated_at: set.updated_at,
      });
      updated += 1;
    }
  }
  return { installed, updated };
}

export async function builtinStatus(store: EuStore): Promise<BuiltinStatus> {
  const videos = (await existing(store, "eu_videos", BUILTIN_VIDEOS.map((v) => v.id))) as Map<string, EuVideoRow>;
  const sets = (await existing(store, "eu_question_sets", BUILTIN_QUESTION_SETS.map((s) => s.id))) as Map<string, EuQuestionSetRow>;
  let outdated = 0;
  for (const video of BUILTIN_VIDEOS) {
    const row = videos.get(video.id);
    if (row && !sameContent(row, video, VIDEO_CONTENT_FIELDS)) outdated += 1;
  }
  for (const set of BUILTIN_QUESTION_SETS) {
    const row = sets.get(set.id);
    if (row && !sameContent(row, set, SET_CONTENT_FIELDS)) outdated += 1;
  }
  return { available: BUILTIN_VIDEOS.length + BUILTIN_QUESTION_SETS.length, installed: videos.size + sets.size, outdated };
}
