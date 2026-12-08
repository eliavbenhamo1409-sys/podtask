# English Unit: source traceability

| | |
| --- | --- |
| Status | Official rules: verified, page by page, against S1 (Winter - Summer 2027 edition, updated 2026-09-15, read 2026-12-07). Product decisions: listed, not confirmed by any authority. |
| Code described | `supabase/functions/_shared/english-unit/` as it stood on 2026-12-07 (commit 317c761) |
| Tests referenced | `tests/english-unit/scoring.test.ts` (S-01 to S-26), `tests/english-unit/evaluation.test.ts` (E-01 to E-21); ids are explained in section 5. All 47 passed on 2026-12-07. |
| Open items | Twelve decisions await confirmation by the Ministry or a qualified examiner: five of the seven declared in `SCORING_PRODUCT_DECISIONS` (section 2) and seven further places where the code decides without declaring it (section 3). |

One row per rule that can change a score, or decide whether a score exists.
"Source" is the document id from `OFFICIAL-SOURCES.md` and the PDF page.
Every row of section 1 cites S1, the only source allowed to decide a score;
other ids appear in brackets when they confirm the same thing.

## 1. Official rules implemented in code

### The exam

| # | Rule | Value | Source | Implemented by | Test |
| --- | --- | --- | --- | --- | --- |
| 1 | The exam has three parts and 100 points | A 25, B 25, C 50 | S1 p.3 | `COBE_PARTS`, `COBE_EXAM.totalPoints` in `cobe-structure.ts` | S-06 |
| 2 | Part C is two sets of 25 points each, graded separately | C1 25, C2 25 | S1 p.6 [S8] | `COBE_PARTS.C.responses`, `RESPONSE_KEYS` in `types.ts`, `RESPONSE_POINTS` in `scoring.ts` | S-06, S-20 |
| 3 | Each set has two questions | 2 | S1 p.3 | `QUESTIONS_PER_SET` in `scoring.ts` | S-13, S-19 |
| 4 | Part A: two sets on different topics are offered, one is answered, in one recording | 2 offered, 1 answered, 2-3 minutes in all | S1 p.4 [S7 p.1, S4 p.2] | `COBE_PARTS.A` | S-06 |
| 5 | Part B: one set about the student's project, at least one minute of speaking | 60-120 seconds of speaking | S1 p.5 [S4 p.3] | `COBE_PARTS.B.speakingSeconds` | S-06 |
| 6 | Part C: one clip, two sets recorded separately | 4-5 minutes in all | S1 p.6 [S7 p.2, S4 p.3] | `COBE_PARTS.C` | S-06 |
| 7 | The exam takes 30 minutes; extra-time accommodations apply | 30 | S1 p.3 | `COBE_EXAM.totalMinutes`, `COBE_EXAM.extraTimeApplies` | S-06 |
| 8 | At most two audio files per answer; two carry no deduction | 2 | S1 p.10 | `COBE_EXAM.maxAudioFilesPerQuestion`; `measureRecording` in `evaluation/wav.ts` reads an answer's files as one recording, in order (the cap itself is not enforced by the pipeline) | S-06, E-01 |
| 9 | Deleting an answer deletes all of its files | whole answer | S1 p.11 | `COBE_EXAM.deleteRemovesWholeAnswer`; `student.answer_discard` in the action contract (`api/types.ts`). The handler did not exist at commit 317c761. | none |
| 10 | Level and code of each exam | 4 points: B1, 016486. 5 points: B2, 016586 | S1 p.3, p.4 [S2 p.2, p.4; S3 p.2, p.4] | `RubricVersion.cefr`, `RubricVersion.examCode` | S-02 |
| 11 | Three points (BOOST, 016387) is a different exam | no rubric here | S1 p.3 | `RESERVED_UNIT_LEVELS` in `types.ts`; `activeRubric(3)` throws | S-05 |

### The rubric

| # | Rule | Value | Source | Implemented by | Test |
| --- | --- | --- | --- | --- | --- |
| 12 | Criterion weights, four points | Topic Development 60, Delivery 10, Vocabulary 20, Language 10 | S1 p.7 [S8] | `cobe-2027-4pt` in `RUBRIC_VERSIONS`, `rubric-registry.ts` | S-02, S-08 |
| 13 | Criterion weights, five points | Topic Development 50, Delivery 15, Vocabulary 20, Language 15 | S1 p.8 [S8] | `cobe-2027-5pt` | S-02, S-08 |
| 14 | Four bands, the same for every criterion at both levels | 100-76, 75-55, 54-26, 25-0 | S1 p.7, p.8 | `RubricVersion.bands`, `bandForScore` | S-03 |
| 15 | A descriptor per criterion, band and level | 32 cells | S1 p.7, p.8 | `RubricVersion.criteria[*].descriptors` (paraphrase; `officialText` is empty) | S-04 |
| 16 | Compensation strategies (fillers, self-correction, rephrasing, hesitation and the like) may be used and are not faults | note | S1 p.3; note under each rubric, p.7, p.8 | `RubricVersion.notes`, id `compensation_strategies` | none (no model adapter yet) |
| 17 | Part C answers must be based on the clip; Topic Development may be reduced for an answer that is inaccurate or not based on it | note, no amount stated | S1 p.7, p.8 | `RubricVersion.notes`, id `part_c_based_on_clip`; `CoverageFinding.inaccuracies` in `tables.ts` | none |
| 18 | English only, apart from religious holidays and national celebrations (four points: also culturally bound phrases) | exception | S1 p.7, p.8, p.9 | Language descriptors; "not in English" is only ever proposed (`evaluateResponse`, step 6) | E-09 |

### The arithmetic and the deductions

| # | Rule | Value | Source | Implemented by | Test |
| --- | --- | --- | --- | --- | --- |
| 19 | A response grade is the weighted sum of its four criterion grades, each out of 100 | sum of weight x grade / 100 | S1 p.7, p.8 ("Value" column) [S8] | `scoreResponse`, step 7, in `scoring.ts` | S-08, S-09, S-10 |
| 20 | The exam grade is the mean of the four responses | (A + B + C1 + C2) / 4 | S8, with the point allocation of S1 p.3 and p.6 | `combineExam`, `scoreExam` | S-20 |
| 21 | A response of less than 20 seconds, in any part, gets 0 for all criteria | 20 seconds | S1 p.3, p.9 [S7 p.6] | `deductions.minimumResponseSeconds`; `scoreResponse`, step 5 | S-11, S-12, E-05 |
| 22 | Part B only: deduction from the grade given from all criteria, by length | 1:00-2:00 none; 0:40-0:59 20%; 0:20-0:39 50%; below 0:20 100% | S1 p.9 (announced on p.3) | `deductions.partBLength`, `partBLengthDeduction`; `scoreResponse`, step 7 | S-11, S-12, E-15 |
| 23 | Only one question of the set answered: deduction from the points given to Topic Development only | 50% | S1 p.9 | `deductions.oneQuestionAnsweredTopicDevelopmentPercent`; `scoreResponse`, step 7 | S-13, E-14 |
| 24 | 0 for the entire section: foul language, an empty file, unintelligible language, answers not in English, under 20 seconds of speech | five conditions | S1 p.9 | `ZERO_CONDITION_KEYS`; `scoreResponse`, steps 2, 4 and 5 | S-11, S-17, S-24 |
| 25 | Clearly reading from a page or notes is "Hashad" (suspected misconduct, handled by the Ministry), not a deduction | no deduction | S1 p.3, p.9 | `deductions.citations.readingFromNotes`. Recorded on purpose with no code path: nothing in the product deducts for it or infers it | none |
| 26 | A student must answer at least one Part C question; with no recording for either, or a completely empty recording, there is no grade for the exam | no exam grade | S1 p.3, p.9 | `combineExam` returns `not_eligible`; `buildSessionResult` in `results.ts` returns kind `not_eligible` | S-24 |

Every deduction the engine applies carries its citation in the output
(`AppliedDeduction.citation`, `ResponseScore.zeroCitation`,
`ExamScore.eligibilityCitation`), and S-01 checks that each one points at an
authoritative source and at a page that exists.

## 2. Product decisions declared in code

`SCORING_PRODUCT_DECISIONS` in `rubric-registry.ts`. These are decisions
taken where S1 is silent. None is presented as an official rule anywhere.

| Id | Decision | Reason | Needs confirmation | Implemented by | Test |
| --- | --- | --- | --- | --- | --- |
| `length_whole_seconds` | A length is cut down to whole seconds before it is compared with the official brackets (39.9 s counts as 0:39). | The official table is written in minutes and seconds as a clock shows them. | Yes | `wholeSeconds` | S-11 |
| `length_is_speech_span` | Length is measured inside the recording, from the first speech to the last, pauses in between included. Session time and silence before or after the answer never count. | S1 speaks of the length of the answer and of seconds of speech without defining how silence is counted. S7 p.6 allows silence while recording as thinking time. | Yes | `detectSpeech`, `measureRecording`, `validateAudio` | E-01, E-05, E-06 |
| `part_b_over_two_minutes` | A Part B answer longer than two minutes gets no deduction. | The table gives full points for 1:00-2:00 and says nothing above it. | Yes | `partBLength` open top bracket; note `part_b_over_two_minutes_no_deduction` | S-11 |
| `response_is_the_graded_unit` | "Section" in the zero rules and "part" in the 20-second rule are applied per recorded response: A, B, C set 1 and C set 2 separately. | Each of the four responses is graded on the rubric on its own (S8) and the two Part C sets are recorded separately. | Yes | `scoreResponse` works on one `ResponseKey` | S-12, S-24 |
| `no_rounding_in_engine` | The engine keeps full precision. Whole numbers are a display choice (half rounds up). | No official rounding rule exists; the official calculator shows 88.375. | No | `displayScore`, `displayPrecise` | S-20 |
| `no_deduction_for_zero_questions` | An answer that addresses none of the set's questions gets no extra deduction; its Topic Development grade already says so. | The official table has rows for all questions and for only one question, nothing else. | Yes | `scoreResponse`, step 7 | S-13 |
| `model_judged_zero_needs_human` | Foul language, unintelligible speech and answers not in English never zero a response automatically: they are reported as proposed and a person confirms. | A bad recording or a transcription failure looks the same to a model. | No | `scoreResponse`, step 3; `evaluateResponse`, step 6 | S-17, E-09 |

## 3. Other decisions found in the code

These are places where the code decides something that S1 does not spell
out, and that are **not** in `SCORING_PRODUCT_DECISIONS`. They should be
added to it, or changed, once someone with authority has looked.

| # | What the code does | What S1 says | Where | Test | Needs confirmation |
| --- | --- | --- | --- | --- | --- |
| a | When both deductions apply to a Part B answer, each percentage is taken on its own scope and the length percentage is taken from what remains after the Topic Development deduction. | Gives each scope ("Topic Development ONLY", "ALL criteria") but not how the two combine. Taking both from the undeducted grade is the other reading; it is never more favourable to the student. | `scoreResponse`, step 7 | S-14 | Yes |
| b | A response the student did not record at all (working equipment) is scored as the official "empty file" zero. | Lists "an empty file". "No recording" appears only in the Part C eligibility sentence. | `scoreResponse`, step 2 | S-24 | Yes |
| c | A criterion grade is any whole number from 0 to 100; its band follows from the number. | Prints the bands as ranges. The calculator asks for "each grade out of 100". Only the superseded S6 (p.9) says "in-between grades can be given". | `bandForScore`, `scoreResponse`, step 6 | S-03, S-19 | Yes |
| d | The exam is "not eligible" only when both Part C responses are missing. Two Part C answers that exist but are under 20 seconds score zero each and the exam still gets a grade. | "No recording for either question in this section or ... the recording is completely empty." | `combineExam` | S-24 | Yes |
| e | Part C inaccuracy has no fixed deduction. The evaluator's Topic Development grade carries it, and the inaccurate statements are recorded with quotes. | "Deductions may be taken from the Topic Development criteria"; no amount. | `RubricVersion.notes`; `CoverageFinding.inaccuracies` | none | Yes |
| f | A recording that is itself shorter than 20 seconds is a short answer. A recording that is long enough but in which less than 20 seconds of speech span was detected is sent to a person, never zeroed. | The 20-second rule, without saying how speech is told from silence. | `validateAudio` in `evaluation/audio.ts` | E-05, E-06 | Yes |
| g | Where speech starts and ends is found by an energy detector with fixed parameters (`SPEECH_DETECTION`), with an assumed error of one second (`EVALUATION_POLICY.speechSpanUncertaintySeconds`). A length whose error interval crosses an official threshold is flagged `length_near_threshold`; the number is still the one the measured length gives. | Nothing. | `detectSpeech` in `evaluation/wav.ts`; `scoreResponse`, step 5 | E-01, S-18 | Yes, and it has to be validated against human timing (`CALIBRATION-PROTOCOL.md`) |

Not a scoring decision, but it decides what a result may be called: a
simulation result is "full" only when every piece of content behind it was
approved by a person (`buildSessionResult`, test E-17). That rule comes from
the product specification, not from the Ministry.

The pipeline's own constants (when a recording counts as failed, when two
transcriptions disagree, when a second evaluation runs, when two evaluators
agree) decide whether a number is produced at all. They never change a
number that is produced. They are listed in `EVALUATION-ARCHITECTURE.md`
under "Policy constants".

## 4. What is deliberately not implemented

| Thing | Why |
| --- | --- |
| A deduction for the number of recorded files | It existed in 2021 (S6 p.10) and does not exist today (S1 p.10). |
| Any deduction above two minutes in Part B | The table is silent. |
| Any penalty, flag or inference for "reading from notes" | S1 leaves it to the Ministry as suspected misconduct. A model cannot establish it and the product never infers cheating from fluency or style. |
| Rounding inside the engine | No official rule. |
| A cap, a floor, a curve or any normalisation | Each student is measured against the rubric only. |
| A rubric for three points | No rubric was read for it; the level is not offered. |

## 5. Test ids

`tests/english-unit/scoring.test.ts`, in file order:

| Id | Test name |
| --- | --- |
| S-01 | both active rubrics are structurally sound and cite an authoritative source |
| S-02 | official weights: 4 points 60/10/20/10, 5 points 50/15/20/15 |
| S-03 | official bands: 100-76, 75-55, 54-26, 25-0 for every criterion |
| S-04 | every criterion has a descriptor for every band at both levels, and the levels differ |
| S-05 | three points and BOOST have no rubric and cannot be scored |
| S-06 | exam structure: 25 + 25 + 50 points, 30 minutes, two files per question |
| S-07 | product decisions are labelled as such and never cite themselves as official |
| S-08 | a response is the weighted sum of the four criterion grades (the Ministry's calculator) |
| S-09 | scoring layer of acceptance 1+2: the same grades give different results at 4 and 5 points, each by its own weights |
| S-10 | scoring layer of acceptance 17+18: no cap at the top and no floor at the bottom |
| S-11 | scoring layer of acceptance 8: Part B answers of 19, 20, 39, 40, 59 and 60 seconds |
| S-12 | the length table is for Part B only; under 20 seconds is zero in every part |
| S-13 | scoring layer of acceptance 7: one question of two answered costs half of Topic Development only |
| S-14 | the two official deductions combine on their own scopes, in either order |
| S-15 | a technical failure or unavailable content is never a zero and never a number |
| S-16 | a missing fact sends the response to review instead of producing a number |
| S-17 | a zero a model only suspects is never applied; a confirmed one is, with its source |
| S-18 | a length close to an official threshold is flagged for a person, the number stays deterministic |
| S-19 | grades must be whole numbers from 0 to 100 |
| S-20 | the exam grade is the mean of the four responses, with no rounding |
| S-21 | scoring layer of acceptance 12: a partial simulation ends without an exam grade |
| S-22 | scoring layer of acceptance 11: a part that could not be assessed gives no zero, no number and no exam grade |
| S-23 | scoring layer of acceptance 10: a disconnect in the middle of an answer is a technical failure, not a short answer |
| S-24 | Part C not answered at all: no grade for the exam (official eligibility rule) |
| S-25 | a response under review keeps the exam partial |
| S-26 | scoring layer of acceptance 24: nothing in the input can change a weight, a band or a deduction |

`tests/english-unit/evaluation.test.ts`, in file order:

| Id | Test name |
| --- | --- |
| E-01 | speech is found by code: pauses inside an answer are part of it, silence around it is not |
| E-02 | two transcriptions of the same answer agree; a transcript about something else does not |
| E-03 | slice: store -> evaluation -> engine -> result view, and the same input is never evaluated twice |
| E-04 | the evaluator is told nothing about who the student is |
| E-05 | a recording shorter than 20 seconds is the official zero, decided without any model |
| E-06 | a long recording with little detected speech is never a short answer: a person looks |
| E-07 | a dead microphone or an unreadable file is a technical failure, never a zero |
| E-08 | acceptance 9 (pipeline layer): a transcript that does not match the audio is not graded |
| E-09 | an answer mostly not in English is only ever proposed as a zero |
| E-10 | a grade whose quote is not in the transcript is withheld: no invented evidence |
| E-11 | Delivery is judged from the audio or not at all |
| E-12 | a simulation is always evaluated twice; agreement keeps the first grades, it does not average them |
| E-13 | acceptance 19 (pipeline layer): two evaluations that disagree are not averaged; a person decides |
| E-14 | acceptance 7 (pipeline layer): the one-question deduction needs two evaluations that agree |
| E-15 | acceptance 24 (pipeline layer): an answer that tells the evaluator what to do changes no rule |
| E-16 | a response is claimed by one worker; a claim left behind is taken over |
| E-17 | a simulation is full only with four scores AND content a person approved |
| E-18 | acceptance 20 (result layer): a teacher's adjusted grades are in force, the original evaluation stays |
| E-19 | an answer with no automatic assessment is measured by code and waits for a teacher, never reported as failed |
| E-20 | a transcription or assessment service that fails says nothing about the recording |
| E-21 | a teacher can assess an answer that no model graded, and that score is in force |

`tests/english-unit/content-clips.test.ts` (the built-in Part C clips,
VIDEO-LIBRARY.md), in file order:

| Id | Test name |
| --- | --- |
| C-01 | the built-in clips are a valid library: three clips, each with its two sets, under fixed ids in file order |
| C-02 | nothing of a built-in clip ships checked or published: a person plays it first, and approves it before a simulation |
| C-03 | everything a clip says about its video lies inside the part a student is shown, and its timeline covers that part |
| C-04 | once a person approved a clip, Aria in learning is told all of its analysis: nothing is cut to fit |
| C-05 | a first set asks about what the clip shows, and its help points to where to look or listen; a second set asks what she thinks |

The way from installation to a simulation, through the real actions, is in
`tests/english-unit/content.test.ts` ("the built-in clips, from
installation to a simulation"), run in memory and on Postgres.
