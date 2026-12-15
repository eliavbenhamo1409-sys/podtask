/**
 * Tokens and hashes, from Web Crypto (Deno, Node and browsers alike).
 * Join codes, guardian links and other secrets are stored only as their
 * SHA-256; the token itself is shown once.
 */

/** A random token of `bytes` bytes, as lowercase hex (safe in a URL). */
export function randomToken(bytes: number): string {
  const raw = crypto.getRandomValues(new Uint8Array(bytes));
  let out = "";
  for (const byte of raw) out += byte.toString(16).padStart(2, "0");
  return out;
}

/** SHA-256 of the text's UTF-8 bytes, as lowercase hex. */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
