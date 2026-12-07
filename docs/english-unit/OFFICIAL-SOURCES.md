# English Unit: official sources

| | |
| --- | --- |
| Status | Verified. Every entry was opened and checked against the file itself on 2026-12-07. |
| Registry in code | `supabase/functions/_shared/english-unit/sources.ts` (`OFFICIAL_SOURCES`, `getSource`, `isRuleSource`) |
| Rule source | S1 only: Table of Specifications, Rubrics and Guidelines, Winter - Summer 2027, "Updated: 15-09-2026" |
| Open items | S9 (the COBE FAQ) cannot be retrieved. The date of S7 is not printed in the file. None of them affects a score. |

The English Unit prepares students for the Israeli computerized oral Bagrut
in English (COBE). Every exam fact and every scoring rule in the product
points at one of the documents below by id and page. This file says what
each document is, how far it may be trusted, what it is used for and what it
must not be used for.

Related: `SOURCE-TRACEABILITY.md` maps each rule to its page, its code and
its test. `COBE-SPECIFICATION.md` describes the exam. `RUBRICS-B1-B2.md` and
`SCORING-RULES.md` describe the rubrics and the arithmetic.

## 1. Standing: how far a document may be trusted

Each source has a `standing`. Only an `authoritative` source may be cited for
a rule that changes a score; `isRuleSource(id)` enforces this in code and a
test checks that every deduction cites such a source.

| Standing | Meaning | May it decide a score? |
| --- | --- | --- |
| `authoritative` | The current rule source. | Yes |
| `official` | An official document that supports or illustrates the rules without overriding the authoritative one. | No. It may confirm a rule or add a practical detail. |
| `guidance` | Official teaching guidance. | No. It informs feedback and teaching only. |
| `superseded` | An older official edition, kept for history. | No. Its numbers are wrong today. |
| `inaccessible` | Named by an official document but not retrievable. | No. Nothing depends on it. |

## 2. The register

Publisher of all of them: Israel Ministry of Education, Pedagogical
Secretariat, English Language Education. All were read on 2026-12-07.

| Id | Document | Standing | Edition | Document date | Pages |
| --- | --- | --- | --- | --- | --- |
| S1 | Table of Specifications, Rubrics and Guidelines for 4 and 5 Point Computerized Oral Bagrut Exam (COBE), Winter - Summer 2027 | authoritative | Winter - Summer 2027 (school year 5787) | 2026-09-15 (printed on p.1) | 11 |
| S2 | Four Points Bagrut Handbook | official | February 2025 | 2025-02 (cover and p.2) | 23 |
| S3 | Five Points Bagrut Handbook | official | February 2025 | 2025-02 (cover and p.2) | 23 |
| S4 | COBE Simulation, Winter 2026: questions and answer key | official | Winter 2026 | 2025-11-16 (file metadata) | 15 |
| S5 | Coping with COBE | guidance | 2024 | 2024 (printed on p.1) | 11 |
| S6 | The Computerized Oral Bagrut Exam (COBE) - 2021: guidelines | superseded | 2021 | 2020-10 (file metadata) | 18 |
| S7 | COBE 2023-24: Extended Guidelines, Tips, Resources | official | 2023-24 | 2023-11-01 (registry; not printed in the file) | 10 |
| S8 | COBE matconet grade calculator (spreadsheet) | official | linked from S7 | none | not paged |
| S9 | COBE frequently asked questions (Google Doc linked from S7) | inaccessible | unknown | none | unknown |

URLs:

- S1: https://meyda.education.gov.il/files/Pop/0files/english/Chativa-Elyona/COBE20232024TableofSpecsANDRubrics.pdf
- S2: https://meyda.education.gov.il/files/pop/0files/english/Chativa-Elyona/Bagrut/updates/4pointsbooklet2025.pdf
- S3: https://meyda.education.gov.il/files/pop/0files/english/Chativa-Elyona/Bagrut/updates/5pointsbooklet2025.pdf
- S4: https://meyda.education.gov.il/files/Pop/0files/english/Chativa-Elyona/COBESim26.pdf
- S5: https://meyda.education.gov.il/files/Pop/0files/english/Chativa-Elyona/CopingwithCOBE.pdf
- S6: https://meyda.education.gov.il/files/Pop/0files/english/Chativa-Elyona/Bagrut/Teachers-Resource-Materials/Guidelines-Computerized-Oral-Bagrut.pdf
- S7: https://meyda.education.gov.il/files/Pop/0files/english/Chativa-Elyona/COBE202324ExtendedGuidelinesTipsResources.pdf
- S8: https://docs.google.com/spreadsheets/d/1kOGYWEAdftYzY24iZEG89MrwXlr4yXFQBv0bY1HXbZU/edit?usp=sharing
- S9: https://docs.google.com/document/d/1_3-Ln41702KqF54o2PsOpW0UpfRh49rh/edit?usp=sharing

Page numbers in this folder are PDF pages, counted from 1. They are not the
numbers printed on the pages (S1 prints none; S6 prints its own).

## 3. Source by source

### S1: Table of Specifications, Rubrics and Guidelines, Winter - Summer 2027

The only rule source.

What is on each page:

| Page | Content |
| --- | --- |
| 1 | Title, "Updated: 15-09-2026 for C.O.B.E. Winter - Summer 2027", contents |
| 2 | Exam dates, simulations |
| 3 | General guidelines: the three parts and their points, two questions per set, the 20-second rule, the Part C eligibility rule, two files per question, 30 minutes, extra time, compensation strategies |
| 4 | Table of Specifications, Part A |
| 5 | Table of Specifications, Part B |
| 6 | Table of Specifications, Part C |
| 7 | Rubric, four points (016486) |
| 8 | Rubric, five points (016586) |
| 9 | Deductions: Part B length table, questions answered, zero conditions, reading from notes, Part C eligibility |
| 10 | Multiple files: at most two, two carry no deduction |
| 11 | Deleting an answer deletes all of its files |

Used for: the exam structure, both rubrics (weights, bands, descriptors),
every deduction, every zero condition, the eligibility rule, the file limit.

Not used for: question content. The lists of possible topics and themes
(p.4 to p.6) are context for the question bank; no official question is
copied from anywhere.

Things to know about the file:

- The file name still says 2023-2024. The document itself is the 2027
  edition. The PDF title is "COBE 2026-2027_Table of Specs AND Rubrics".
- The registry records a server Last-Modified of 2026-10-21 and that the
  content equals the live Google Doc `1RICceSmaoLK0B54apAgZhyIAzzHjMgY2`. A
  text export of that Google Doc saved the same day opens with the same
  title and update line.
- The rubric pages point to "General Guidelines and Recommendations, page 1"
  for the compensation strategies. In the PDF that list is on p.3.
- The official wording of the rubric cells is not reproduced in this
  product. See `RUBRICS-B1-B2.md`.

### S2 and S3: the Four Points and Five Points Bagrut Handbooks

Used for:

- The level each exam certifies: B1, Independent User I, for four points
  (S2 p.2); B2, Independent User II, for five points (S3 p.2).
- The exam codes: 016486 (S2 p.4) and 016586 (S3 p.4).
- The place of the COBE in the Bagrut: 20% of the final grade, made of 70%
  exam and 30% annual grade (S2 p.4, S3 p.4).
- The rule that the project must be completed before the oral exam
  (S2 p.5 and p.13, S3 p.5 and p.14).
- A short restatement of the Table of Specifications (S2 p.15 to p.19),
  consistent with S1.

Not used for: any scoring rule. The handbooks print no bands and no
deductions. Their page footers carry older dates than the cover ("December
2024" in S2, "December 2020" in S3), so a detail found only there is checked
against S1 before it is relied on.

### S4: COBE Simulation, Winter 2026

Used for:

- The examiner's spoken protocol (p.2 and p.3): answer each set in no more
  than one or two recordings, relate to all the questions of the set, no
  notes, a changed answer is recorded again from the beginning, 30 minutes,
  a practice question before the exam starts.
- The shape of real question sets for all three parts (p.4 onward).
- The length of official clip segments, about three minutes (for example
  "watch 07:19 - 10:20" on p.4).

Not used for: rules, and not as question content. Its questions and answer
keys are read for form and style only and are not copied into the question
bank.

### S5: Coping with COBE

A teachers' presentation. Used for the emphasis of feedback and teaching:
most of the score is for content (p.5); students do not have to sound like
native speakers but have to be clearly understood, and compensation
strategies are part of the skill (p.7); advanced vocabulary and advanced
structures are not required, correct basic ones are (p.8, p.9).

Not used for: any score. It is consistent with the product's rule that an
accent is never penalised as such, but that rule does not rest on it.

### S6: the 2021 guidelines (superseded)

Kept for history. It is still the document that names "Hearing for the First
Time" as an example clip (p.7), and the only one that says "in-between
grades can be given" (p.9).

Not used for: any rule. See section 5.

### S7: Extended Guidelines, Tips, Resources (2023-24)

Linked from S1 (p.1 and p.3). Used for how each part is taken:

- Part A: both sets are heard, one topic is chosen, all its questions are
  answered in one continuous recording (p.1).
- Part C: the two sets are recorded separately, after viewing the clip and
  the prompts "as many times as they like, time permitting" (p.2). Level-one
  answers are expected to run about one minute (p.3). The second set may ask
  for prediction, opinion, personal reaction or inference (p.3).
- Answers under 20 seconds receive 0 for all criteria (p.6), as in S1.
- A student may be silent while recording to think and then continue (p.6).
- The pointer to the grade calculator (p.1, p.5).

Not used for: anything S1 states differently (S1 wins), and not as question
content. Its sample questions are not copied.

### S8: the matconet grade calculator

A Google Sheet with three tabs: "Intro", "4 POINTS", "5 POINTS". Read from an
export saved on 2026-12-07. It establishes the arithmetic:

- Each of the four responses (Part A, Part B, Part C level 1, Part C level 2)
  is the weighted sum of four criterion grades, each "out of 100". Weights in
  the sheet: 0.6 / 0.1 / 0.2 / 0.1 for four points, 0.5 / 0.15 / 0.2 / 0.15
  for five points.
- The final grade is the sum of the four responses divided by four.
- No cell rounds. The example rows give 88.375 (four points) and 87.6875
  (five points). The engine reproduces both exactly: `SCORING-EXAMPLES.md`,
  K1 and K2.

Not used for: deductions. The sheet has none; they come from S1 p.9.

### S9: the COBE FAQ

Linked from S7 p.1. On 2026-12-07 the link returned Google Drive's "file was
deleted" page (HTTP 410). Nothing in the product depends on it. If it comes
back, it is read as `official` at most and checked against S1.

## 4. Why S1 is the rule source

- It is the current edition for the exam the students will sit: Winter and
  Summer 2027, updated 15-09-2026.
- It is the document that states the rules: the Table of Specifications, both
  rubrics and the deduction table are in it, and the other documents refer
  to it for them.
- Where S7, S2, S3 or S4 repeat a rule, they agree with it. Where the 2021
  guidelines differ, S1 is the later statement.

## 5. Why the 2021 guidelines must not be used for rules

S6 is easy to find and looks complete, but four things in it are no longer
true. The registry keeps them in `SUPERSEDED_2021_DIFFERENCES`
(`rubric-registry.ts`) so that nobody "corrects" the product back to numbers
found in the old PDF.

| Topic | 2021 guidelines (S6) | Today (S1) |
| --- | --- | --- |
| Bands | 100-76, 75-51, 50-26, 25-0 (S6 p.8) | 100-76, 75-55, 54-26, 25-0 (S1 p.7, p.8) |
| Part B length table | 0:50-1:00 5%, 0:40-0:49 10%, 0:16-0:39 20%, below 0:15 100% (S6 p.9) | 0:40-0:59 20%, 0:20-0:39 50%, below 0:20 100% (S1 p.9) |
| Number of recorded files per answer | 3-5 files 50%, 6-8 files 75%, more than 8 files 100% (S6 p.10) | No deduction exists. The exam software prevents a third file; two files are allowed (S1 p.10) |
| Minimum length in Parts A and C | No minimum time (S6 p.9) | Under 20 seconds scores 0 in any part (S1 p.3) |

The descriptor wording changed between the editions as well. The registry
follows S1.

## 6. Keeping this current

S1 prints its update date on p.1. When it changes:

1. Read the new edition in full and compare every number and every
   descriptor cell.
2. If anything that affects a score changed, add a new rubric version with a
   new id and mark the old one `historical`. A published version is never
   edited (`RUBRICS-B1-B2.md`, section 6).
3. Update `sources.ts` (edition, document date, `readOn`, notes), this file
   and `SOURCE-TRACEABILITY.md`.
4. Re-run the tests and regenerate `SCORING-EXAMPLES.md`.

## 7. Copies and copyright

The documents belong to the State of Israel, Ministry of Education. They are
not stored in this repository and are not shown to students. The product
keeps their numbers, their structure and its own paraphrase of the rubric
descriptors, each with a citation. The verbatim rubric wording has a slot in
the registry (`officialText`) that stays empty until someone entitled to
supply it does.
