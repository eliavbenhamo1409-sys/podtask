# English Unit: pilot and validation

| | |
| --- | --- |
| Status | A plan. **Nothing in it has been carried out**: no pilot, no human rating, no comparison with any model, no measurement of any kind on real students. The unit is not deployed, and no AI evaluator is connected. |
| Verified against | Nothing to verify yet. The measures are defined in `CALIBRATION-PROTOCOL.md`; the exam rules are in `SCORING-RULES.md`. No exam rule is stated here. |
| Code referred to | `supabase/functions/_shared/english-unit/results.ts` (`ResultStanding`), `evaluation/`, `review/`, the tables in `DATABASE-CONTRACTS.md` |
| Open items | Section 5 |

## 1. What may be said until then

Until a pilot has measured the unit and its report is published:

- every score the unit shows is a **practice score** or a **preliminary
  assessment** (`ResultStanding`), and the screens say so. A score a teacher
  checked says that a teacher checked it, and that it is not a Bagrut grade
  (`STUDENT-DASHBOARD.md`, section 5);
- the unit's assessment must not be described as accurate, calibrated or
  validated. After a calibration it may be described by what was measured,
  with the numbers (`CALIBRATION-PROTOCOL.md`, section 11);
- it replaces no human judgement in any official assessment. In the unit
  itself, a simulation's grades are put in force only by a teacher or by
  two agreeing evaluations, and a teacher can always change them.

## 2. What the pilot has to measure

| What | How | Where it is defined |
| --- | --- | --- |
| Independent human ratings | Qualified raters score anchor recordings blind, each on their own | `CALIBRATION-PROTOCOL.md`, section 3 |
| AI against human scores | The system's grades against the reference score, per criterion and per result | Section 5.1 and 5.2 there |
| Score deviation | The size and direction of the differences, per criterion and on the total | Section 5.1 there |
| Reliability and consistency | The same answer evaluated again; agreement between raters | Section 5.3 there |
| Bias by accent and by language level | The measures above, split by accent group and by level | Sections 7.1 and 7.2 there |
| Equivalence of forms | Results across question sets and clips of the same part | Section 7.4 there |
| Recording conditions | Results across devices, rooms and noise | Section 7.3 there |
| Student and teacher experience | Not covered by the calibration protocol. A short questionnaire after a session, interviews with teachers, the time a teacher spends per answer, and the voice timings the unit already records (`eu_voice_metrics`, `VOICE-PERFORMANCE.md`) | To be designed |
| Pedagogical improvement over time | Not covered by the calibration protocol. Whether students who practise improve on independently rated answers, against a group that does not use the unit, over a term | To be designed |

Teachers' corrections inside the unit are a useful signal but not
calibration data: the teacher saw the system's result first, may not be a
qualified rater, and chooses what to review (`CALIBRATION-PROTOCOL.md`,
section 8).

## 3. What has to exist before a pilot

1. **Approval and law.** The legal review in `PRIVACY-AND-SECURITY.md`
   (section 13), the schools' and the Ministry's agreement, and consent for
   every recording used as an anchor. The students are minors.
2. **A deployment for the pilot.** The migration applied and the `eu`
   function deployed, in a database the owner approves for it
   (`DATABASE-CONTRACTS.md`, section 8).
3. **Providers.** A transcription and assessment service connected under
   terms that exclude training on the recordings, and the evaluator's
   prompts written and frozen (`EVALUATION-ARCHITECTURE.md`, section 14).
4. **Reviewed content.** Enough question sets and clips approved by English
   teachers for full simulations at both levels (`QUESTION-BANK.md`,
   section 10).
5. **Raters.** Qualified COBE raters engaged, and a decision on who they are.
6. **Tools.** A bench that runs anchors through one frozen configuration and
   computes the measures, and a place to keep each calibration and its
   report. Neither exists.

## 4. What the unit already keeps that a pilot can use

- Every evaluation records its engine, prompt and model versions and the
  hash of its input, so a result belongs to one configuration
  (`EVALUATION-ARCHITECTURE.md`).
- Teachers' decisions are append-only, with the original evaluation kept
  beside them (`eu_reviews`).
- Help used on each answer, the mode, and the recording's signal measures
  are stored with the answer.
- Voice timings per session (`eu_voice_metrics`), once a live voice runs.

There is no export of any of it, and no screen for a researcher.

## 5. Open items

1. Everything in section 3.
2. The design of the experience and improvement studies (section 2, the
   last two rows): who takes part, the comparison group, the measures, and
   ethics approval.
3. Every threshold marked TO BE DECIDED in `CALIBRATION-PROTOCOL.md`,
   section 6.
4. Who decides that the unit may be used for anything with official
   consequences, and on what evidence. Until then it is a practice
   environment only.
