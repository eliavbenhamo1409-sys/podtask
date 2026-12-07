/**
 * In-memory `EuServices`: files in a Map, no model providers.
 *
 * Used by the Node tests and by the local development gate (never in a
 * production build). With no provider configured, the unit takes the paths
 * that need no model: a teacher assesses, written support stands in for a
 * live voice. A test that wants a model passes a scripted one in `options`.
 */
import type { EuHooks, EuServices, FileService, UploadTarget } from "./services.ts";
import { EU_LIMITS } from "./services.ts";

export class MemoryFileService implements FileService {
  readonly objects = new Map<string, Uint8Array>();
  /** Upload targets that were handed out and not used yet: token -> path. */
  readonly pending = new Map<string, { path: string; maxBytes: number; expiresAt: number }>();
  private counter = 0;
  private readonly bucket: string;
  private readonly clock: () => number;

  // Plain fields, not parameter properties: this file also runs under Node's type stripping.
  constructor(bucket: string, clock: () => number = () => Date.now()) {
    this.bucket = bucket;
    this.clock = clock;
  }

  async createUpload(path: string, options: { contentType: string; maxBytes: number }): Promise<UploadTarget> {
    this.counter += 1;
    const token = `${this.bucket}-${this.counter.toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const expiresAt = this.clock() + EU_LIMITS.uploadSeconds * 1000;
    this.pending.set(token, { path, maxBytes: options.maxBytes, expiresAt });
    return {
      // The development gate serves this route; tests call `put` or `fulfil` directly.
      url: `/api/eu-dev/upload/${token}`,
      method: "PUT",
      headers: { "content-type": options.contentType },
      path,
      expires_at: new Date(expiresAt).toISOString(),
    };
  }

  /** Completes an upload by its token, as the development upload route does. Returns false for an unknown or expired token. */
  fulfil(token: string, bytes: Uint8Array): boolean {
    const target = this.pending.get(token);
    if (!target || target.expiresAt < this.clock() || bytes.byteLength > target.maxBytes) return false;
    this.pending.delete(token);
    this.objects.set(target.path, bytes);
    return true;
  }

  /** Stores an object directly (tests). */
  put(path: string, bytes: Uint8Array): void {
    this.objects.set(path, bytes);
  }

  async stat(path: string): Promise<{ bytes: number } | null> {
    const found = this.objects.get(path);
    return found ? { bytes: found.byteLength } : null;
  }

  async signedUrl(path: string, seconds: number): Promise<string> {
    if (!this.objects.has(path)) throw new Error("object not found");
    return `/api/eu-dev/file/${this.bucket}/${encodeURIComponent(path)}?ttl=${seconds}`;
  }

  async read(path: string): Promise<Uint8Array> {
    const found = this.objects.get(path);
    if (!found) throw new Error("object not found");
    return found;
  }

  async remove(paths: readonly string[]): Promise<void> {
    for (const path of paths) this.objects.delete(path);
  }
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function randomToken(bytes: number): string {
  const raw = crypto.getRandomValues(new Uint8Array(bytes));
  let out = "";
  for (const b of raw) out += b.toString(16).padStart(2, "0");
  return out;
}

export interface MemoryServices extends EuServices {
  recordings: MemoryFileService;
  documents: MemoryFileService;
}

export function memoryServices(options: Partial<Omit<EuServices, "recordings" | "documents">> & { clock?: () => number } = {}): MemoryServices {
  const { clock, ...over } = options;
  return {
    recordings: new MemoryFileService("recordings", clock),
    documents: new MemoryFileService("documents", clock),
    evaluation: { speech: null, assessor: null, versions: { engine: "eu-engine-1", prompt: "none", models: {} } },
    feedback: null,
    projectAnalysis: null,
    voice: null,
    randomToken,
    sha256: sha256Hex,
    ...over,
  };
}

/** Hooks that do nothing, for tests of code that should not depend on the learning side. */
export const NO_HOOKS: EuHooks = {
  afterEvaluation: async () => {},
  afterReview: async () => {},
};
