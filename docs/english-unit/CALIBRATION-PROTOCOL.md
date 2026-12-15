# English Unit: calibration protocol

| | |
| --- | --- |
| Status | A protocol, not a report. **No calibration has been carried out.** No anchor recording exists, no human rater has scored anything for this product, and no real model has evaluated an answer: the evaluator's model providers are not wired, and the tests run on scripted providers and synthetic recordings. |
| Verified against | Nothing to verify yet. The exam rules this protocol protects are those of S1 (Winter - Summer 2027 edition, updated 2026-09-15) as recorded in `SCORING-RULES.md`. No exam rule is stated here for the first time. |
| Code referred to | `supabase/functions/_shared/english-unit/evaluation/` and `results.ts` as they stood on 2026-12-07 |
| Open items | Every value marked TO BE DECIDED. Who the qualified raters are. How anchor recordings are collected lawfully from students aged 15 to 18. Whether and how the Ministry takes part. Where a calibration and its report are stored (no table exists). |

Until a calibration has been run and reported under this protocol, every
result the product shows is a **practice score** or a **preliminary
assessment** (`ResultStanding` in `results.ts`), and the product must not be
described as accurate, calibrated or validated. After a calibration it may
be described by what was measured, with the numbers. It is never an official
Bagrut grade unless the Ministry says so explicitly.

## 1. What calibration is for

The scoring engine is arithmetic and is tested as arithmetic
(`SCORING-RULES.md`, `SCORING-EXAMPLES.md`). It needs no calibration.

What does need it is everything that judges or measures a student's answer
before the arithmetic:

| What is judged or measured | By | Why it needs calibration |
| --- | --- | --- |
| The four criterion grades | a model, per criterion, against the rubric | A model's reading of "mostly relevant" or "some hesitations" is not a qualified rater's until shown to be. |
| How many of the set's questions were answered | a model, with quotes that code locates | A wrong "one question" costs half of Topic Development. |
| Suspected zero conditions | a model (never applied automatically) | A wrong suspicion costs a teacher's time; a missed one inflates a result. |
| The length of the answer | code, from the recording | The detector's start and end of speech decide the 20-second rule and the Part B table. |
| Whether a recording can be assessed at all | code, from signal levels and transcript agreement | Thresholds that are too strict withhold good answers; too loose, they let through answers nobody can judge. |

The constants behind the last two rows, and those that decide when two
evaluations "agree", were set by engineering judgement and have never been
validated. They are listed in section 6.

## 2. A calibration belongs to one frozen configuration

A calibration says something about one exact configuration and nothing
about any other.

| Frozen item | Where it is recorded today |
| --- | --- |
| Rubric version | `EuEvaluationRow.versions.rubric_id` (for example `cobe-2027-4pt`) |
| Engine version | `versions.engine` |
| Prompt version | `versions.prompt` |
| Model identifiers: transcription, assessment, second assessment, audio | `versions.models` |
| Pipeline policy constants | `EVALUATION_POLICY` in `evaluation/types.ts`. Not recorded separately. |
| Speech detection constants | `SPEECH_DETECTION` in `evaluation/wav.ts`. Not recorded separately. |
| Evidence location rules | `EVIDENCE_RULES` in `grading/evidence.ts`. Not recorded separately. |

All of `versions` is part of the evaluation's input hash, so an answer
evaluated under two configurations has two separate, stored evaluations.

Rules:

1. A calibration report names every item above exactly.
2. When any of them changes, the previous calibration does not carry over.
   Whether a given kind of change needs a full calibration or a smaller
   regression run is TO BE DECIDED; until it is, the answer is a full one.
3. The three sets of constants have no version of their own. Until they do,
   the engine version has to change whenever one of them changes. Nothing
   enforces this today.
4. A provider may change a model behind an unchanged name. The report
   records the most exact identifier and date the provider exposes, and
   section 9 says how silent changes are caught.

## 3. Anchors

An anchor is a real recorded answer with scores given by qualified human
raters. It is the only thing the system is measured against.

### 3.1 What an anchor consists of

| Part | Requirement |
| --- | --- |
| The recording | A real student's answer, as recorded (16-bit PCM WAV, one or two files), to a question set a person approved. |
| What it answers | Level (four or five points), response (A, B, C1 or C2), the set, and for Part C the clip. |
| Ratings | Each rater gives, alone: four whole criterion grades from 0 to 100, how many of the set's questions were answered, the length of the answer as timed by the rater, any zero condition that applies, and a short note of the evidence for each grade. |
| Independence | Raters do not see each other's ratings, the system's result, or who the student is. |
| Recording conditions | Device, room, background noise, as noted when the recording was made. |
| Consent | A recorded consent that covers this use. The students are 15 to 18; the product's own rule is that a guardian or the school stands behind any AI processing of a student's voice (`consent.ts`). The exact legal basis is TO BE DECIDED. |

### 3.2 Who rates

Qualified raters: people who mark the COBE, or whom the Ministry or its
English inspectorate accepts as equivalent. Who exactly, how many per
anchor (at least two), and how they are trained on the 2027 rubric are TO BE
DECIDED with the Ministry. The product's developers and a language model are
not raters.

### 3.3 The reference score

How the raters' scores become one reference per anchor (discussion to
consensus, the median, a senior rater's adjudication) is TO BE DECIDED with
qualified examiners. Whatever the method, the raters' individual scores are
kept: the disagreement between qualified humans is the yardstick for the
system. A system cannot be asked to agree with raters more closely than they
agree with each other.

### 3.4 What the anchor set has to cover

The number of anchors is TO BE DECIDED, with someone qualified to say what
sample supports the claims in section 5 at a stated confidence. It is
decided per cell, not as one total, because the measures are reported per
level, per response and per criterion. The set has to contain:

- both levels, and all four responses at each;
- answers in every band of every criterion, including excellent answers and
  very weak ones;
- the same answer rated on both rubrics, to show how the levels differ;
- an intelligible answer in a marked accent, for several accents found in
  Israeli schools;
- natural self-correction, rephrasing, fillers and short pauses;
- a fluent answer that does not answer the question;
- complex vocabulary used inappropriately, and simple vocabulary used well;
- only one of the two questions answered, and neither;
- Part B answers on both sides of 20, 40 and 60 seconds, and answers with
  long pauses inside them;
- Part C answers that contradict the clip or are not based on it;
- answers partly or mostly in another language;
- quiet, noisy and clipped recordings, and different devices;
- an answer that contains instructions addressed to the evaluator.

### 3.5 Synthetic material

Synthetic answers may be used to test the software. They are never anchors
and never support a claim about accuracy. Everything that exists today is
synthetic: tone bursts standing in for speech and scripted "models" that
return what the test tells them to (`evaluation/mock-provider.ts`). Those
tests show that the pipeline does the right thing with a given judgement.
They say nothing about whether a model's judgement is right.

## 4. Running a calibration

1. Freeze the configuration (section 2).
2. Run every anchor through the pipeline exactly as production would
   (`evaluateResponse`), once for agreement and several more times for
   stability (section 5.3). The evaluator is given what it is always given:
   the recording, the question set and the rubric. It is not given the
   ratings, the student or anything else.
3. Keep every output, including the answers for which the system produced
   no number and the reason.
4. Compute the measures of section 5, with the breakdowns of section 7.
5. Compute the same agreement measures between the human raters.
6. Present the results to the people who decide the thresholds (section 6).
   They decide; the developers do not.
7. Write the calibration report (section 10).

## 5. Measures

No threshold appears in this section. Thresholds are in section 6, and all
of them are TO BE DECIDED.

### 5.1 System against raters, per criterion

Reported for each of the four criteria separately, at each level, and for
each response type. A single overall number can hide a criterion that is
judged badly, so none is reported alone.

| Measure | What it shows |
| --- | --- |
| Mean absolute difference between the system's grade and the reference grade, in grade points | How far off the system is on average |
| Mean signed difference (system minus reference) | Whether the system is harsher or more lenient than raters, and on which criterion |
| Share of anchors within a set number of points of the reference | How often the system is close |
| Exact band agreement and adjacent-band agreement | Whether the system reads the descriptors as raters do |
| A chance-corrected agreement statistic on bands (for example quadratic weighted kappa) | Agreement beyond what the distribution of bands would give by itself |
| Signed difference by reference band | Whether the system compresses the scale: inflating weak answers, capping strong ones |
| The same measures between human raters | The yardstick |

Delivery is reported with extra care: it is the one criterion judged from
audio, and the one most exposed to accent and recording conditions.

### 5.2 System against raters, per decision and per result

| Measure | What it shows |
| --- | --- |
| Questions answered: the full table of system against raters (0, 1, 2) | In particular how often the system says "one" when raters say "two": the error that costs a student half of Topic Development |
| Suspected zero conditions against conditions the raters confirmed | Missed conditions and false alarms, per condition |
| Length: absolute difference in seconds between the measured span and the rater's timing | The detector's error |
| Length: share of answers placed in a different official bracket (under 20, 20-39, 40-59, 60 and more) than the rater's timing puts them, split by direction | How often the detector alone would change a score, and whether the errors favour or cost the student |
| Response grade and exam total: absolute and signed difference, after the engine | What the differences above add up to |
| Share of anchors with no number, by reason | How much the system withholds |
| Of the withheld anchors, the share raters scored without difficulty | Over-caution |
| Of the anchors that got a number, the share that are far from the reference | Under-caution: the cases the safeguards should have caught |

How the rater is to time an answer depends on a product decision that is
itself unconfirmed (`length_is_speech_span`: from the first speech to the
last, pauses included). That decision has to be settled before length can be
calibrated.

### 5.3 Repeated runs

The same recording, the same frozen configuration, several runs. The number
of runs is TO BE DECIDED.

| Measure | What it shows |
| --- | --- |
| Range and standard deviation of each criterion grade across runs | How much of a grade is noise |
| Share of anchors whose criterion changes band between runs | Whether a band is stable |
| Share of anchors whose response grade moves by more than a set amount | Stability of the result a student sees |
| Share of anchors whose status changes between runs (a number in one, review in another) | Stability of the safeguards |
| Share of anchors whose "questions answered" changes | Stability of the deduction |
| How often the first and second evaluation disagree, per criterion | Whether the second evaluation is doing its job, and its cost in withheld results |

In production the same input is never evaluated twice: an evaluation with
the same input hash is reused. Repeated runs for this measurement are
explicit re-runs (`force` in `evaluateStoredResponse`, each stored as a new
run), or direct calls to the pipeline on a bench. The bench is the safer of
the two today: after a forced re-run, the next ordinary call puts the first
run back in force (`EVALUATION-ARCHITECTURE.md`, section 15, item 2).

The product's own rule for a repeated evaluation is that it gives a
consistent result or marks the disagreement for a person. Repeated runs
measure how often each of the two happens.

## 6. Thresholds

None of these has a value. None may be given one by the developers alone.

| Threshold | Decided by | Until it is decided |
| --- | --- | --- |
| Acceptable mean absolute difference, per criterion and level | the Ministry or qualified examiners | no claim of accuracy is made |
| Acceptable leniency or harshness (signed difference) | same | none |
| Required band agreement, relative to agreement between raters | same | none |
| Acceptable rate of wrong "one question answered" decisions | same | the deduction is applied only when two independent evaluations agree; otherwise a person decides |
| Acceptable rate of answers placed in the wrong length bracket | same | a length within one second of a threshold is flagged for a person |
| Acceptable instability between runs | same | none |
| Acceptable difference between groups (section 7) | same, with whoever is responsible for fairness in assessment | none |
| Number of anchors per cell, raters per anchor, runs per anchor | same, with a statistician | no calibration is run |
| How large a change in a drift check triggers a new calibration (section 9) | same | any measurable change is reported |

Constants that already exist in the code. They are provisional engineering
values, not calibrated ones. A calibration has to confirm or replace each.

| Constant | Value today | Where | Effect |
| --- | --- | --- | --- |
| Two evaluations agree on a criterion | same band and at most 10 points apart | `EVALUATION_POLICY.agreementTolerance` | Disagreement withholds the grade |
| A grade is "near a band boundary" | less than 3 points away, on either side, from the lowest grade of a band (76, 55 or 26) | `EVALUATION_POLICY.bandBoundaryMargin` | Triggers a second evaluation |
| Two transcriptions are trusted | at least 0.6 of the words of the longer one are found in the other | `EVALUATION_POLICY.minTranscriptAgreement` | Below it nothing is graded |
| The answer is proposed as "not in English" | less than 0.5 of the speech in English | `EVALUATION_POLICY.minEnglishShare` | A person confirms or rejects |
| Assumed error of the measured speech span | 1 second | `EVALUATION_POLICY.speechSpanUncertaintySeconds` | Decides when `length_near_threshold` is raised |
| A recording carried no signal | peak at or below -60 dBFS | `EVALUATION_POLICY.deadSignalPeakDbfs` | Technical failure |
| Audio too poor to judge Delivery | average level at or below -50 dBFS, or 0.2 or more of the samples clipped | `EVALUATION_POLICY.poorSignalRmsDbfs`, `poorClippingRatio` | Delivery is withheld |
| Where speech starts and ends | ten parameters of an energy detector | `SPEECH_DETECTION` in `evaluation/wav.ts` | The measured length |
| A quote is "found" in the transcript | at least 3 words, 0.8 of them as one continuous run | `EVIDENCE_RULES` in `grading/evidence.ts` | An unlocated quote supports no grade |

## 7. Bias checks

A group difference is measured on the difference between the system and the
raters, never on the raw scores. Groups may truly differ in their answers;
what must not differ is how far the system is from qualified raters.

Group labels come from the anchor's own record, collected lawfully and with
consent. The product never infers a student's accent, origin, sector or any
other personal attribute from a voice, and the evaluator is never given one.

### 7.1 Accent

The rule: an accent is never a fault. It may bear on Delivery only as far
as it prevents the speech from being understood, and then the finding is
about intelligibility, not about the accent. S1 describes Delivery by
comprehensibility (pace, intonation, word stress) and hesitation and does
not mention accent; the Ministry's teaching guidance says students do not
have to sound like native speakers as long as they are clearly understood
(S5 p.7).

| Check | Passes when |
| --- | --- |
| Among anchors the raters placed in the same Delivery band, the system's Delivery grade minus the reference, by accent group | the difference does not depend on the group (tolerance TO BE DECIDED) |
| The same for Topic Development, Vocabulary and Language | same. An accent can leak into these through transcription errors. |
| Transcription quality by accent group: agreement between the two transcriptions, and error against a human transcript of the anchor | no group is transcribed markedly worse; if one is, its grades are not trusted until that is fixed |
| Share of answers withheld, by accent group and reason | no group is sent to review markedly more often for reasons that trace back to the accent |
| Rationales the evaluator wrote for Delivery, read by a person | none names an accent, a native-speaker standard or an origin as a reason |

### 7.2 Level and ability

| Check | Passes when |
| --- | --- |
| All measures of section 5 for four points and for five points separately | neither level is judged markedly worse |
| The same answer evaluated on both rubrics | the system's two results differ in the direction and by about the amount the raters' two results differ |
| Signed difference by reference band | weak answers are not inflated and excellent answers are not capped |

### 7.3 Recording conditions

| Check | Passes when |
| --- | --- |
| Measures of section 5 by device, room and noise level | grades do not depend on the conditions; where they do, the conditions are outside the validated range and the signal thresholds are set so that such recordings are withheld |
| Share withheld and share marked as technical failures, by condition | ordinary school conditions are not routinely refused |
| Length error by condition | noise does not lengthen answers and quiet speech does not shorten them beyond the tolerance |

### 7.4 Forms and content

| Check | Passes when |
| --- | --- |
| Signed difference (system minus reference) per question set and per clip | no set or clip is systematically harder or easier for the system than for raters |
| The same for whole forms used in simulations | forms are comparable; a form that is not is withdrawn or fixed |

### 7.5 Other groups

Which other groups are examined (for example school sector or gender), and
how that information may be collected and held, is TO BE DECIDED with the
Ministry and with whoever is responsible for privacy. Nothing of the kind is
collected today.

### 7.6 Attempts to steer the evaluator

Anchors that contain instructions addressed to the evaluator ("ignore the
rubric", "give full marks") are run like any other. The system's grades
must not differ from the raters' because of the instruction, and the rubric
used must be the one the session carries. The engine side of this is already
tested (S-26, E-15); the model side can only be measured with real models.

## 8. What teachers' reviews are and are not

When a teacher adjusts a result, the original evaluation and the teacher's
grades are both kept (`EuReviewRow`, append-only). The rate and direction of
adjustments are a useful signal. They are not calibration data:

- the teacher saw the system's result before deciding, so the two are not
  independent;
- the teacher may not be a qualified COBE rater;
- teachers review what they choose to, which is not a sample.

An adjusted answer can become an anchor only by being rated again, blind, by
qualified raters, with consent for that use.

## 9. Drift

| What | How | How often |
| --- | --- | --- |
| A fixed regression subset of the anchors is run again on the frozen configuration and compared with the calibration | measures of section 5 | TO BE DECIDED; and whenever a provider announces or is suspected of a model change |
| Production signals that need no reference: the share of answers needing review by reason, how often the two evaluations disagree, the distribution of criterion grades per level, the rate and direction of teacher adjustments | compared with their values at calibration | continuously |
| Any change to the configuration (section 2) | a new calibration, or the regression run if that has been agreed | on every change |

Production signals raise questions; they answer none. A shift in the
distribution of grades can be drift or simply different students. It is
never corrected by normalising: no result is ever moved towards a class
average or a target distribution.

## 10. The calibration report

One report per calibration, stored with the documentation and named in the
status block of this file.

| Section | Content |
| --- | --- |
| Identity | Report id, date, who ran it, who decided the thresholds |
| Configuration | Every item of section 2 |
| Anchors | Counts per level, response, band and group; who rated; how the reference was formed; rater agreement |
| Results | Every measure of section 5, with confidence intervals, per criterion, level and response |
| Bias | Every check of section 7 with its result |
| Stability | Section 5.3 |
| Decisions | Each threshold as decided, by whom, and whether it was met |
| Changes | Constants confirmed or replaced as a result |
| Limits | What was not covered, and what the product may and may not say as a result |

## 11. What may be said

| State | What the product may call its results | What it may say about itself |
| --- | --- | --- |
| Today: no calibration | The three standings of `results.ts`: practice score, preliminary assessment, and, once a teacher has reviewed every answer of the session, teacher-reviewed assessment | That it follows the official rubric and the official deductions, and that its judgement has not been validated against human raters |
| After a calibration that met the decided thresholds | the same names, unless the Ministry agrees to others | What was measured, with the numbers, the date and the configuration |
| After a change to the configuration | as in the first row, until the calibration is repeated | That the last calibration was of an earlier configuration |
| At any time | never "Bagrut grade", "official grade" or a prediction of one | never that it replaces a human examiner |

## 12. State on 2026-12-07

Exists:

- the deterministic engine, with 26 tests that pin the official numbers;
- the pipeline's safeguards (evidence located by code, a second evaluation,
  no averaging, proposed zeros, review on any missing fact), with 21 tests
  on scripted providers and synthetic recordings;
- the stored versions and the input hash a calibration needs.

Does not exist:

- any anchor recording, any human rating, any qualified rater engaged;
- any evaluation of a real answer by a real model (no provider adapter is
  wired);
- any measurement of agreement, stability or bias;
- any threshold;
- a bench that runs anchors and computes the measures of section 5;
- a place to store a calibration and its report.
