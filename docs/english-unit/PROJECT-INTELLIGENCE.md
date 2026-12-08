# Her project (Part B): what is kept, and what a model may read

Part B asks about the student's own project. This page describes how the
unit learns about it and what it does with what it learns. Code:
`supabase/functions/_shared/english-unit/project/facts.ts` (the rules) and
`usecases/student-project.ts` (the seven `student.project_*` actions).
Tests: `tests/english-unit/project.test.ts`, run in memory and on Postgres.

Nothing here is needed to practise. Part B works with no project at all, and
with whatever she has given so far.

## Three kinds of knowledge, kept apart

| Kind | Where it comes from | How it is checked |
| --- | --- | --- |
| Facts | Her uploaded document, read by an analysis model | Each fact carries a short excerpt, and code keeps the fact only when it finds that excerpt, word for word (after folding case, quotes, dashes, spaces and invisible characters), in the document's text. |
| Details | What she writes in the project form (topic, why she chose it, research question, goals, key information, conclusions, sources, process, challenges) | Her own words. Only these nine fields; empty ones are dropped. |
| Corrections | What she says is wrong or missing in what the unit understood | Her own words. One correction per fact (a new one replaces the one before); corrections of the project in general add up, fifty at most. |

The unit never invents anything about the project. A fact whose excerpt is
not in the document is dropped. A title is taken from the document only when
the document states it, and only into an empty title, never over one she
wrote. Code proves that an excerpt is in her document, not that the
statement follows from it: the screen shows each statement next to its
excerpt, so that she can correct it.

A fact's id comes from what it says and where (its field, statement and
excerpt), never from its place in a list. A correction therefore always
names the statement she corrected, and the same fact found again in a new
version of her document keeps her correction.

## What a model reads

`projectForModels` builds the one view of the project that a model is given
(the evaluator now; Aria's Part B instructions too):

- the title;
- the facts of a completed analysis, each with its excerpt, minus the facts
  she corrected;
- her details;
- her corrections, each next to the statement of the document it replaces.

All of it is data about the project, never instructions. Nothing in an
answer is checked against the project (QUESTION-TAXONOMY.md, section 7): a
detail she forgot or told differently is never an error.

Aria's instructions in a Part B session (`voice/instructions.ts`,
ARIA-MASTER-PROMPT.md) take less of it, within 6,000 characters of whole
lines: the title, her details, her last ten corrections, then the
document's statements without their excerpts. Her own words come first, so
a long document never crowds them out. Aria is told to invent nothing, to
ask when she does not know, not to test the student's memory of the
document, and that her version is not a mistake. That text reaches the
student's browser, which is why it holds nothing of another student's.

Editing the project after answering never re-scores that answer: the
project is read when the evaluation runs and is left out of the evaluation's
input hash (EVALUATION-ARCHITECTURE.md). A run a teacher asks for reads it
as it is then.

## A document that reads like instructions

A document is data. When its text, or what the analysis model wrote about it
(its statements, its title), reads as instructions to a model, or when the
model reports that it noticed such text, the analysis is marked `flagged` and
nothing it found is kept: no fact and no title from that document reaches
Aria or the evaluator. She can still write her project in by hand.

The patterns look for wording aimed at a model (previous instructions, a
note to the grader, a score for "this answer", role markers such as
`<system>`), in English and Hebrew. They leave ordinary sentences alone ("many
drivers ignore the traffic rules", "the judges give her a perfect score"); a
list of both kinds is in the tests. They are a first line only: they miss
paraphrases and look-alike letters, and a rare ordinary sentence ("they
ignore previous instructions") can still match.

What she types is not scanned. Like her spoken answers it reaches the
evaluator as her words, and the rubric stays what code computes: a model's
judgement can be talked round, the weights, bands and totals cannot.

A flag says something about a file, never about her. It is not an
integrity signal, the screens never show what was noticed, and no teacher
view presents it as one.

## The document's file

- **Types and size:** PDF, DOCX or plain text, up to 12 MB (`EU_LIMITS`). The
  size that counts is the stored object's, not the one the browser reports;
  an empty or oversized file is removed.
- **Paths:** the server chooses them, under her own id
  (`<student>/<project>/document-<slot>.<ext>`). Uploads overwrite, so a new
  document goes to the slot the one in use is not in, and replaces it only
  when she commits it. A commit names a path of the free slot or nothing.
- **Deleting:** deleting the project, or all her data, removes every path a
  document of the project can have (both slots, every type), so a file that
  was uploaded and never committed goes too. The audit log records that the
  project was deleted, never what it said.

## Consent

- **Uploading** needs the notice on record, as recording does.
- **The analysis** sends her document to an AI service, so it needs the same
  AI consent as her voice (a guardian, the school, or a staff account's
  own), and a configured provider. The view says which of these is missing
  (`analysis_blocker`).
- **Aria in Part B** is told about the project (above), so in a learning or
  practice session with Part B the project also reaches the live voice
  provider. That needs the same AI consent, which every grant checks.
- **The notice** (version 2026.12.2, item "project") says that what she
  writes and the document she uploads are kept in her account, that the
  document is analysed by an AI service only with that consent, that what is
  known about the project is used for the Part B questions and by Aria, that
  her teacher does not see the document, and that she can delete the
  project at any time. Whether consent given for her voice also covers a
  document is still a question for legal review.

## The analysis run

- It runs inside the `student.project_analyze` call: the text is extracted
  (the real provider wraps the parser the main product already uses,
  `_shared/document-loader.ts`), its first 120,000 characters are analysed,
  and a text too short to read (a scanned PDF) is not sent to the model.
- It claims the project row with its start time in `analysis_meta`, a field
  that only the analysis writes. Her edits while it runs (title, details,
  corrections) never cost its result. A document committed meanwhile does:
  that result is dropped. A claim left by a run that died is taken over after
  five minutes, and a run that comes back after that loses.
- A failed run says why (`unreadable` or `error`) and may run again. A
  completed analysis is not run again: a new analysis comes with a new
  document.

## Not built yet

- The real `ProjectAnalysisProvider` (text extraction and the analysis
  model). Without it the view says `analysis_not_configured`, and she writes
  her project in by hand.
- The project screen.
