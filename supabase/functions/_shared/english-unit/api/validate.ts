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

export function text(value: unknown, field: string, options: { min?: number; max: number; trim?: boolean } = { max: 2000 }): string {
  if (typeof value !== "string") throw invalid(`${field}_must_be_text`);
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
