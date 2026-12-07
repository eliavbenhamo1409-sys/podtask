# English Unit: scoring rules

| | |
| --- | --- |
| Status | Partly verified. Every line marked OFFICIAL was checked against the cited page of S1 on 2026-12-07 and agrees. Every line marked PRODUCT is a decision of this product where S1 is silent; twelve of them still need confirmation by the Ministry or a qualified examiner. The document is therefore not marked verified as a whole. |
| Verified against | S1, Table of Specifications, Rubrics and Guidelines, Winter - Summer 2027 edition, updated 2026-09-15; the exam mean also against the Ministry's calculator (S8) |
| Code described | `scoring.ts`, `results.ts` and `rubric-registry.ts` in `supabase/functions/_shared/english-unit/`, as they stood on 2026-12-07. Tests: `tests/english-unit/scoring.test.ts` (26) and `evaluation.test.ts` (21), all passing on that date. |
| Open items | The PRODUCT lines that need confirmation (section 10). No calibration against human raters has been done (`CALIBRATION-PROTOCOL.md`), so every result is a practice score or a preliminary assessment, never an official grade. |

How to read this file. Every table has a **Basis** column with one of two
values:

- **OFFICIAL**: the rule is printed in S1, on the page given.
- **PRODUCT**: S1 does not settle the point and the product decided. The id
  is the one in `SCORING_PRODUCT_DECISIONS` (`rubric-registry.ts`), or a
  letter (a to g) that points at `SOURCE-TRACEABILITY.md`, section 3, for a
  decision that is not in that list yet.

Where one step mixes the two, it is split into separate lines. Worked
examples for every line, produced by running the engine, are in
`SCORING-EXAMPLES.md`.

## 1. What scores an answer

A model, or a teacher, supplies four criterion grades for one response and
says how many of the set's questions were answered. Code measures the
recording. Everything after that is `scoreResponse(rubric, input)`: plain
arithmetic over the rubric registry, with no model, no randomness, no clock
and no stored state. The same input always gives the same output.

The unit is one **response**: Part A, Part B, Part C set 1 or Part C set 2.
The exam grade is assembled from four of them (section 5).

Input (`ResponseInput`):

| Field | Meaning | Supplied by |
| --- | --- | --- |
| `response` | `A`, `B`, `C1` or `C2` | the session |
| `availability` | `recorded`, `missing`, `technical_failure` or `content_unavailable` | the server's record of what happened to the answer, and the audio checks |
| `lengthSeconds` | length of the answer inside the recording, or `null` when no length can be vouched for | code (`evaluation/wav.ts`, `evaluation/audio.ts`), or a teacher who corrected it |
| `lengthUncertaintySeconds` | how far off that length may be | code |
| `questionsAnswered` | 0, 1 or 2, or `null` when undecided | the evaluator, checked by code, or a teacher |
| `criteria` | four whole grades from 0 to 100; `null` for a criterion that could not be assessed | the evaluator, checked by code, or a teacher |
| `confirmedZeroConditions` | zero conditions a person confirmed | a teacher |
| `proposedZeroConditions` | zero conditions a model suspects | the evaluator |
| `reviewFlags` | other reasons for a person to look; kept as given | the pipeline |

Output (`ResponseScore`): a `status`, the four criterion results (grade,
band, weight, contribution), `weighted` (before deductions), the
`deductions` applied with their citations, `final` (0 to 100), `points` (0
to 25), the zero reasons with their citation, `reviewFlags` and `notes`.

| Status | Meaning | Has a number |
| --- | --- | --- |
| `scored` | Graded on the rubric, official deductions applied. | yes |
| `zero` | An official zero rule applied; the reason and its page are listed. | yes, 0 |
| `not_assessed` | Nothing to assess, through no fault of the student. | no |
| `needs_review` | A fact is missing or a model suspects a zero condition. A person decides. | no |

## 2. The rules, in the order the engine applies them

The order matters: the first rule that applies ends the scoring of the
response.

| Step | When | Result | Basis | Source or decision | Tests |
| --- | --- | --- | --- | --- | --- |
| 1 | `availability` is `technical_failure` or `content_unavailable` | `not_assessed`. No number. The availability code is the flag. Any length or grades that came with it are ignored. | PRODUCT | S1 gives no score for a failed recording or a clip that did not play; the product never turns one into a zero | S-15, S-22, S-23, E-07 |
| 2 | `availability` is `missing` | `zero`, reason `empty_file` | OFFICIAL | S1 p.9: an empty file gives 0 for the entire section | S-24 |
| 2 | (same) an answer that was never recorded counts as an empty file | | PRODUCT | (b) | S-24 |
| 3 | A zero condition is proposed and not confirmed | `needs_review`, flag `proposed_zero:<condition>` for each. No number. | PRODUCT | `model_judged_zero_needs_human` | S-17, E-09 |
| 4 | A zero condition is confirmed | `zero`, with the confirmed reasons | OFFICIAL | S1 p.9: foul language, an empty file, unintelligible language, answers not in English, under 20 seconds of speech | S-17 |
| 4 | (same) only a person can confirm foul language, unintelligible speech or an answer not in English | | PRODUCT | `model_judged_zero_needs_human` | S-17 |
| 5a | `lengthSeconds` is `null` | `needs_review`, flag `length_unknown`. The 20-second rule cannot be applied to an unknown length. | PRODUCT | engine design: no number on a missing fact | S-16, E-06 |
| 5b | A length is given | It is cut down to whole seconds: 39.9 counts as 39 | PRODUCT | `length_whole_seconds` | S-11 |
| 5c | The length, give or take its uncertainty, reaches across an official threshold (20 seconds in every part; also 40 and 60 seconds in Part B) | Flag `length_near_threshold`. The number is still the one the measured length gives. | PRODUCT | (g) | S-18 |
| 5d | Fewer than 20 whole seconds, in any part | `zero`, reason `under_minimum_length` | OFFICIAL | S1 p.3 (repeated on p.9; S7 p.6 agrees) | S-11, S-12, E-05 |
| 5d | (same) "part" and "section" are read as one recorded response, so Part C set 1 and set 2 are judged separately | | PRODUCT | `response_is_the_graded_unit` | S-12 |
| 5d | (same) length is the span from the first speech to the last, pauses included | | PRODUCT | `length_is_speech_span`, (f), (g) | E-01, E-05, E-06 |
| 6a | A criterion grade is `null` | `needs_review`, flag `criterion_not_assessed:<criterion>`. No number. The grades that were given are returned with their bands. | PRODUCT | engine design | S-16, S-25, E-10, E-11 |
| 6b | `questionsAnswered` is `null` | `needs_review`, flag `coverage_unknown`. No number. | PRODUCT | engine design | S-16, E-14 |
| 6c | A grade is not a whole number from 0 to 100, or `questionsAnswered` is not 0, 1 or 2 | The engine throws. Nothing is scored. | PRODUCT | (c) | S-19 |
| 7a | All facts are present | `weighted` = sum over the four criteria of weight x grade / 100 | OFFICIAL | S1 p.7 (four points), p.8 (five points), "Value" column; S8 uses the same formula | S-08, S-09, S-10 |
| 7b | Exactly one of the set's two questions was answered | Half of what Topic Development contributes is taken. The other three criteria are untouched. | OFFICIAL | S1 p.9: 50% off the points given to Topic Development only | S-13, E-14 |
| 7b | Both questions were answered | Nothing is taken | OFFICIAL | S1 p.9 | S-13 |
| 7b | Neither question was answered | Nothing is taken; the Topic Development grade already reflects it | PRODUCT | `no_deduction_for_zero_questions` | S-13 |
| 7c | Part B, 60 whole seconds or more | No length deduction | OFFICIAL | S1 p.9: between 1:00 and 2:00, full points | S-11 |
| 7c | Part B, 40 to 59 seconds | 20% off the grade given from all criteria | OFFICIAL | S1 p.9 | S-11, E-21 |
| 7c | Part B, 20 to 39 seconds | 50% off the grade given from all criteria | OFFICIAL | S1 p.9 | S-11, E-15 |
| 7c | Part B, more than 120 seconds | No deduction; note `part_b_over_two_minutes_no_deduction` | PRODUCT | `part_b_over_two_minutes` | S-11 |
| 7c | Parts A and C | The length table does not apply | OFFICIAL | S1 p.3, p.9: "Part B only" | S-12 |
| 7d | Both deductions apply to one Part B answer | The length percentage is taken from what remains after the Topic Development deduction | PRODUCT | (a) | S-14 |
| 7e | | `points` = `final` x 25 / 100 | OFFICIAL | S1 p.3 and p.6: each response is worth 25 points | S-08 |
| 7f | | Nothing is rounded | PRODUCT | `no_rounding_in_engine` | S-20 |

Flags the caller passed in (`reviewFlags`) are carried to the output at
every step. They never change a number.

The Part B table also has a bottom row (below 0:20, 100%). It is in the
registry, but step 5d always fires first, so a 19-second Part B answer is
reported as the official zero and not as a deduction. The result is the
same.

## 3. The arithmetic

For a response with grades `TD`, `Del`, `Voc`, `Lang` and weights `w`:

```
weighted = (w.TD x TD + w.Del x Del + w.Voc x Voc + w.Lang x Lang) / 100

keep  = 50 if exactly one question was answered, otherwise 100      (percent)
after = (w.TD x TD x keep / 100 + w.Del x Del + w.Voc x Voc + w.Lang x Lang) / 100

cut   = the Part B length percentage, 0 for Parts A and C           (percent)
final = after x (100 - cut) / 100

points = final x 25 / 100
```

| Weights | Topic Development | Delivery | Vocabulary | Language | Basis |
| --- | --- | --- | --- | --- | --- |
| Four points (`cobe-2027-4pt`) | 60 | 10 | 20 | 10 | OFFICIAL, S1 p.7 |
| Five points (`cobe-2027-5pt`) | 50 | 15 | 20 | 15 | OFFICIAL, S1 p.8 |

The engine carries the sums as whole numbers over a common denominator and
divides once at the end, so a result such as 82.4 or 28.75 comes out exactly
and not as 82.39999. Each criterion's `contribution` is its share of `after`
(for Topic Development, after the one-question deduction). The grade itself
and its band are never changed by a deduction.

## 4. The deductions and the zero rules, with their sources

| Rule | Applies to | Taken from | Amount | Basis | Source |
| --- | --- | --- | --- | --- | --- |
| Short answer in Part B | Part B only | the grade given from all criteria | 0:40-0:59: 20%. 0:20-0:39: 50%. | OFFICIAL | S1 p.9 (announced on p.3) |
| Only one question of the set answered | every response | the points given to Topic Development only | 50% | OFFICIAL | S1 p.9 |
| Under 20 seconds | every response | everything | 0 for all criteria | OFFICIAL | S1 p.3, p.9 |
| Foul language, cursing or swearing | every response | everything | 0 for the section | OFFICIAL | S1 p.9 |
| An empty file | every response | everything | 0 for the section | OFFICIAL | S1 p.9 |
| Unintelligible language | every response | everything | 0 for the section | OFFICIAL | S1 p.9 |
| Answer not in English (religious holidays and national celebrations excepted) | every response | everything | 0 for the section | OFFICIAL | S1 p.9 |
| Part C answer inaccurate or not based on the clip | Part C | Topic Development | not stated; no fixed deduction in the engine | PRODUCT | (e); S1 p.7 and p.8 say only that deductions may be taken |
| Clearly reading from notes | every response | nothing | none. S1 treats it as suspected misconduct for the Ministry to handle. The product has no code path for it and never infers it. | OFFICIAL | S1 p.3, p.9 |
| Number of recorded files | | | none. A deduction existed in 2021 and does not exist today. | OFFICIAL | S1 p.10 |

The deductions are the same at four and five points (S1 p.9). Every applied
deduction is returned with its rule, scope, percentage and citation
(`AppliedDeduction`), and every zero with its reason and citation.

### What is never a zero

| Situation | Result | Basis |
| --- | --- | --- |
| The microphone, the upload, storage or the connection failed | `not_assessed` | PRODUCT |
| The question, clip or player was not available | `not_assessed` | PRODUCT |
| A recording that cannot be read, or that carried no signal | `not_assessed` (the pipeline reports a technical failure) | PRODUCT |
| A model thinks the answer is unintelligible, not in English or contains foul language | `needs_review` until a person confirms | PRODUCT, `model_judged_zero_needs_human` |
| A recording that is long enough, in which little speech was detected | `needs_review`: the student may have spoken too quietly to be detected | PRODUCT, (f) |
| A grade, the coverage or the length is unknown | `needs_review` | PRODUCT |
| The automatic assessment did not run or failed | `needs_review`: the answer waits for a teacher | PRODUCT |
| A weak answer | `scored`, with whatever the rubric gives. There is no floor and no cap. | OFFICIAL (the rubric is the only measure) |

A zero is given only for something objective (no answer at all, a recording
shorter than 20 seconds) or for a condition a person confirmed.

## 5. The exam grade

`combineExam(rubric, responses)`, also reached through `scoreExam`.

| Rule | Result | Basis | Source or decision | Tests |
| --- | --- | --- | --- | --- |
| All four responses have a number | kind `full`; `total` = (A + B + C1 + C2) / 4, on the 0 to 100 scale | OFFICIAL | S8 (the calculator's own formula); S1 p.3 and p.6 for 25 points each | S-20 |
| A response with status `zero` | counts as 0 in the mean | OFFICIAL | S1 p.9 | S-24 |
| Both Part C responses are empty-file zeros | kind `not_eligible`; no total; the citation is returned | OFFICIAL | S1 p.3 (repeated on p.9): with no answer to either Part C question there is no grade for the exam | S-24 |
| (same) only answers that were never recorded count as "not answered". Two Part C answers that exist but are under 20 seconds score 0 each and the exam still gets a grade | | PRODUCT | (d) | S-24 |
| A response is not part of the session | kind `partial`; no total; listed as pending, `not_in_session` | PRODUCT | a total over fewer than four responses would not be a COBE grade | S-21 |
| A response has no number (`not_assessed`, `needs_review`) | kind `partial`; no total; listed as pending with its flags | PRODUCT | same | S-22, S-25 |
| The total | never rounded and never stored: it is recomputed from the four responses in force | PRODUCT | `no_rounding_in_engine` | S-20 |

`assessedPoints` and `assessedOutOf` report the points of the responses that
do have a number (for example 60 of 75), so a partial result can be shown
part by part without pretending to be a grade.

There is no cap, no floor, no curve and no comparison between students
anywhere in the engine (test S-10).

## 6. Stored value and displayed value

| Thing | Rule | Basis |
| --- | --- | --- |
| What is stored | The engine's full output (`EuEvaluationRow.score`), at full precision. The exam total is not stored. | PRODUCT |
| Whole number on screen | `displayScore`: half rounds up. 88.375 is shown as 88, 88.5 as 89. | PRODUCT, `no_rounding_in_engine` |
| Precise value for a teacher | `displayPrecise`: up to two decimals, trailing zeros dropped. 88.375 is shown as 88.38, 62.5 as 62.5. | PRODUCT, `no_rounding_in_engine` |
| Official rounding | None exists. S1 has no rounding rule and the Ministry's calculator shows values such as 88.375. | OFFICIAL (absence) |

Rounding happens once, at the screen. Nothing that was rounded is ever fed
back into a calculation: the exam mean is taken over the unrounded response
grades.

## 7. Review flags

A flag is a reason for a person to look. Some come with a number, most
explain why there is none. The engine produces the first group; the
evaluation pipeline produces the second and passes it in as `reviewFlags`
(`EVALUATION-ARCHITECTURE.md` describes when).

Produced by the engine (`scoring.ts`):

| Flag | Meaning | Number produced |
| --- | --- | --- |
| `technical_failure` | The recording failed. Not the student's doing. | no (`not_assessed`) |
| `content_unavailable` | The question, clip or player was not available. | no (`not_assessed`) |
| `proposed_zero:<condition>` | A model suspects `foul_language`, `unintelligible` or `not_in_english`. | no, until a person decides |
| `length_unknown` | No length could be vouched for. | no |
| `length_near_threshold` | The measured length is within its uncertainty of 20 seconds (or of 40 or 60 seconds in Part B). | yes; a person should check the length |
| `criterion_not_assessed:<criterion>` | The criterion has no usable grade. | no |
| `coverage_unknown` | It is not established how many questions were answered. | no |

Produced by the pipeline and carried through:

| Flag | Meaning | Number produced |
| --- | --- | --- |
| `unreadable_recording` | The file is not a readable 16-bit PCM WAV recording. | no (`not_assessed`) |
| `recording_not_loaded` | The file could not be read from storage. | no (`not_assessed`) |
| `empty_or_corrupt_file`, `no_signal` | The recording has no length, or never rose above the level of a dead microphone. | no (`not_assessed`) |
| `audio_poor` | Heavy clipping or a very low level. Delivery is not judged from such audio. | no, unless the recording is under 20 seconds |
| `delivery_needs_clear_audio` | Delivery was withheld because the audio is poor. | no |
| `little_speech_detected` | The file is at least 20 seconds long but less than 20 seconds of speech span was detected. Never treated as a short answer. | no |
| `speech_not_transcribed` | Sound was detected and no words came back. | no |
| `transcript_unreliable` | Two transcriptions of the same audio do not agree. | no |
| `awaiting_teacher_assessment` | No automatic assessment runs for this answer (no AI consent, or no provider). The recording was still measured, and a recording under 20 seconds was already given the official zero without this flag. | no |
| `transcription_unavailable` | The transcription service failed. Says nothing about the recording. | no |
| `assessment_unavailable` | The assessment service failed. The transcript is kept for the teacher. | no |
| `coverage_malformed` | The evaluator did not return one finding per question. | no |
| `coverage_unverified` | A question was marked as answered with no quote that code could find in the transcript. | no |
| `evidence_unverified:<criterion>` | The grade's quotes could not be found in the transcript; the grade is withheld. | no |
| `evaluators_disagree:<criterion>` | Two independent evaluations landed in different bands or more than 10 apart; the grade is withheld, not averaged. | no |
| `coverage_disputed` | The two evaluations do not agree on how many questions were answered. | no |
| `second_evaluation_unavailable` | A second evaluation was called for and none could run. | yes, from the first evaluation, unless that evaluation claimed a question was unanswered |

Notes (`notes`) are not flags and ask nothing of anyone: `length <n>s` on a
zero for length, and `part_b_over_two_minutes_no_deduction`.

## 8. What a result may be called

The engine knows numbers. `buildSessionResult` (`results.ts`) decides which
score is in force for each response and what the session's result may be
called. All of it is PRODUCT: S1 has nothing to say about practice software.

Which score is in force for a response:

| Situation | Score in force | `source` |
| --- | --- | --- |
| The latest attempt has an evaluation and no review | the evaluation's score | `evaluation` |
| A teacher approved the evaluation | the evaluation's score, marked reviewed | `evaluation` |
| A teacher adjusted grades or facts (`adjusted`, a reason is required) | the engine's score for the teacher's grades and facts | `teacher` |
| The evaluation carried no number and a teacher graded the answer from the recording (`assessed`) | the engine's score for the teacher's grades and facts | `teacher` |
| A teacher sent it back (`returned`) | none; the response shows `needs_review` | none |
| A review that refers to an older evaluation of the response | ignored | |
| No evaluation yet | none; the response shows `pending` | none |

A teacher never types a final score. She gives criterion grades and facts
(length, questions answered, confirmed or rejected zero conditions) and the
same engine, with the same weights, produces the score. Evaluations and
reviews are append-only: the original evaluation stays as it was (tests
E-18, E-21).

Kind of result (`ResultKind`):

| Kind | When | Exam total |
| --- | --- | --- |
| `full_simulation` | The session is a simulation in exam mode, all four responses have a number in force, and every question set and clip behind them was approved by a person | yes |
| `partial_simulation` | A simulation in exam mode that misses one of the above | no |
| `not_eligible` | A simulation in exam mode in which Part C was not answered at all | no |
| `practice` | Any other session | no |

Why a total is withheld (`withheld`):

| Code | Meaning |
| --- | --- |
| `responses_without_a_score` | At least one of the four responses has no number in force. |
| `content_not_approved` | A question set or clip behind a response was not approved by a person. |
| `part_c_not_answered` | The official eligibility rule (S1 p.3). |
| `not_a_simulation` | The session is practice or learning; only a simulation has an exam total. |

Standing of the result (`ResultStanding`):

| Standing | When | What it must never be called |
| --- | --- | --- |
| `practice_score` | Not a simulation, and not every response was reviewed by a teacher | a Bagrut grade |
| `preliminary_assessment` | A simulation, and not every response was reviewed by a teacher | a Bagrut grade, a predicted grade |
| `teacher_reviewed` | Every response of the session was approved, adjusted or assessed by a teacher | an official grade: the teacher's review is not the Ministry's marking |

There is no fourth standing. Nothing in the product can label a result as
official.

Learning sessions are never scored at all (`evaluateStoredResponse` skips
them with `learning_is_never_scored`).

## 9. What the engine never does

| Never | Why |
| --- | --- |
| Lets a model, a teacher or an administrator change a weight, a band or a deduction | They are constants of the rubric version (`RUBRICS-B1-B2.md`, section 8). Test S-26. |
| Produces a number when a fact is missing | A number nobody can stand behind is worse than no number. |
| Averages two evaluations that disagree | A mean of 84 and 58 describes neither. A person decides (`EVALUATION-ARCHITECTURE.md`). |
| Applies a zero on a model's word | `model_judged_zero_needs_human`. |
| Deducts for accent, for the number of files, for reading from notes, for help received, or for anything about who the student is | None of these is a deduction in S1. The engine's input has no field for the student. |
| Rounds, caps, floors or curves | No official rule exists for any of them. |
| Scores three points | No rubric exists in the product (`RUBRICS-B1-B2.md`, section 11). |

## 10. Product decisions that wait for confirmation

Declared in `SCORING_PRODUCT_DECISIONS`:

| Id | Decision | Needs confirmation |
| --- | --- | --- |
| `length_whole_seconds` | Lengths are cut down to whole seconds before the brackets are applied. | yes |
| `length_is_speech_span` | Length runs from the first speech to the last inside the recording, pauses included. | yes |
| `part_b_over_two_minutes` | No deduction above two minutes in Part B. | yes |
| `response_is_the_graded_unit` | "Part" and "section" in the zero rules mean one recorded response. | yes |
| `no_rounding_in_engine` | Full precision in the engine; whole numbers only on screen. | no |
| `no_deduction_for_zero_questions` | No extra deduction when neither question was answered. | yes |
| `model_judged_zero_needs_human` | A suspected zero condition is only ever proposed. | no |

Decided in code and not yet declared there (details and reasons in
`SOURCE-TRACEABILITY.md`, section 3):

| | Decision | Needs confirmation |
| --- | --- | --- |
| (a) | The Part B length percentage is taken after the Topic Development deduction. | yes |
| (b) | An answer that was never recorded is the "empty file" zero. | yes |
| (c) | A criterion grade is any whole number from 0 to 100. | yes |
| (d) | "Part C not answered" means both sets were never recorded. | yes |
| (e) | No fixed deduction for Part C inaccuracy. | yes |
| (f) | A recording shorter than 20 seconds is a short answer; a long recording with little detected speech goes to a person. | yes |
| (g) | Speech is found by an energy detector with fixed parameters, with an assumed error of one second. | yes |

In each of these the product chose the reading that does not take points on
the product's own authority, or, where a reading had to be chosen, said so
here. If the Ministry or a qualified examiner reads a rule differently, the
change is a new rubric version or a change to one constant, and the examples
are run again.
