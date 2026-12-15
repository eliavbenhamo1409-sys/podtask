/**
 * What the project screen checks about a file before it asks the server for
 * anywhere to put it, and the language of a short text it shows.
 *
 * The server checks the type it is told and the size of the stored object
 * again; this only lets the screen say in words, at once, why a file cannot
 * be used. Relative imports only, so the unit's Node tests can run it.
 */
import { PROJECT_DOCUMENT_MIMES, PROJECT_DOCUMENT_TYPES, type ProjectDocumentType } from "../../../supabase/functions/_shared/english-unit/project/rules.ts";
import { EU_LIMITS } from "../../../supabase/functions/_shared/english-unit/services.ts";

/**
 * The type the server takes for a file: the browser's own when it is one of
 * ours, otherwise the one its extension names. Browsers often give no type
 * for a .docx, and a few give a different one; null for anything else.
 */
export function documentType(file: { name: string; type: string }): ProjectDocumentType | null {
  const declared = PROJECT_DOCUMENT_MIMES.find((mime) => mime === file.type);
  if (declared) return declared;
  const dot = file.name.lastIndexOf(".");
  const extension = dot >= 0 ? file.name.slice(dot + 1).trim().toLowerCase() : "";
  return PROJECT_DOCUMENT_MIMES.find((mime) => PROJECT_DOCUMENT_TYPES[mime] === extension) ?? null;
}

export type FileRefusal = "type" | "empty" | "too_large";

/** Why a file cannot be uploaded as her project's document, or null when it can. */
export function fileRefusal(file: { name: string; type: string; size: number }): FileRefusal | null {
  if (!documentType(file)) return "type";
  if (file.size <= 0) return "empty";
  if (file.size > EU_LIMITS.projectDocumentMaxBytes) return "too_large";
  return null;
}

/** The upload limit in whole megabytes, as the screen says it. */
export const DOCUMENT_MAX_MB = Math.floor(EU_LIMITS.projectDocumentMaxBytes / (1024 * 1024));

/** A file's name as the server takes it (1 to 200 characters), and one made from its type when it has none. */
export function documentName(file: { name: string }, type: ProjectDocumentType): string {
  const name = file.name.trim().slice(0, 200).trim();
  return name !== "" ? name : `project.${PROJECT_DOCUMENT_TYPES[type]}`;
}

/**
 * The language of a short text she or her document wrote, when it is plain:
 * Hebrew letters only, or Latin letters only. Mixed or neither, undefined:
 * the text keeps the page's language. A screen reader reads each in its
 * own voice (WCAG 3.1.2).
 */
export function textLang(text: string): "he" | "en" | undefined {
  const hebrew = /[֐-׿]/.test(text);
  const latin = /[A-Za-z]/.test(text);
  if (hebrew === latin) return undefined;
  return hebrew ? "he" : "en";
}
