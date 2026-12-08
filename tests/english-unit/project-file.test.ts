/**
 * What the project screen checks about a file before an upload starts
 * (lib/english-unit/client/project-file.ts): the type the server will be
 * told, why a file is refused, and the name it is kept under.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { documentName, documentType, fileRefusal, textLang, DOCUMENT_MAX_MB } from "../../lib/english-unit/client/project-file.ts";
import { EU_LIMITS } from "../../supabase/functions/_shared/english-unit/services.ts";

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

test("a file's type is the browser's when it is one of ours, else its extension's", () => {
  assert.equal(documentType({ name: "project.pdf", type: "application/pdf" }), "application/pdf");
  assert.equal(documentType({ name: "notes.txt", type: "text/plain" }), "text/plain");
  // Browsers often give no type for a .docx.
  assert.equal(documentType({ name: "My Project.DOCX", type: "" }), DOCX);
  assert.equal(documentType({ name: "project.pdf", type: "application/x-pdf" }), "application/pdf");
  // The declared type wins over a misleading name.
  assert.equal(documentType({ name: "project.txt", type: "application/pdf" }), "application/pdf");
});

test("anything else is refused before the server is asked", () => {
  assert.equal(documentType({ name: "project.doc", type: "application/msword" }), null);
  assert.equal(documentType({ name: "photo.png", type: "image/png" }), null);
  assert.equal(documentType({ name: "no-extension", type: "" }), null);
  assert.equal(fileRefusal({ name: "slides.pptx", type: "", size: 10 }), "type");
  assert.equal(fileRefusal({ name: "empty.txt", type: "text/plain", size: 0 }), "empty");
  assert.equal(fileRefusal({ name: "big.pdf", type: "application/pdf", size: EU_LIMITS.projectDocumentMaxBytes + 1 }), "too_large");
  assert.equal(fileRefusal({ name: "fits.pdf", type: "application/pdf", size: EU_LIMITS.projectDocumentMaxBytes }), null);
  assert.equal(DOCUMENT_MAX_MB, 12);
});

test("the name is kept as the server takes it", () => {
  assert.equal(documentName({ name: "  project.pdf " }, "application/pdf"), "project.pdf");
  assert.equal(documentName({ name: `${"a".repeat(250)}.pdf` }, "application/pdf").length, 200);
  assert.equal(documentName({ name: "   " }, DOCX), "project.docx");
});

test("a short text's language is named only when it is plain", () => {
  assert.equal(textLang("Recycling at our school"), "en");
  assert.equal(textLang("מחזור בבית הספר"), "he");
  assert.equal(textLang("הפרויקט על recycling"), undefined);
  assert.equal(textLang("2024"), undefined);
});
