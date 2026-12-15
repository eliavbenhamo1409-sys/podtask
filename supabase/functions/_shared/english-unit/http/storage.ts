/**
 * A private Supabase Storage bucket as the engine's `FileService`, over the
 * few calls of supabase-js's `storage.from(bucket)` it needs (described
 * here, so that this file imports no client and is tested in Node).
 *
 * The browser never gets a path of its choosing: the server names the path,
 * the browser receives a signed upload URL for exactly that object, and
 * sends the raw file to it. Reads are short-lived signed URLs or downloads
 * by the server. The bucket's own limits (size, MIME types) refuse anything
 * else; the use cases check the stored size again on commit.
 */
import { EU_LIMITS, type FileService, type UploadTarget } from "../services.ts";

interface StorageError {
  message: string;
}

type Answer<T> = PromiseLike<{ data: T | null; error: StorageError | null }>;

/** The calls of `supabase.storage.from(bucket)` used here. */
export interface StorageBucket {
  createSignedUploadUrl(path: string, options?: { upsert: boolean }): Answer<{ signedUrl: string; token: string; path: string }>;
  createSignedUrl(path: string, expiresIn: number): Answer<{ signedUrl: string }>;
  download(path: string): Answer<Blob>;
  remove(paths: string[]): Answer<unknown>;
  list(path?: string, options?: { limit?: number; search?: string }): Answer<Array<{ name: string; metadata: Record<string, unknown> | null }>>;
}

export interface StorageFilesOptions {
  /** The project's public (anon) key, which the storage endpoint expects with any request. */
  publicKey: string;
  now?: () => number;
}

/** How many paths one remove call takes at most. */
const REMOVE_BATCH = 100;

function failed(what: string, error: StorageError): Error {
  return new Error(`storage ${what}: ${error.message}`);
}

export function storageFiles(bucket: StorageBucket, options: StorageFilesOptions): FileService {
  const now = options.now ?? (() => Date.now());
  return {
    async createUpload(path, { contentType }): Promise<UploadTarget> {
      const { data, error } = await bucket.createSignedUploadUrl(path, { upsert: true });
      if (error || !data) throw failed("upload", error ?? { message: "no signed URL" });
      return {
        url: data.signedUrl,
        method: "PUT",
        headers: { "content-type": contentType, "x-upsert": "true", apikey: options.publicKey },
        path,
        expires_at: new Date(now() + EU_LIMITS.uploadSeconds * 1000).toISOString(),
      };
    },

    async stat(path) {
      const slash = path.lastIndexOf("/");
      const folder = slash >= 0 ? path.slice(0, slash) : "";
      const name = slash >= 0 ? path.slice(slash + 1) : path;
      const { data, error } = await bucket.list(folder, { limit: 100, search: name });
      if (error) throw failed("stat", error);
      // `search` matches a prefix; only the object with exactly this name counts.
      const found = (data ?? []).find((entry) => entry.name === name);
      if (!found) return null;
      const size = found.metadata?.size;
      return { bytes: typeof size === "number" ? size : Number(size ?? 0) };
    },

    async signedUrl(path, seconds) {
      const { data, error } = await bucket.createSignedUrl(path, seconds);
      if (error || !data) throw failed("signed URL", error ?? { message: "no URL" });
      return data.signedUrl;
    },

    async read(path) {
      const { data, error } = await bucket.download(path);
      if (error || !data) throw failed("read", error ?? { message: "no data" });
      return new Uint8Array(await data.arrayBuffer());
    },

    async remove(paths) {
      for (let start = 0; start < paths.length; start += REMOVE_BATCH) {
        const { error } = await bucket.remove(paths.slice(start, start + REMOVE_BATCH));
        if (error) throw failed("remove", error);
      }
    },
  };
}
