/**
 * The official documents the English Unit is built on. Every scoring rule
 * and every exam fact in this folder cites one of these by id and page.
 *
 * `standing` says how far a document may be trusted for scoring:
 *   authoritative  the current rule source
 *   official       an official document that supports or illustrates the
 *                  rules without overriding the authoritative one
 *   guidance       official teaching guidance, never a rule source
 *   superseded     an older official edition; kept for history only
 *   inaccessible   named by an official document but not retrievable
 *
 * Reading dates are when the file was opened for this registry.
 */

export type SourceStanding = "authoritative" | "official" | "guidance" | "superseded" | "inaccessible";

export interface OfficialSource {
  id: string;
  title: string;
  publisher: string;
  url: string;
  /** Edition or version as printed in the document. */
  edition: string;
  /** Date printed in or attached to the document (ISO, as precise as known). */
  documentDate: string | null;
  pages: number | null;
  standing: SourceStanding;
  readOn: string;
  notes: string;
}

const MOE = "Israel Ministry of Education, Pedagogical Secretariat, English Language Education";

export const OFFICIAL_SOURCES: readonly OfficialSource[] = [
  {
    id: "S1",
    title:
      "Table of Specifications, Rubrics and Guidelines for 4 and 5 Point Computerized Oral Bagrut Exam (COBE), Winter - Summer 2027",
    publisher: MOE,
    url: "https://meyda.education.gov.il/files/Pop/0files/english/Chativa-Elyona/COBE20232024TableofSpecsANDRubrics.pdf",
    edition: "Winter - Summer 2027 (school year 5787)",
    documentDate: "2026-09-15",
    pages: 11,
    standing: "authoritative",
    readOn: "2026-12-07",
    notes:
      "The file name still says 2023-2024, the document itself is the 2027 edition (\"Updated: 15-09-2026\"; server Last-Modified 2026-10-21). " +
      "Same content as the live Google Doc 1RICceSmaoLK0B54apAgZhyIAzzHjMgY2. Source of the exam structure, both rubrics, the bands and every deduction.",
  },
  {
    id: "S2",
    title: "Four Points Bagrut Handbook",
    publisher: MOE,
    url: "https://meyda.education.gov.il/files/pop/0files/english/Chativa-Elyona/Bagrut/updates/4pointsbooklet2025.pdf",
    edition: "February 2025",
    documentDate: "2025-02",
    pages: 23,
    standing: "official",
    readOn: "2026-12-07",
    notes: "Level definition (B1, Independent User I), COBE code 016486, COBE share of the final grade, project requirement.",
  },
  {
    id: "S3",
    title: "Five Points Bagrut Handbook",
    publisher: MOE,
    url: "https://meyda.education.gov.il/files/pop/0files/english/Chativa-Elyona/Bagrut/updates/5pointsbooklet2025.pdf",
    edition: "February 2025",
    documentDate: "2025-02",
    pages: 23,
    standing: "official",
    readOn: "2026-12-07",
    notes: "Level definition (B2, Independent User II), COBE code 016586.",
  },
  {
    id: "S4",
    title: "COBE Simulation, Winter 2026: questions and answer key",
    publisher: MOE,
    url: "https://meyda.education.gov.il/files/Pop/0files/english/Chativa-Elyona/COBESim26.pdf",
    edition: "Winter 2026",
    documentDate: "2025-11-16",
    pages: 15,
    standing: "official",
    readOn: "2026-12-07",
    notes:
      "The examiner's spoken protocol, the shape of real question sets for all three parts and the length of official clip segments. " +
      "Used for form and style only; its questions are not copied into the question bank.",
  },
  {
    id: "S5",
    title: "Coping with COBE",
    publisher: MOE,
    url: "https://meyda.education.gov.il/files/Pop/0files/english/Chativa-Elyona/CopingwithCOBE.pdf",
    edition: "2024",
    documentDate: "2024",
    pages: 11,
    standing: "guidance",
    readOn: "2026-12-07",
    notes: "Teaching guidance on what raters value. Informs feedback and teaching, never a score.",
  },
  {
    id: "S6",
    title: "The Computerized Oral Bagrut Exam (COBE) - 2021: guidelines",
    publisher: MOE,
    url: "https://meyda.education.gov.il/files/Pop/0files/english/Chativa-Elyona/Bagrut/Teachers-Resource-Materials/Guidelines-Computerized-Oral-Bagrut.pdf",
    edition: "2021",
    documentDate: "2020-10",
    pages: 18,
    standing: "superseded",
    readOn: "2026-12-07",
    notes:
      "Superseded by S1 for the bands (the second band was 75-51, the third 50-26), for the Part B length table and for the multiple-files deductions. " +
      "Still the document that names \"Hearing for the First Time\" as an example clip and that says in-between grades can be given.",
  },
  {
    id: "S7",
    title: "COBE 2023-24: Extended Guidelines, Tips, Resources",
    publisher: MOE,
    url: "https://meyda.education.gov.il/files/Pop/0files/english/Chativa-Elyona/COBE202324ExtendedGuidelinesTipsResources.pdf",
    edition: "2023-24",
    documentDate: "2023-11-01",
    pages: 10,
    standing: "official",
    readOn: "2026-12-07",
    notes: "Linked from S1. How each part is taken: one continuous recording per set, re-viewing the clip time permitting, expected answer length in Part C.",
  },
  {
    id: "S8",
    title: "COBE matconet grade calculator (spreadsheet)",
    publisher: MOE,
    url: "https://docs.google.com/spreadsheets/d/1kOGYWEAdftYzY24iZEG89MrwXlr4yXFQBv0bY1HXbZU/edit?usp=sharing",
    edition: "linked from S7",
    documentDate: null,
    pages: null,
    standing: "official",
    readOn: "2026-12-07",
    notes:
      "The arithmetic: each response is the weighted sum of four criterion grades out of 100; the exam grade is the mean of the four responses. No rounding anywhere.",
  },
  {
    id: "S9",
    title: "COBE frequently asked questions (Google Doc linked from S7)",
    publisher: MOE,
    url: "https://docs.google.com/document/d/1_3-Ln41702KqF54o2PsOpW0UpfRh49rh/edit?usp=sharing",
    edition: "unknown",
    documentDate: null,
    pages: null,
    standing: "inaccessible",
    readOn: "2026-12-07",
    notes: "HTTP 410 on 2026-12-07. Nothing in this product depends on it.",
  },
] as const;

export function getSource(id: string): OfficialSource {
  const found = OFFICIAL_SOURCES.find((s) => s.id === id);
  if (!found) throw new Error(`unknown official source: ${id}`);
  return found;
}

/** Only an authoritative source may be cited for a rule that changes a score. */
export function isRuleSource(id: string): boolean {
  return getSource(id).standing === "authoritative";
}
