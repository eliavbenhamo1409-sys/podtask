/**
 * Document intelligence, deterministic part (spec §7 "Document Intelligence"):
 * the full text (no 30k cut), its sections, page references, the position of
 * every section (beginning / middle / end of the body) and an honest
 * extraction-quality verdict. The model only reads this map; it never
 * decides what the document contains on its own.
 */
import {
  applyRunOrder,
  cleanText,
  fixReversedHebrewLine,
  hebrewReversalSignal,
  injectionSignals,
  joinHyphenatedLatin,
  pdfRunOrderNeeded,
  textStats,
} from "./text.ts";
import type { DocPage, DocumentInput, DocumentMap, ExtractionQuality, Position, Section, SectionKind } from "./types.ts";

/** Hard cap on stored text: ~ a 400-page book. Beyond it the map says so. */
export const MAX_DOCUMENT_CHARS = 600_000;

const KNOWN_HEADINGS = new Set(
  [
    "מבוא", "הקדמה", "פתיחה", "פתח דבר", "רקע", "רקע תיאורטי", "סקירת ספרות", "שיטה", "שיטת המחקר", "מתודולוגיה",
    "ממצאים", "תוצאות", "דיון", "דיון ומסקנות", "סיכום", "סיכום ומסקנות", "מסקנות", "אחרית דבר", "אפילוג", "פרולוג",
    "ביבליוגרפיה", "מקורות", "רשימת מקורות", "תוכן עניינים", "תוכן העניינים", "נספחים", "נספח", "תודות", "הקדשה", "תקציר",
    "introduction", "background", "literature review", "method", "methods", "methodology", "findings", "results",
    "discussion", "conclusion", "conclusions", "summary", "prologue", "epilogue", "afterword", "references",
    "bibliography", "works cited", "appendix", "appendices", "table of contents", "contents", "acknowledgements",
    "acknowledgments", "dedication", "abstract",
  ].map((s) => s.toLowerCase()),
);

const CHAPTER_RE = /^(פרק|חלק|שער|יחידה|Chapter|Part|Section|Unit)\s+([\p{L}\p{N}'"׳״]{1,12})\b(.{0,100})$/iu;
const NUMBERED_RE = /^(\d{1,2}[.)]|\d{1,2}(?:\.\d{1,2}){1,2}\.?)\s+(\p{L}.{1,90})$/u;
const MD_RE = /^(#{1,6})\s+(.{1,140})$/;

interface Line {
  text: string;
  start: number;
  end: number;
}

interface HeadingCandidate {
  line: Line;
  title: string;
  level: number;
  strong: boolean;
}

function splitLines(text: string): Line[] {
  const out: Line[] = [];
  let pos = 0;
  for (const raw of text.split("\n")) {
    out.push({ text: raw, start: pos, end: pos + raw.length });
    pos += raw.length + 1;
  }
  return out;
}

function words(s: string): number {
  const m = s.trim().match(/\S+/g);
  return m ? m.length : 0;
}

function stripHeading(s: string): string {
  return s.replace(/[:：]\s*$/, "").replace(/\s+/g, " ").trim();
}

function classifyKind(title: string, body: string): SectionKind {
  const t = title.toLowerCase();
  if (/^(תוכן ה?עניינים|table of contents|contents)$/.test(t)) return "toc";
  if (/(ביבליוגרפיה|רשימת מקורות|^מקורות$|references|bibliography|works cited)/.test(t)) return "references";
  if (/^(נספח|נספחים|appendix|appendices)/.test(t)) return "appendix";
  if (/^(תודות|הקדשה|acknowledg|dedication)/.test(t)) return "front";
  const lines = body.split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length >= 4 && lines.filter((l) => /\s\d{1,3}$/.test(l) || /\.{3,}\s*\d{1,3}$/.test(l)).length / lines.length >= 0.5) {
    return "toc";
  }
  return "body";
}

function headingCandidates(lines: Line[]): HeadingCandidate[] {
  const out: HeadingCandidate[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.text.trim();
    if (!t || t.length > 140) continue;
    let m = t.match(MD_RE);
    if (m) {
      out.push({ line, title: stripHeading(m[2]), level: m[1].length, strong: true });
      continue;
    }
    m = t.match(CHAPTER_RE);
    if (m && words(t) <= 16) {
      out.push({ line, title: stripHeading(t), level: 1, strong: true });
      continue;
    }
    if (KNOWN_HEADINGS.has(stripHeading(t).toLowerCase())) {
      out.push({ line, title: stripHeading(t), level: 1, strong: true });
      continue;
    }
    m = t.match(NUMBERED_RE);
    if (m && words(m[2]) <= 12 && !/[.,;]$/.test(m[2]) && /\p{L}/u.test(m[2])) {
      out.push({ line, title: stripHeading(t), level: Math.min(3, m[1].replace(/[.)]$/, "").split(".").length), strong: true });
      continue;
    }
    // Weak: a short, isolated line followed by a real paragraph.
    const prevBlank = i === 0 || lines[i - 1].text.trim() === "";
    const next = lines.slice(i + 1).find((l) => l.text.trim() !== "");
    if (
      prevBlank &&
      next &&
      words(t) <= 8 &&
      /\p{L}{2}/u.test(t) &&
      !/[.,;!?״"”]$/.test(t) &&
      !/^[-•*–\d]/.test(t) &&
      words(next.text) >= 12
    ) {
      out.push({ line, title: stripHeading(t), level: 2, strong: false });
    }
  }
  return out;
}

function pageAtOffset(pages: DocumentMap["pages"], offset: number): number | null {
  if (!pages || pages.length === 0) return null;
  let lo = 0;
  let hi = pages.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (pages[mid].start <= offset) lo = mid;
    else hi = mid - 1;
  }
  return pages[lo].page;
}

interface Assembled {
  text: string;
  pages: DocumentMap["pages"];
  truncated: boolean;
  reversedFixed: boolean;
  runOrderFixed: boolean;
}

/**
 * Joins pages (recording their offsets) after the document-level text fixes,
 * which are decided on the whole text and applied page by page, so page
 * offsets always point into the final text.
 */
function assemble(input: DocumentInput): Assembled {
  let pageList: DocPage[] | null = null;
  if (input.pages && input.pages.length > 0) pageList = input.pages;
  else if ((input.text ?? "").includes("\f")) {
    pageList = (input.text ?? "").split("\f").map((t, i) => ({ page: i + 1, text: t }));
  }
  const pdf = input.source === "pdf_text";
  const cleaned = pageList
    ? pageList.map((p) => ({ page: p.page, text: cleanText(pdf ? joinHyphenatedLatin(p.text ?? "") : (p.text ?? "")) }))
    : null;
  const whole = cleaned ? cleaned.map((p) => p.text).join("\n\n") : cleanText(input.text ?? "");
  const reversedFixed = hebrewReversalSignal(whole).reversed;
  const runOrderFixed = !reversedFixed && pdf && pdfRunOrderNeeded(whole);
  const fix = (t: string): string => {
    let out = t;
    if (reversedFixed) out = out.split("\n").map(fixReversedHebrewLine).join("\n");
    if (runOrderFixed) out = applyRunOrder(out);
    return out;
  };

  if (cleaned) {
    const pages: Array<{ page: number; start: number; end: number }> = [];
    let text = "";
    for (const p of cleaned) {
      if (text) text += "\n\n";
      const start = text.length;
      text += fix(p.text);
      pages.push({ page: p.page, start, end: text.length });
    }
    const truncated = text.length > MAX_DOCUMENT_CHARS;
    return { text: truncated ? text.slice(0, MAX_DOCUMENT_CHARS) : text, pages, truncated, reversedFixed, runOrderFixed };
  }
  const text = fix(whole);
  const truncated = text.length > MAX_DOCUMENT_CHARS;
  return { text: truncated ? text.slice(0, MAX_DOCUMENT_CHARS) : text, pages: null, truncated, reversedFixed, runOrderFixed };
}

function assessQuality(text: string, pages: DocumentMap["pages"], truncated: boolean, reversedFixed: boolean, runOrderFixed: boolean): ExtractionQuality {
  const stats = textStats(text);
  const issues: string[] = [];
  const readableRatio = stats.nonSpace > 0 ? Math.round((stats.readable / stats.nonSpace) * 1000) / 1000 : 0;
  const garbledShare = stats.nonSpace > 0 ? stats.garbled / stats.nonSpace : 0;
  const lowTextPages: number[] = [];
  if (pages) {
    for (const p of pages) {
      const letters = (text.slice(p.start, p.end).match(/\p{L}/gu) ?? []).length;
      if (letters < 40) lowTextPages.push(p.page);
    }
  }
  if (reversedFixed) issues.push("reversed_hebrew_fixed");
  if (runOrderFixed) issues.push("pdf_run_order_fixed");
  if (truncated) issues.push("truncated");
  if (garbledShare > 0.01) issues.push("garbled_characters");
  if (lowTextPages.length) issues.push(`low_text_pages:${lowTextPages.join(",")}`);

  const letters = (text.match(/\p{L}/gu) ?? []).length;
  const lowShare = pages && pages.length ? lowTextPages.length / pages.length : 0;
  let status: ExtractionQuality["status"];
  if (letters < 200) status = "empty";
  else if (readableRatio < 0.6 || garbledShare > 0.05 || lowShare > 0.5) status = "poor";
  else if (truncated || garbledShare > 0.01 || lowShare > 0.1 || lowTextPages.length > 0) status = "partial";
  else status = "good";
  if (letters < 1500 && status === "good") issues.push("very_short");
  return { status, readableRatio, issues, lowTextPages };
}

/** Even segments at paragraph boundaries when the document has no usable headings. */
function segmentBody(text: string, from: number, to: number, target: number): Array<{ start: number; end: number }> {
  const span = to - from;
  const count = Math.max(3, Math.min(12, Math.round(span / target)));
  const size = span / count;
  const out: Array<{ start: number; end: number }> = [];
  let start = from;
  for (let k = 1; k < count; k++) {
    const ideal = Math.round(from + size * k);
    const para = text.indexOf("\n\n", ideal);
    const cut = para > 0 && para < ideal + size / 2 ? para + 2 : ideal;
    if (cut <= start + 200) continue;
    out.push({ start, end: cut });
    start = cut;
  }
  out.push({ start, end: to });
  return out;
}

function firstWords(s: string, n: number): string {
  const ws = s.trim().split(/\s+/).slice(0, n).join(" ");
  return ws.length > 70 ? ws.slice(0, 70) + "…" : ws;
}

export function buildDocumentMap(input: DocumentInput): DocumentMap {
  const assembled = assemble(input);
  const text = assembled.text;
  const pages = assembled.pages;
  const quality = assessQuality(text, pages, assembled.truncated, assembled.reversedFixed, assembled.runOrderFixed);

  const lines = splitLines(text);
  let candidates = headingCandidates(lines);
  const strong = candidates.filter((c) => c.strong);
  if (strong.length >= 3) candidates = strong;

  // Raw sections from headings.
  type Raw = { title: string; level: number; start: number; end: number; headed: boolean };
  const raw: Raw[] = [];
  if (candidates.length > 0 && candidates[0].line.start > 0) {
    raw.push({ title: "", level: 1, start: 0, end: candidates[0].line.start, headed: false });
  }
  candidates.forEach((c, i) => {
    raw.push({
      title: c.title,
      level: c.level,
      start: c.line.start,
      end: i + 1 < candidates.length ? candidates[i + 1].line.start : text.length,
      headed: true,
    });
  });
  if (raw.length === 0) raw.push({ title: "", level: 1, start: 0, end: text.length, headed: false });

  // Merge headings with (almost) no body into the next section.
  const merged: Raw[] = [];
  for (let i = 0; i < raw.length; i++) {
    const r = raw[i];
    const bodyChars = text.slice(r.start, r.end).trim().length - r.title.length;
    if (r.headed && bodyChars < 120 && i + 1 < raw.length && raw[i + 1].headed) {
      raw[i + 1] = { ...raw[i + 1], title: `${r.title} — ${raw[i + 1].title}`, start: r.start, level: Math.min(r.level, raw[i + 1].level) };
      continue;
    }
    merged.push(r);
  }

  // Classify.
  type Classified = Raw & { kind: SectionKind };
  let classified: Classified[] = merged.map((r) => {
    const body = text.slice(r.start, r.end);
    let kind = r.headed ? classifyKind(r.title, body) : "body";
    if (!r.headed && r.start === 0 && merged.length > 1) {
      kind = body.trim().length < 1500 ? "front" : "body";
    }
    return { ...r, kind };
  });

  // Fallback: too few body sections in a long document -> even segments.
  const bodyChars = classified.filter((c) => c.kind === "body").reduce((s, c) => s + (c.end - c.start), 0);
  const bodyCount = classified.filter((c) => c.kind === "body").length;
  if (bodyCount < 3 && bodyChars > 6000) {
    const out: Classified[] = [];
    for (const c of classified) {
      if (c.kind !== "body" || c.end - c.start < 3000) {
        out.push(c);
        continue;
      }
      const parts = segmentBody(text, c.start, c.end, 5000);
      parts.forEach((p, k) => {
        const head = c.headed && k === 0 ? c.title : firstWords(text.slice(p.start, p.end), 8);
        out.push({ title: head, level: c.level, start: p.start, end: p.end, headed: c.headed && k === 0, kind: "body" });
      });
    }
    classified = out;
  }

  // Positions over the body span.
  const body = classified.filter((c) => c.kind === "body");
  const bodyStart = body.length ? body[0].start : 0;
  const bodyEnd = body.length ? body[body.length - 1].end : text.length;
  const span = Math.max(1, bodyEnd - bodyStart);
  const positionOf = (c: { start: number; end: number }): Position => {
    const mid = ((c.start + c.end) / 2 - bodyStart) / span;
    return mid < 1 / 3 ? "beginning" : mid < 2 / 3 ? "middle" : "end";
  };

  const sections: Section[] = classified.map((c, i) => {
    const sectionText = text.slice(c.start, c.end);
    return {
      id: `s${i + 1}`,
      index: i,
      title: c.title || firstWords(sectionText, 8) || `${i + 1}`,
      level: c.level,
      kind: c.kind,
      start: c.start,
      end: c.end,
      pageStart: pageAtOffset(pages, c.start),
      pageEnd: pageAtOffset(pages, Math.max(c.start, c.end - 1)),
      position: positionOf(c),
      words: words(sectionText),
      headed: c.headed,
    };
  });

  return {
    text,
    source: input.source,
    sections,
    pages,
    stats: { chars: text.length, words: words(text), pages: pages ? pages.length : null, bodySections: body.length },
    quality,
    injectionSignals: injectionSignals(text),
  };
}

export function bodySections(map: DocumentMap): Section[] {
  return map.sections.filter((s) => s.kind === "body");
}

export function sectionById(map: DocumentMap, id: string | null | undefined): Section | null {
  return id ? (map.sections.find((s) => s.id === id) ?? null) : null;
}

export function sectionAt(map: DocumentMap, offset: number): Section | null {
  return map.sections.find((s) => offset >= s.start && offset < s.end) ?? null;
}

export function pageAt(map: DocumentMap, offset: number): number | null {
  return pageAtOffset(map.pages, offset);
}

export function sectionText(map: DocumentMap, s: Section): string {
  return map.text.slice(s.start, s.end);
}
