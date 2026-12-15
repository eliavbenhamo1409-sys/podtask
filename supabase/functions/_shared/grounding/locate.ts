/**
 * Finding a quoted excerpt in the document (spec §7: "keep exact references
 * to pages, parts and source passages").
 *
 * A quote verifies when at least `minRatio` of its tokens match ONE run in
 * the document, tolerating up to two single-token slips (a dropped,
 * added or changed word), with the shared normaliser of the overlap check
 * (case, niqqud, Hebrew final letters, one leading clitic). A quote the
 * model shortened with an ellipsis ("...") verifies only when every
 * fragment is found, in order, close together. Invented sentences do not
 * verify, and quotes shorter than three tokens never do (too generic to
 * prove anything).
 */
import { tokenize } from "../overlap.ts";
import { isStopword } from "./text.ts";
import { pageAt, sectionAt } from "./document-map.ts";
import type { DocumentMap, Position } from "./types.ts";

export const LOCATE_RULES = {
  minQuoteTokens: 3,
  minRatio: 0.8,
  maxQuoteTokens: 60,
  maxSkips: 2,
  /** Seeds: tokens occurring at most this often in the document. */
  maxSeedOccurrences: 400,
  /** Ellipsis fragments must sit within this many characters of each other. */
  fragmentWindow: 4000,
} as const;

type Tok = ReturnType<typeof tokenize>[number];

export interface DocIndex {
  map: DocumentMap;
  tokens: Tok[];
  positions: Map<string, number[]>;
}

export function indexDocument(map: DocumentMap): DocIndex {
  const tokens = tokenize(map.text);
  const positions = new Map<string, number[]>();
  tokens.forEach((t, i) => {
    const list = positions.get(t.norm);
    if (list) list.push(i);
    else positions.set(t.norm, [i]);
  });
  return { map, tokens, positions };
}

export interface LocateResult {
  found: boolean;
  ratio: number;
  start: number | null;
  end: number | null;
  sectionId: string | null;
  page: number | null;
  position: Position | null;
  via: "run" | "fragments" | "none";
  /** The matching passage in the document's own wording. */
  excerpt: string | null;
}

const NONE: LocateResult = {
  found: false,
  ratio: 0,
  start: null,
  end: null,
  sectionId: null,
  page: null,
  position: null,
  via: "none",
  excerpt: null,
};

interface Run {
  matched: number;
  docFrom: number;
  docTo: number;
}

/** Walk from (qi, di) in direction `dir`, counting matches, allowing up to `skips` slips. */
function extend(q: string[], doc: Tok[], qi: number, di: number, dir: 1 | -1, skips: number): { matched: number; lastDoc: number } {
  let matched = 0;
  let lastDoc = di - dir;
  let left = skips;
  while (qi >= 0 && qi < q.length && di >= 0 && di < doc.length) {
    if (q[qi] === doc[di].norm) {
      matched += 1;
      lastDoc = di;
      qi += dir;
      di += dir;
      continue;
    }
    if (left <= 0) break;
    left -= 1;
    const qn = qi + dir;
    const dn = di + dir;
    if (qn >= 0 && qn < q.length && q[qn] === doc[di].norm) {
      qi = qn; // the quote has an extra word
    } else if (dn >= 0 && dn < doc.length && q[qi] === doc[dn].norm) {
      di = dn; // the quote dropped a word
    } else {
      qi = qn; // a changed word
      di = dn;
    }
  }
  return { matched, lastDoc };
}

function bestRun(index: DocIndex, q: string[]): Run | null {
  const seeds: Array<[number, number[]]> = [];
  q.forEach((tok, i) => {
    const occ = index.positions.get(tok);
    if (occ && occ.length <= LOCATE_RULES.maxSeedOccurrences && !isStopword(tok)) seeds.push([i, occ]);
  });
  if (seeds.length === 0) {
    q.forEach((tok, i) => {
      const occ = index.positions.get(tok);
      if (occ && occ.length <= LOCATE_RULES.maxSeedOccurrences) seeds.push([i, occ]);
    });
  }
  let best: Run | null = null;
  for (const [i, occ] of seeds) {
    for (const p of occ) {
      const right = extend(q, index.tokens, i, p, 1, LOCATE_RULES.maxSkips);
      const leftPart = extend(q, index.tokens, i - 1, p - 1, -1, LOCATE_RULES.maxSkips);
      const matched = right.matched + leftPart.matched;
      if (!best || matched > best.matched) {
        best = {
          matched,
          docFrom: leftPart.matched > 0 ? leftPart.lastDoc : p,
          docTo: right.lastDoc,
        };
      }
      if (best.matched >= q.length) return best;
    }
  }
  return best;
}

function describe(index: DocIndex, startTok: number, endTok: number, ratio: number, via: LocateResult["via"]): LocateResult {
  const start = index.tokens[startTok].start;
  const end = index.tokens[endTok].end;
  const section = sectionAt(index.map, start);
  return {
    found: true,
    ratio: Math.round(ratio * 100) / 100,
    start,
    end,
    sectionId: section?.id ?? null,
    page: pageAt(index.map, start),
    position: section?.position ?? null,
    via,
    excerpt: index.map.text.slice(start, end),
  };
}

function locateSingle(index: DocIndex, quote: string): LocateResult {
  const q = tokenize(quote)
    .map((t) => t.norm)
    .slice(0, LOCATE_RULES.maxQuoteTokens);
  if (q.length < LOCATE_RULES.minQuoteTokens) return NONE;
  const run = bestRun(index, q);
  if (!run) return NONE;
  const ratio = run.matched / q.length;
  if (ratio < LOCATE_RULES.minRatio) return { ...NONE, ratio: Math.round(ratio * 100) / 100 };
  return describe(index, Math.min(run.docFrom, run.docTo), Math.max(run.docFrom, run.docTo), ratio, "run");
}

export function locateQuote(index: DocIndex, quote: string): LocateResult {
  const text = (quote ?? "").replace(/^["'“”״]+|["'“”״]+$/g, "").trim();
  if (!text) return NONE;
  const fragments = text
    .split(/\.{3,}|…/)
    .map((f) => f.trim())
    .filter((f) => tokenize(f).length >= LOCATE_RULES.minQuoteTokens);
  const hadEllipsis = /\.{3,}|…/.test(text);
  if (!hadEllipsis || fragments.length <= 1) {
    if (hadEllipsis && fragments.length === 1) return locateSingle(index, fragments[0]);
    return locateSingle(index, text);
  }
  const located = fragments.map((f) => locateSingle(index, f));
  if (located.some((l) => !l.found)) return { ...NONE, ratio: Math.min(...located.map((l) => l.ratio)) };
  for (let i = 1; i < located.length; i++) {
    const prev = located[i - 1];
    const cur = located[i];
    if ((cur.start as number) < (prev.start as number) || (cur.start as number) - (prev.end as number) > LOCATE_RULES.fragmentWindow) {
      return { ...NONE, ratio: 0 };
    }
  }
  const first = located[0];
  const last = located[located.length - 1];
  const section = sectionAt(index.map, first.start as number);
  return {
    found: true,
    ratio: Math.min(...located.map((l) => l.ratio)),
    start: first.start,
    end: last.end,
    sectionId: section?.id ?? null,
    page: first.page,
    position: section?.position ?? null,
    via: "fragments",
    excerpt: index.map.text.slice(first.start as number, last.end as number),
  };
}

/** Content tokens (normalised, no stopwords) of a string. */
export function contentTokens(s: string): Set<string> {
  const out = new Set<string>();
  for (const t of tokenize(s ?? "")) if (!isStopword(t.norm)) out.add(t.norm);
  return out;
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  return inter / (a.size + b.size - inter);
}
