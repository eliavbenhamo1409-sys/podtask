/**
 * Loads a student submission file from Supabase Storage as TEXT for the
 * grounded planner (`_shared/grounding`):
 *
 * - PDF: page-by-page text with unpdf (the serverless build of pdf.js). The
 *   original bytes are kept so the caller can fall back to the model reading
 *   the PDF when the text layer is missing (scanned pages).
 * - DOCX: paragraphs from `word/document.xml`; heading styles become "# "
 *   lines and Word's page breaks become form feeds, so sections and
 *   (approximate) page numbers survive.
 * - TXT / MD: read as UTF-8.
 *
 * No 30k cut any more: the whole work is read, up to MAX_TEXT_CHARS (about a
 * 400-page book); anything beyond is reported as truncated, never hidden.
 * The 2026-12-01 incident came from that cut: the planner only ever saw the
 * first part of a book.
 */

// @ts-expect-error -- esm.sh URL resolved at runtime in Edge Functions.
import JSZip from "https://esm.sh/jszip@3.10.1";
// @ts-expect-error -- npm specifier resolved at runtime in Edge Functions.
import { extractText, getDocumentProxy } from "npm:unpdf@2.2.3";
import { uploadFileToOpenAI } from "./openai.ts";

interface SbStorageClient {
  storage: {
    from(bucket: string): {
      download(path: string): Promise<{
        data: Blob | null;
        error: { message: string } | null;
      }>;
    };
  };
}

const ASSIGNMENT_BUCKET = "assignment-files";
export const MAX_TEXT_CHARS = 600_000;

export type LoadedDocument =
  | {
      kind: "pdf";
      pages: Array<{ page: number; text: string }>;
      /** Present when text extraction failed or found almost nothing. */
      extractionError: string | null;
      bytes: Uint8Array;
      filename: string;
      mimeType: string;
      sizeBytes: number;
    }
  | {
      kind: "text";
      text: string;
      truncated: boolean;
      format: "docx" | "plain";
      filename: string;
      mimeType: string;
      sizeBytes: number;
    };

export interface SubmissionFileRef {
  filePath: string | null;
  originalFilename: string | null;
  mimeType: string | null;
  fileSizeBytes: number | null;
}

export class DocumentLoadError extends Error {
  status: number;
  constructor(message: string, status = 422) {
    super(message);
    this.status = status;
    this.name = "DocumentLoadError";
  }
}

export async function loadSubmissionDocument(
  sb: SbStorageClient,
  submission: SubmissionFileRef,
): Promise<LoadedDocument> {
  if (!submission.filePath) {
    throw new DocumentLoadError("submission_file_missing");
  }
  const filename = submission.originalFilename ?? "submission";
  const mime = (submission.mimeType ?? guessMimeFromName(filename)).toLowerCase();

  const { data: blob, error } = await sb.storage.from(ASSIGNMENT_BUCKET).download(submission.filePath);
  if (error || !blob) {
    throw new DocumentLoadError(`storage_download_failed:${error?.message ?? "no_blob"}`, 502);
  }
  const sizeBytes = submission.fileSizeBytes ?? blob.size;

  if (mime === "application/pdf" || filename.toLowerCase().endsWith(".pdf")) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let pages: Array<{ page: number; text: string }> = [];
    let extractionError: string | null = null;
    try {
      // pdf.js may detach the buffer it is given; keep the original for the fallback.
      const pdf = await getDocumentProxy(bytes.slice());
      const { text } = (await extractText(pdf, { mergePages: false })) as { totalPages: number; text: string[] };
      let total = 0;
      for (let i = 0; i < text.length; i++) {
        const t = String(text[i] ?? "");
        total += t.length;
        if (total > MAX_TEXT_CHARS) break;
        pages.push({ page: i + 1, text: t });
      }
      const letters = pages.reduce((s, p) => s + (p.text.match(/\p{L}/gu)?.length ?? 0), 0);
      if (letters < 200) extractionError = "no_text_layer";
    } catch (err) {
      pages = [];
      extractionError = `pdf_extract_failed:${(err as Error)?.message?.slice(0, 80) ?? "unknown"}`;
    }
    return { kind: "pdf", pages, extractionError, bytes, filename, mimeType: "application/pdf", sizeBytes };
  }

  if (mime === "text/plain" || /\.(txt|md)$/i.test(filename)) {
    return finalizeText(await blob.text(), "plain", filename, mime, sizeBytes);
  }

  if (
    mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
    mime === "application/msword" ||
    /\.docx?$/i.test(filename)
  ) {
    return finalizeText(await extractDocxText(blob), "docx", filename, mime, sizeBytes);
  }

  throw new DocumentLoadError(`unsupported_mime:${mime}`);
}

/** Uploads the PDF to OpenAI for the scanned-document fallback (model reads the pages). */
export async function uploadPdfForModel(doc: Extract<LoadedDocument, { kind: "pdf" }>): Promise<string> {
  return await uploadFileToOpenAI(new Blob([doc.bytes], { type: "application/pdf" }), doc.filename);
}

function finalizeText(raw: string, format: "docx" | "plain", filename: string, mime: string, sizeBytes: number): LoadedDocument {
  const cleaned = raw.replace(/\r\n/g, "\n").trim();
  if (cleaned.replace(/\f/g, "").trim().length === 0) {
    throw new DocumentLoadError("empty_document");
  }
  const truncated = cleaned.length > MAX_TEXT_CHARS;
  return {
    kind: "text",
    text: truncated ? cleaned.slice(0, MAX_TEXT_CHARS) : cleaned,
    truncated,
    format,
    filename,
    mimeType: mime,
    sizeBytes,
  };
}

function guessMimeFromName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".docx")) return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (lower.endsWith(".doc")) return "application/msword";
  if (lower.endsWith(".txt") || lower.endsWith(".md")) return "text/plain";
  return "application/octet-stream";
}

interface JSZipFile {
  async(type: "string"): Promise<string>;
}
interface JSZipInstance {
  file(path: string): JSZipFile | null;
}
interface JSZipStatic {
  loadAsync(data: ArrayBuffer): Promise<JSZipInstance>;
}

/** Heading level from a paragraph style id (English, localised Word digits, Hebrew names). */
export function headingLevel(styleId: string | null): number {
  if (!styleId) return 0;
  const s = styleId.trim();
  if (/^title$/i.test(s)) return 1;
  let m = s.match(/^(?:heading|כותרת)\s*([1-6])$/i);
  if (m) return Number(m[1]);
  m = s.match(/^([1-6])$/); // localised Word (Hebrew UI) stores built-in headings as "1".."6"
  if (m) return Number(m[1]);
  return 0;
}

/**
 * Plain text of a DOCX: one line per paragraph, "# " / "## " for heading
 * styles, a form feed at Word's last rendered page breaks and explicit page
 * breaks (approximate page numbers for references).
 */
export async function extractDocxText(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const zip = await (JSZip as unknown as JSZipStatic).loadAsync(buf);
  const docFile = zip.file("word/document.xml");
  if (!docFile) {
    throw new DocumentLoadError("docx_missing_document_xml");
  }
  return docxXmlToText(await docFile.async("string"));
}

export function docxXmlToText(xml: string): string {
  const out: string[] = [];
  const paragraphRe = /<w:p[\s>][\s\S]*?<\/w:p>/g;
  const tokenRe = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\s+w:type="page"\s*\/>|<w:lastRenderedPageBreak\/>/g;
  for (const para of xml.match(paragraphRe) ?? []) {
    const style = para.match(/<w:pStyle\s+w:val="([^"]+)"/)?.[1] ?? null;
    const level = headingLevel(style);
    let line = "";
    let pageBreak = false;
    tokenRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = tokenRe.exec(para)) !== null) {
      if (m[1] !== undefined) line += decodeXmlEntities(m[1]);
      else if (m[0].startsWith("<w:tab")) line += " ";
      else pageBreak = true;
    }
    if (pageBreak) out.push("\f");
    const text = line.trim();
    if (!text) continue;
    out.push(level > 0 && text.length <= 140 ? `${"#".repeat(Math.min(level, 6))} ${text}` : text);
  }
  // Paragraphs are separated by blank lines so the section detector sees them.
  return out.join("\n\n").replace(/\n\n\f\n\n/g, "\n\f\n");
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, d) => String.fromCodePoint(Number(d)))
    .replace(/&amp;/g, "&");
}
