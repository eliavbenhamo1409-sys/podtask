# English Unit: the COBE as the official documents describe it

| | |
| --- | --- |
| Status | Every statement in sections 1 to 9 was checked against the page it cites on 2026-12-07. The description is complete only as far as the documents go: section 11 lists what they do not establish. |
| Verified against | S1, Table of Specifications, Rubrics and Guidelines, Winter - Summer 2027 edition, updated 2026-09-15 (11 pages). Details S1 does not print come from S4 (Simulation, Winter 2026), S7 (Extended Guidelines, 2023-24), S2 and S3 (assessment handbooks) and are marked as such. |
| Code described | `supabase/functions/_shared/english-unit/cobe-structure.ts` as it stood on 2026-12-07 |
| Open items | The four questions of `COBE_OPEN_QUESTIONS` and five further ones (section 11). Deleting an answer, which had a contract and no handler on 2026-12-07, is built and tested since (section 10). |

Source ids are explained in `OFFICIAL-SOURCES.md`. Page numbers are PDF
pages. Only S1 is a rule source. Where a row cites S4 or S7 alone, the fact
is official but is not stated in the current rule document, and nothing that
changes a score depends on it.

This file describes the exam. It does not describe the product, except in
section 10. The official text is paraphrased throughout.

## 1. What the exam is

| Fact | Value | Source |
| --- | --- | --- |
| Name | Computerized Oral Bagrut Exam (COBE). All four-point and five-point students who take the oral Bagrut take it in this form. | S1 p.3 |
| Who asks the questions | An on-screen avatar that explains each step and asks the questions. | S1 p.3; script in S4 p.2-3 |
| Four points | Questionnaire 016486, level B1 (Independent User I) | S1 p.3, p.4; S2 p.2, p.4 |
| Five points | Questionnaire 016586, level B2 (Independent User II) | S1 p.3, p.4; S3 p.2, p.4 |
| Three points | A different exam (BOOST, 016387). Not described here and not offered by the product. | S1 p.2, p.3 |
| Points | 100: Part A 25, Part B 25, Part C 50 | S1 p.3 |
| Time | 30 minutes to complete and submit the whole exam | S1 p.3 |
| Place in the Bagrut | The COBE is 20% of the final English grade at both levels. Within it the exam counts 70% and the school's annual grade 30%. | S2 p.4; S3 p.4 |
| Dates and official simulations | S1 p.2 lists the exam dates of the edition and the rules of the Ministry's own simulations (one simulation per student, none on exam days). The product stores neither. | S1 p.2 |

## 2. The three parts at a glance

| Part | Official name | Points | What the student does | Time frame | Graded responses | Source |
| --- | --- | --- | --- | --- | --- | --- |
| A | Personal Response to a Prompt | 25 | Hears two sets of questions on two different topics, chooses one, answers all of its questions in one recording | 2-3 minutes, covering listening, viewing the questions and answering | 1 (A) | S1 p.3, p.4 |
| B | Project / Bridging Project Presentation - Responding to a Prompt | 25 | Answers one set of questions about the student's own project, in depth, in one recording | 1-2 minutes of speaking; at least one minute is required | 1 (B) | S1 p.3, p.5 |
| C | Response to an Audio-Visual Prompt | 50 | Watches one clip, then answers two sets of questions about it, each set in its own recording | 4-5 minutes, covering listening to the questions, viewing the clip and answering | 2 (C1, C2), 25 points each | S1 p.3, p.6 |

In every part a set holds two questions (S1 p.3). The exam therefore
produces four recorded responses, and each is graded on the rubric on its
own (the official calculator, S8, has one row of four criterion grades per
response).

## 3. Part A: personal response

| Fact | Source |
| --- | --- |
| The student is offered two topics and chooses one. | S1 p.4 |
| The two sets are both heard before choosing; only the chosen set is answered. | S7 p.1; S4 p.2 |
| The questions of a set are related to one theme and are answered in detail, in one recording of one or two audio files. | S1 p.4 |
| The answer is expected to be one continuous response to all the questions of the set, not a short answer per question, and never a bare yes or no. | S7 p.1 |
| Time frame: 2-3 minutes for listening, viewing the questions and answering. | S1 p.4 |
| No minimum speaking time is stated for Part A beyond the 20-second rule that applies to every part. | S1 p.3, p.4 |

Topics S1 p.4 lists as possible: advertising, animals, education, fame and
celebrities, favourite books and movies, food, free-time activities,
friendship, future plans, games, health, hobbies, habits and routines,
holidays and customs, hometown, languages, music, personal belongings,
personal strengths and weaknesses, professional ambitions, reflection on
personal experiences, respect, role models, school, sports, suggesting
individual or community change, technology, transportation, vacations,
volunteering.

## 4. Part B: the project

| Fact | Source |
| --- | --- |
| One set of questions about the student's own project (or bridging project), answered in depth in one recording of one or two audio files. | S1 p.5 |
| Time frame: one to two minutes of speaking. A minimum of one minute of speaking is required. | S1 p.5; the avatar says the same, S4 p.2, p.3 |
| A shorter answer loses part of its grade by a fixed table. Part B is the only part with such a table. | S1 p.3, p.9; `SCORING-RULES.md` |
| The project has to be completed before the oral exam. | S2 p.5, p.13; S3 p.5, p.14 |

What the questions may be about (S1 p.5): the topic and why it was chosen,
what the student wanted to learn and did learn, skills that improved,
interesting or surprising information, how the information will be used,
whether the student would do it again, the link to a literary piece, how the
project influenced the student; and reflection on the challenges, on team
work against individual work, on finding information, on writing the project
up, on learning and language skills, and on personal achievement.

## 5. Part C: the clip

| Fact | Source |
| --- | --- |
| One audio-visual prompt: a conversation, an interview, a talk or a presentation. | S1 p.6 |
| Two sets of questions about what is seen and heard in that one clip. | S1 p.6 |
| First set ("level one"): basic understanding of the events and content. 25 points. | S1 p.6 |
| Second set ("level two"): understanding and interpretation of the content. 25 points. | S1 p.6 |
| The two sets are recorded separately, and both are to be answered. | S7 p.2; S4 p.2, p.3 |
| Time frame: 4-5 minutes for viewing and answering all questions; it includes listening to the questions, viewing the clip and answering. | S1 p.6 |
| The first set asks the student to explain or describe what was presented, with examples, in about one minute. | S7 p.3 |
| The second set may ask for higher-order thinking: a prediction, an opinion, a personal reaction, an inference about what a character does or feels. | S7 p.3 |
| Answers have to be based on what is said in the clip. Topic Development may be reduced for an answer that is inaccurate or not based on it. No amount is given. | S1 p.7, p.8 (note under each rubric) |
| The clips of the official simulation are segments of about three minutes taken from longer public videos. | S4 p.4 onwards |

**Eligibility.** A student has to answer at least one of the Part C
questions. If there is no recording for either, or the recording is
completely empty, the student is not eligible for a grade on the exam at
all (S1 p.3, repeated on p.9). This is the only rule under which the other
parts do not count.

## 6. Time

| Fact | Source |
| --- | --- |
| 30 minutes to complete and submit the exam. | S1 p.3 |
| Students who are entitled to extra time receive it in the COBE. | S1 p.3 |
| A clock on the screen shows the time left. | S4 p.2 |
| The time frames of the parts (section 2) are guidance inside the 30 minutes. No document read says that the software stops a part when its time frame ends. | S1 p.4-6 |
| Deleting and recording again uses up exam time and is discouraged. | S1 p.3, p.11 |

## 7. Recording an answer

| Fact | Source |
| --- | --- |
| The student presses record, speaks, and presses stop. | S4 p.2 |
| The stop button is not a pause button. | S1 p.3; S7 p.6 |
| Being silent while the recording runs, to think, is allowed, and the student then continues. | S7 p.6 |
| An answer is at most two audio files. Two files carry no deduction. The software does not let a third file be recorded. | S1 p.3, p.10 |
| The student may listen to the recording. To change anything, the whole answer is recorded again. | S4 p.2 |
| Deleting erases the entire answer, both files when there are two, after a warning. Deleted files are not seen or considered. | S1 p.11 |
| The student is responsible for checking, before sending, that every answer was recorded and can be heard. | S1 p.3; S7 p.6 |
| A technical problem has to be reported at once to the person giving technical support in the room. | S1 p.3; S7 p.6 |
| No notes or other material. Reading from notes or from any source is forbidden and is handled as suspected misconduct ("Hashad"), not as a deduction. | S1 p.3, p.9; S7 p.6 |

S1 p.4 and p.5 refer to "page 11" for the file instructions; in the PDF they
start on p.10 and end on p.11.

## 8. Hearing the questions and the clip again

| Fact | Source |
| --- | --- |
| In Part C the clip and the question prompts may be viewed through to the end as many times as the student likes, time permitting, before recording. | S7 p.2 |
| Students are told to listen carefully, repeatedly if necessary. | S7 p.6 |

S1 itself does not state a replay rule. The fact comes from S7, an official
document of an earlier year that S1 links to as its extended guidelines. No
score depends on it. How replay is limited inside the official software is
an open question (section 11).

## 9. How the answers are graded

Covered in full elsewhere; listed here so that the description of the exam
is whole.

| Fact | Source | Detail in |
| --- | --- | --- |
| Each response is graded on four criteria: Topic Development, Delivery, Vocabulary, Language. The weights differ between four and five points. | S1 p.7, p.8 | `RUBRICS-B1-B2.md` |
| Each criterion has four bands: 100-76, 75-55, 54-26, 25-0. | S1 p.7, p.8 | `RUBRICS-B1-B2.md` |
| A response of less than 20 seconds, in any part, gets 0 for all criteria. | S1 p.3, p.9 | `SCORING-RULES.md` |
| Part B answers under one minute lose 20% (0:40-0:59) or 50% (0:20-0:39) of the grade. | S1 p.9 | `SCORING-RULES.md` |
| Answering only one question of a set costs half of the Topic Development points. | S1 p.9 | `SCORING-RULES.md` |
| Foul language, an empty file, unintelligible language and an answer not in English give 0 for the section. | S1 p.9 | `SCORING-RULES.md` |
| Answers are in English. Names of religious holidays and national celebrations are excepted (at four points also culturally bound phrases). | S1 p.7, p.8, p.9 | `RUBRICS-B1-B2.md` |
| Compensation strategies (fillers, set expressions, self-correction, substitution, paraphrasing, rephrasing, hesitation) are part of natural speech and may be used. | S1 p.3; notes on p.7, p.8 | `RUBRICS-B1-B2.md` |
| The deductions are the same at four and five points. | S1 p.9 | `SCORING-RULES.md` |

## 10. Where the product keeps these facts

Nothing in the product hard-codes a number of points, minutes or files
outside these places.

| Fact | In code | Test |
| --- | --- | --- |
| Parts, names, points, sets offered and answered, time frames | `COBE_PARTS` in `cobe-structure.ts`, each with its citation | S-06 |
| 30 minutes, 100 points, two files, deleting, replay, extra time | `COBE_EXAM` in `cobe-structure.ts` | S-06 |
| The four graded responses | `RESPONSE_KEYS`, `PART_OF_RESPONSE` in `types.ts` | S-06 |
| A session's time limit, accommodations included | `EuSessionRow.time_limit_seconds` in `tables.ts` | none yet |
| Part A offers two sets and one is chosen | `FormSlot.offered`, `FormSlot.chosen` in `tables.ts` | none yet |
| At most two files per answer; they are measured as one recording, in order | `EuResponseRow.files`; `measureRecording` in `evaluation/wav.ts` | E-01 |
| What exam mode allows | `MODE_POLICIES.exam` in `modes.ts`: no help, no live voice model, a server-kept clock, feedback only after the session, choices as in the exam | none yet |
| Part C: one clip, a first set of basic understanding and a second of interpretation, answers based on what the clip shows and says | `validateVideoSets` in `content/validate-video.ts`; the built-in clips in `content/part-c.ts` (VIDEO-LIBRARY.md) | C-01, C-05 |

Test ids are listed in `SOURCE-TRACEABILITY.md`, section 5.

**One point to check.** In the exam a student may delete an answer and
record it again from the beginning (S1 p.11; discouraged, but allowed, and
the time keeps running; with two files, both go). The product provides for
it in the action contract: `student.answer_discard` removes an answer's
files before it is submitted (`api/types.ts`), and
`COBE_EXAM.deleteRemovesWholeAnswer` records that the whole answer goes.
This is a different thing from `MODE_POLICIES.exam.retry`, which is `false`:
a retry is a new attempt at the same question (`EuResponseRow.attempt`
counts them, and it is always 1 in exam mode), and the exam has none. At
commit 317c761 the action had a contract and no handler. It has both now
(`usecases/student-sessions.ts`, and the room's "Delete recordings" button,
which asks first, in `components/english-unit/room/answer-step.tsx`), with the same rule in every
mode: all of the answer's files go, the answer stays open and is the same
attempt, and nothing can be deleted once the time is over. Tests, in
`tests/english-unit/sessions.test.ts`: "in a simulation she may delete an
answer and record it again" (two files, both go, still attempt 1, the clock
keeps running), "recordings: two files at most, deleting an answer deletes
all of it" (practice), and "the exam clock is the server's" (refused after
the time is over).

## 11. What this product does not know

From `COBE_OPEN_QUESTIONS` in `cobe-structure.ts`, word for word:

1. How many times the clip can be replayed inside the official exam
   software, beyond "time permitting".
2. Whether the official software enforces a maximum recording length per
   answer.
3. The exact accommodations available in the COBE besides extra time (the
   accommodations page is linked from S2 and S3 but lists them for the
   written modules).
4. How the Ministry counts silence when it measures the length of a Part B
   answer.

Further questions the documents do not answer. They were found while these
documents were written and are not in `COBE_OPEN_QUESTIONS` yet:

5. Question 4 also matters for the 20-second rule, in every part: S1 p.9
   speaks of answers "under 20 seconds of speech", S1 p.3 of responses of
   less than 20 seconds. Whether pauses inside an answer count is not said.
6. Whether a criterion may be given any grade from 0 to 100 or only certain
   values inside a band. The current edition prints ranges and says nothing;
   only the superseded 2021 edition says that grades between the printed
   ones may be given.
7. How much is taken from Topic Development for a Part C answer that is
   inaccurate or not based on the clip. S1 says only that deductions may be
   taken.
8. How the two deductions combine when a Part B answer is both short and
   answers only one question.
9. Whether a Part B answer longer than two minutes has any consequence. The
   table ends at 2:00.

Questions 4 to 9 touch a score. The product's present answers to them are
product decisions, each listed with its reason in `SCORING-RULES.md` and
`SOURCE-TRACEABILITY.md`, and each waits for confirmation by the Ministry or
a qualified examiner. Until then no result of the product is an official
grade, and it is never shown as one.

The FAQ document that S7 links to (S9) could not be retrieved. It may answer
some of these questions.
