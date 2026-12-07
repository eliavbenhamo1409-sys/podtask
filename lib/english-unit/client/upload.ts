/**
 * Sends a file to the place the server named (`UploadTarget`): a recording
 * or a project document goes straight to private storage, never through this
 * app's server. A failed attempt is retried a few times before the screen is
 * told, because a school network drops requests and a student must not lose
 * an answer to one of them.
 */
import type { UploadTarget } from "@/lib/english-unit/types";

export type UploadResult = { ok: true } | { ok: false; detail: string };

export interface UploadOptions {
  signal?: AbortSignal;
  /** Attempts in all. Default 3. */
  attempts?: number;
}

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new DOMException("aborted", "AbortError"));
    });
  });
}

export async function uploadFile(target: UploadTarget, body: Blob, options: UploadOptions = {}): Promise<UploadResult> {
  const attempts = Math.max(1, options.attempts ?? 3);
  let detail = "upload_failed";
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    if (options.signal?.aborted) return { ok: false, detail: "aborted" };
    try {
      const response = await fetch(target.url, { method: target.method, headers: target.headers, body, signal: options.signal });
      if (response.ok) return { ok: true };
      detail = `http_${response.status}`;
      // The target itself was refused (expired, too large, wrong type): asking again will not help.
      if (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429) return { ok: false, detail };
    } catch {
      if (options.signal?.aborted) return { ok: false, detail: "aborted" };
      detail = "network";
    }
    if (attempt < attempts) {
      try {
        await wait(400 * attempt * attempt, options.signal);
      } catch {
        return { ok: false, detail: "aborted" };
      }
    }
  }
  return { ok: false, detail };
}
