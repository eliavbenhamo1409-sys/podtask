/**
 * The PDF path end to end on a real file: a Hebrew PDF printed by Chrome from
 * the synthetic book (tests/grounding/fixtures/synthetic-book.pdf, 18 pages),
 * read with unpdf (pdf.js), the library the edge function uses. pdf.js emits
 * the runs of a right-to-left line in painting order ("…1 פרק" for "פרק 1"),
 * which the document map detects and repairs; without that, headings and
 * facts with numbers were missed (21/26 facts before the fix).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { extractText, getDocumentProxy } from "unpdf";
import { buildDocumentMap, bodySections } from "../../supabase/functions/_shared/grounding/document-map.ts";
import { indexDocument, locateQuote } from "../../supabase/functions/_shared/grounding/locate.ts";
import { CHAPTERS } from "./fixtures/synthetic-book.ts";

test("a Hebrew PDF is extracted per page, repaired and mapped with every fact locatable", async () => {
  const bytes = new Uint8Array(readFileSync(new URL("./fixtures/synthetic-book.pdf", import.meta.url)));
  const pdf = await getDocumentProxy(bytes);
  const { totalPages, text } = await extractText(pdf, { mergePages: false });
  assert.equal(totalPages, 18);
  const map = buildDocumentMap({ pages: text.map((t: string, i: number) => ({ page: i + 1, text: t })), source: "pdf_text" });
  assert.equal(map.quality.status, "good");
  assert.ok(map.quality.issues.includes("pdf_run_order_fixed"));
  assert.deepEqual(
    bodySections(map).map((s) => s.title.split(":")[0].replace(/\s+$/, "").replace(" :", "")),
    ["מבוא", "פרק 1", "פרק 2", "פרק 3", "פרק 4", "פרק 5", "פרק 6", "סיכום"],
  );
  const index = indexDocument(map);
  const missed = CHAPTERS.flatMap((c) => c.facts).filter((f) => !locateQuote(index, f).found);
  assert.deepEqual(missed, []);
  const last = locateQuote(index, CHAPTERS[6].facts[0]);
  assert.ok((last.page ?? 0) >= 14, `page ${last.page}`);
});
