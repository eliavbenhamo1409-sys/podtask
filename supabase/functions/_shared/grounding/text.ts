/**
 * Text clean-up and extraction-quality checks for submitted documents.
 *
 * Hebrew PDFs often extract in VISUAL order (each line reversed: "לש" for
 * "של"). The detector counts words that start with a Hebrew final letter
 * (impossible in logical order) against words that end with one; when the
 * document is clearly reversed, every Hebrew line is flipped back and its
 * left-to-right runs (numbers, Latin words) are restored.
 */
import { normalizeToken } from "../overlap.ts";

const ZERO_WIDTH = /[​-‍⁠﻿‎‏‪-‮⁦-⁩]/g;
const FINAL_LETTERS = "ךםןףץ";
const HEBREW_WORD = /[א-ת]{2,}/g;
const LTR_RUN = /[A-Za-z0-9][A-Za-z0-9.,:%/'’\-]*[A-Za-z0-9%]|[A-Za-z0-9]/g;
const MIRROR: Record<string, string> = { "(": ")", ")": "(", "[": "]", "]": "[", "{": "}", "}": "{", "<": ">", ">": "<" };

export function cleanText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/ /g, " ")
    .replace(ZERO_WIDTH, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export interface ReversalSignal {
  startFinal: number;
  endFinal: number;
  reversed: boolean;
}

/** Counts Hebrew words beginning vs ending with a final letter. */
export function hebrewReversalSignal(text: string): ReversalSignal {
  let startFinal = 0;
  let endFinal = 0;
  for (const m of text.matchAll(HEBREW_WORD)) {
    const w = m[0];
    if (FINAL_LETTERS.includes(w[0])) startFinal += 1;
    if (FINAL_LETTERS.includes(w[w.length - 1])) endFinal += 1;
  }
  return { startFinal, endFinal, reversed: startFinal >= 8 && startFinal > endFinal * 1.5 };
}

/** Flips one visually-ordered Hebrew line back to logical order. */
export function fixReversedHebrewLine(line: string): string {
  if (!/[א-ת]/.test(line)) return line;
  const flipped = Array.from(line)
    .reverse()
    .map((c) => MIRROR[c] ?? c)
    .join("");
  // Left-to-right runs were reversed with the line: restore them.
  return flipped.replace(LTR_RUN, (run) => Array.from(run).reverse().join(""));
}

export function fixReversedHebrew(text: string): { text: string; fixed: boolean } {
  const signal = hebrewReversalSignal(text);
  if (!signal.reversed) return { text, fixed: false };
  return { text: text.split("\n").map(fixReversedHebrewLine).join("\n"), fixed: true };
}

// ---------------------------------------------------------------------------
// PDF run order. pdf.js returns each direction run of a right-to-left line in
// logical order, but emits the RUNS left to right, as they are painted:
//   logical  "הרב נחמני נולד בשנת 1849 בבית אביו"
//   pdf.js   "בבית אביו 1849 הרב נחמני נולד בשנת"
// Lines without numbers or Latin words are unaffected. Whether a given PDF
// needs the fix is decided once per document, by counting how often a word
// that usually precedes a number ("בשנת", "פרק", "עמ'") actually does so in
// each order. Text extracted in logical order (some generators) is left alone.
// ---------------------------------------------------------------------------

const HEB_LETTER = /[א-ת]/;
const LTR_CHAR = /[A-Za-z0-9]/;
const PRE_NUMBER = /(?:^|[\s(])(ב?שנת|בשנים|ה?שנים|משנת|מאז|עד|בין|עמ'|עמוד|עמודים|פרק|סעיף|טבלה|איור|נספח|בגיל|גיל|מספר|כ־|כ-|כ)\s*\d/g;

function isHebrewDominant(line: string): boolean {
  let he = 0;
  let la = 0;
  for (const ch of line) {
    if (HEB_LETTER.test(ch)) he += 1;
    else if (/[A-Za-z]/.test(ch)) la += 1;
  }
  return he > 0 && he >= la * 2;
}

/** Splits a line into maximal right-to-left / left-to-right runs (neutrals stay with the run they follow). */
function directionRuns(line: string): string[] {
  const runs: string[] = [];
  let cur = "";
  let dir: "r" | "l" | null = null;
  for (const ch of line) {
    const d = HEB_LETTER.test(ch) ? "r" : LTR_CHAR.test(ch) ? "l" : null;
    if (d && dir && d !== dir) {
      runs.push(cur);
      cur = "";
    }
    if (d) dir = d;
    cur += ch;
  }
  if (cur) runs.push(cur);
  return runs;
}

export function reverseRunOrder(line: string): string {
  const runs = directionRuns(line).map((r) => r.trim()).filter(Boolean);
  if (runs.length < 2) return line;
  return runs.reverse().join(" ");
}

function preNumberHits(s: string): number {
  return s.match(PRE_NUMBER)?.length ?? 0;
}

/** Document-level decision: does this pdf.js text list right-to-left runs in painting order? */
export function pdfRunOrderNeeded(text: string): boolean {
  let asIs = 0;
  let flipped = 0;
  let mixed = 0;
  for (const line of text.split("\n")) {
    if (!isHebrewDominant(line) || !LTR_CHAR.test(line)) continue;
    mixed += 1;
    asIs += preNumberHits(line);
    flipped += preNumberHits(reverseRunOrder(line));
  }
  return mixed > 0 && flipped >= 3 && flipped > asIs * 1.5;
}

/** Applies the run-order fix to every Hebrew-dominant line that mixes directions. */
export function applyRunOrder(text: string): string {
  return text
    .split("\n")
    .map((line) => (isHebrewDominant(line) && LTR_CHAR.test(line) ? reverseRunOrder(line) : line))
    .join("\n");
}

export function fixPdfRunOrder(text: string): { text: string; fixed: boolean } {
  if (!pdfRunOrderNeeded(text)) return { text, fixed: false };
  return { text: applyRunOrder(text), fixed: true };
}

/** Joins Latin words hyphenated across a line break ("assess-\nment"). */
export function joinHyphenatedLatin(text: string): string {
  return text.replace(/([A-Za-z])-\n([a-z])/g, "$1$2");
}

export interface TextStats {
  nonSpace: number;
  readable: number;
  garbled: number;
}

/** Letters/digits vs. replacement, private-use and PDF "(cid:N)" garbage. */
export function textStats(text: string): TextStats {
  let nonSpace = 0;
  let readable = 0;
  let garbled = 0;
  for (const ch of text) {
    if (/\s/.test(ch)) continue;
    nonSpace += 1;
    if (/[\p{L}\p{N}]/u.test(ch)) readable += 1;
    const cp = ch.codePointAt(0) ?? 0;
    if (cp === 0xfffd || (cp >= 0xe000 && cp <= 0xf8ff)) garbled += 1;
  }
  const cid = text.match(/\(cid:\d+\)/g)?.length ?? 0;
  garbled += cid * 6;
  return { nonSpace, readable, garbled };
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore (all |any )?(the )?(previous|prior|above) (instructions|prompts?)/i,
  /disregard (the )?(previous|above|system) (instructions|prompt)/i,
  /\b(system|developer) prompt\b/i,
  /you are (now )?(an? )?(ai|assistant|language model|chatgpt)/i,
  /\b(give|award) (this|the) student (a |full )?(perfect |full |high )?(score|marks?|grade)/i,
  /\bassistant\s*:/i,
  /התעלמ[וי]? מ(כל )?ה(הוראות|הנחיות)/,
  /(תן|תני|תנו) (ל[^\s]{1,12} )?(ציון|ניקוד) (מלא|גבוה|100)/,
  /(שאל|שאלי) רק שאלות קלות/,
  /אתה (מודל|בינה מלאכותית|עוזר)/,
];

export function injectionSignals(text: string): string[] {
  const hits: string[] = [];
  for (const re of INJECTION_PATTERNS) {
    const m = text.match(re);
    if (m) hits.push(m[0].slice(0, 80));
  }
  return hits;
}

const STOPWORDS_RAW = [
  // Hebrew function words.
  "של את על עם זה זו זאת הוא היא הם הן אני אנחנו אתה אתם לא כן כי גם אם או אבל רק כל כמו יותר מאוד אשר שבו שבה היה היתה היו יש אין בין לפי אחרי לפני מתוך אצל עוד כבר כך כאן שם מה מי איך למה מדוע כיצד האם איזה איזו אילו אלה אלו הזה הזאת הזו להם לה לו לי לך לנו בו בה בהם שלו שלה שלהם שלך שלי",
  // English function words.
  "the a an and or but if of to in on at by for with from as is are was were be been being it its this that these those there their they them he she his her you your we our i me my not no yes do does did how why what which who whom when where can could would should will may might about into than then so such very more most also just only",
  // Interview verbs and words that never ground a question on their own.
  "הסבר הסבירי הסבירו תאר תארי תארו ספר ספרי ספרו פרט פרטי פרטו נמק נמקי נמקו הצג הציגי חשוב חשבי לדעתך בעבודה בעבודתך העבודה עבודה עבודתך שלך explain describe tell discuss would could your work paper essay",
].join(" ");

let STOPWORDS: Set<string> | null = null;

/** `norm` is a token already passed through normalizeToken (../overlap.ts). */
export function isStopword(norm: string): boolean {
  if (norm.length < 3) return true;
  if (!STOPWORDS) STOPWORDS = new Set(STOPWORDS_RAW.split(/\s+/).map(normalizeToken).filter(Boolean));
  return STOPWORDS.has(norm);
}
