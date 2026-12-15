/**
 * Class join codes. A teacher gets the code once, when she creates the class
 * or resets it; only its hash is stored. Students type it, so the alphabet
 * leaves out characters that are easy to confuse (0/O, 1/I/L).
 */
import type { EuServices } from "../services.ts";

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const JOIN_CODE_LENGTH = 8;

/** What a student typed, as the code is stored: upper case, no spaces or dashes. */
export function normalizeJoinCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function newJoinCode(services: Pick<EuServices, "randomToken">): string {
  // Two hex characters per byte; each byte picks one letter. The small modulo bias does not matter for a join code.
  const hex = services.randomToken(JOIN_CODE_LENGTH);
  let code = "";
  for (let i = 0; i < JOIN_CODE_LENGTH; i++) code += ALPHABET[parseInt(hex.slice(i * 2, i * 2 + 2), 16) % ALPHABET.length];
  return code;
}

export async function hashJoinCode(services: Pick<EuServices, "sha256">, code: string): Promise<string> {
  return await services.sha256(`eu-class-code:${normalizeJoinCode(code)}`);
}

/** How a code is shown: two groups of four. */
export function formatJoinCode(code: string): string {
  const clean = normalizeJoinCode(code);
  return `${clean.slice(0, 4)}-${clean.slice(4)}`;
}
