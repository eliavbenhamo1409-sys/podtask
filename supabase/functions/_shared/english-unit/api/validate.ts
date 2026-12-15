/**
 * Input validation for actions. Small on purpose: no dependency, the same
 * code in Deno, Node and the browser bundle. Every reader throws
 * `invalid(<code>)`, and the code names the field, never echoes the value.
 */
import { invalid } from "../store.ts";

export type Raw = Record<string, unknown>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function object(raw: unknown, field = "input"): Raw {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) throw invalid(`${field}_must_be_an_object`);
  return raw as Raw;
}

/** An action that takes nothing. Anything sent is ignored. */
export function nothing(_raw: unknown): Record<string, never> {
  return {};
}

export function uuid(value: unknown, field: string): string {
  if (typeof value !== "string" || !UUID.test(value)) throw invalid(`${field}_must_be_an_id`);
  return value.toLowerCase();
}

/**
 * Whether Postgres can store the text: no NUL character and no half of a
 * surrogate pair (it refuses both, in text and in jsonb). A loop and not a
 * regular expression with a lookbehind, which older Safari cannot parse.
 */
export function storable(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code === 0) return false;
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false;
    }
  }
  return true;
}

export function text(value: unknown, field: string, options: { min?: number; max: number; trim?: boolean } = { max: 2000 }): string {
  if (typeof value !== "string") throw invalid(`${field}_must_be_text`);
  // Refused at the door, so that both stores refuse it the same way (and never with a database error).
  if (!storable(value)) throw invalid(`${field}_malformed`);
  const out = options.trim === false ? value : value.trim();
  if (out.length < (options.min ?? 0)) throw invalid(`${field}_too_short`);
  if (out.length > options.max) throw invalid(`${field}_too_long`);
  return out;
}

export function oneOf<T extends string | number>(value: unknown, field: string, allowed: readonly T[]): T {
  if (!allowed.includes(value as T)) throw invalid(`${field}_not_allowed`);
  return value as T;
}

export function integer(value: unknown, field: string, options: { min: number; max: number }): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < options.min || value > options.max) throw invalid(`${field}_out_of_range`);
  return value;
}

export function number(value: unknown, field: string, options: { min: number; max: number }): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < options.min || value > options.max) throw invalid(`${field}_out_of_range`);
  return value;
}

/** A point in time as the server wrote it (an ISO 8601 string), for example the `updated_at` a screen showed. */
export function time(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length > 40 || !Number.isFinite(Date.parse(value))) throw invalid(`${field}_must_be_a_time`);
  return value;
}

export function boolean(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") throw invalid(`${field}_must_be_true_or_false`);
  return value;
}

/** Reads a field that may be absent or null. */
export function optional<T>(value: unknown, read: (value: unknown) => T): T | undefined {
  return value === undefined || value === null ? undefined : read(value);
}

/** Reads a field that may be null (and treats absent as null). */
export function nullable<T>(value: unknown, read: (value: unknown) => T): T | null {
  return value === undefined || value === null ? null : read(value);
}

export function list<T>(value: unknown, field: string, read: (item: unknown, index: number) => T, options: { max: number; min?: number } = { max: 200 }): T[] {
  if (!Array.isArray(value)) throw invalid(`${field}_must_be_a_list`);
  if (value.length > options.max) throw invalid(`${field}_too_long`);
  if (value.length < (options.min ?? 0)) throw invalid(`${field}_too_short`);
  return value.map(read);
}
