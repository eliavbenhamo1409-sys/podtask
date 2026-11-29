import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Loose UUID check used to tell real Supabase ids from demo ids such as
 * `a1`, `int-a4` or `self-…`. Non-UUID ids always stay on the mock path.
 */
export function isUuidLike(id: string): boolean {
  return /^[0-9a-f-]{36}$/i.test(id);
}

export function formatTime(seconds: number) {
  const m = Math.floor(seconds / 60)
    .toString()
    .padStart(2, "0");
  const s = (seconds % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

/**
 * "28.04.2026": the one date format of the Ocean skin (DESIGN.md §4), the
 * same in Hebrew and English, matching the top bar. UTC, so the server and
 * the client always agree.
 */
export function formatDotDate(value: string | number | Date): string | null {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `${dd}.${mm}.${d.getUTCFullYear()}`;
}
