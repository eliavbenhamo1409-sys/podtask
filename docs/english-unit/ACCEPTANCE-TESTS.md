# English Unit: acceptance tests

| | |
| --- | --- |
| Status | **Not complete.** Each of the 24 acceptance scenarios is mapped below to the automated tests that cover it and to what they leave out. Every scenario has code-level coverage. Nine of them (1 to 6, 9, 17, 18) also depend on how a real speech or assessment model judges an answer, and no such model is connected, so that side is open until a calibration (`CALIBRATION-PROTOCOL.md`). Three (15, 16, 22) also depend on a live voice: it is built (GPT-Live) and tested in code against stubs, and has never been run against the provider, so what a live model does is still open. There are no automated end-to-end (browser) tests. |
| Verified against | The test suite at commit dadac96 (2026-12-09): `npm run test:english-unit` runs 496 tests, all passing, of which 176 are the engine suites run again on Postgres with the real migration chain. Manual browser passes in the development world are listed in `IMPLEMENTATION-STATUS.md`. |
| Code described | `tests/english-unit/*.test.ts` (Node's test runner, `pglite` for Postgres), run from `tests/` |
| Open items | Section 4 |

The exam rules these scenarios touch are stated in `SCORING-RULES.md` and
`COBE-SPECIFICATION.md`, with their sources. This page does not restate
them, and nothing here is a new rule.

## 1. How to read the table

Each row names the tests by file and by words quoted from their title
(`grep` finds them; titles are stable, line numbers move). The layer says
what kind of proof a test is:

| Layer | What runs |
| --- | --- |
| unit | A pure function, with its inputs written in the test |
| use case | An action through the dispatcher (`call`, `dispatch`) on a test world of two schools, their teachers and students (`testing/world.ts`), in memory |
| Postgres | The same use-case suites again on Postgres, built from the whole migration chain (`on-postgres.test.ts`, `sql-harness.ts`). A difference between the two stores fails there and nowhere else. |
| door | The edge function's handler (`http.test.ts`): CORS, the user check, statements as `service_role`, signed storage URLs |
| manual | A pass in the browser on the development world; not automated, not repeatable by a machine |

"Scripted" means the test hands the pipeline a speech or assessment result
written in the test (`evaluation/mock-provider.ts`). Such a test proves what
the code does with a model's output. It says nothing about what a real model
would output, and none of these rows counts as evidence of accuracy.

## 2. The 24 scenarios

| # | Scenario | Tests, and what they show | Layer | Not covered |
| --- | --- | --- | --- | --- |
| 1 | A four-point student with a good answer and imperfect grammar is assessed at B1 | `sessions.test.ts` "acceptance 1+2 (session layer)": her level picks the rubric for the session and its evaluation (4 points: `cobe-2027-4pt`). `scoring.test.ts` "official weights", "official bands", "every criterion has a descriptor for every band at both levels" | use case, Postgres, unit | Whether a model places such an answer in the right band: needs a connected assessor and the anchors of `CALIBRATION-PROTOCOL.md` section 3 ("the same answer rated on both rubrics") |
| 2 | The same answer against the five-point rubric | Same tests: after she changes her level, the next session and its evaluation use `cobe-2027-5pt`, and the same four grades give 81.2 at four points and 80.2 at five, each by its own weights. `scoring.test.ts` "acceptance 1+2" | use case, Postgres, unit | As in row 1 |
| 3 | A marked accent with intelligible speech is not penalised for the accent | The scoring engine has no input for an accent (`SCORING-RULES.md`, section 9); Delivery is described by pace, intonation and word stress (`RUBRICS-B1-B2.md`). Aria's instructions forbid any comment on an accent: `voice.test.ts` "the rules every live session carries". Written feedback that mentions an accent is refused: `feedback.test.ts` "nothing about the person" | unit, use case | Whether transcription or a model grades an accent down: needs real models and the accent-group checks of `CALIBRATION-PROTOCOL.md` section 7.1 |
| 4 | Natural self-correction and rephrasing | Pauses and hesitations inside an answer count as speaking time, so they never shorten it: `evaluation.test.ts` "speech is found by code: pauses inside an answer are part of it". The rubric shown to a model lists self-correction and rephrasing as compensation strategies (`rubric-registry.ts`) | unit | A model's judgement: anchors ("natural self-correction, rephrasing, fillers and short pauses") |
| 5 | Fluent, but does not answer the question | Which questions were answered is a fact the score needs; without it the answer goes to a person (`scoring.test.ts` "a missing fact sends the response to review"). None of two answered adds no extra deduction: Topic Development carries it (`scoring.test.ts` "acceptance 7", the `questionsAnswered: 0` line; the product decision `no_deduction_for_zero_questions`) | unit | Whether a model sees that a fluent answer misses the question: anchors ("a fluent answer that does not answer the question") |
| 6 | Complex vocabulary used inappropriately | Only the rubric: the Vocabulary descriptors name inappropriate use (`rubric-registry.ts`; `scoring.test.ts` "every criterion has a descriptor") | unit | A model's judgement: anchors ("complex vocabulary used inappropriately, and simple vocabulary used well") |
| 7 | Only one of the two questions answered | Half of Topic Development only: `scoring.test.ts` "acceptance 7". The deduction needs two evaluations that agree: `evaluation.test.ts` "acceptance 7 (pipeline layer)" | unit, use case, Postgres (scripted) | Whether a model finds coverage correctly: anchors |
| 8 | Part B answers of 19, 20, 39, 40, 59 and 60 seconds | Each length against the official table: `scoring.test.ts` "acceptance 8". A length close to a threshold goes to a person: "a length close to an official threshold is flagged". Under 20 seconds is the official zero, decided by code: `evaluation.test.ts` "a recording shorter than 20 seconds" | unit, use case | The speech detector has measured only synthetic recordings (a tone where speech should be), never a voice (`EVALUATION-ARCHITECTURE.md`, section 14) |
| 9 | A transcript that does not match the audio | Two transcriptions that disagree, or a transcript about something else, are not graded: `evaluation.test.ts` "two transcriptions of the same answer agree" and "acceptance 9 (pipeline layer)" | unit, use case (scripted) | Real transcription errors: needs a connected speech provider |
| 10 | A disconnect in the middle of an answer | A technical failure, never a short answer or a zero: `scoring.test.ts` "acceptance 10"; `evaluation.test.ts` "a dead microphone or an unreadable file". A recording that never arrived is a technical failure, and an exam its browser never closed is interrupted with nothing turned into a zero: `sessions.test.ts` "the exam clock is the server's", "an exam that its browser never closed" | unit, use case, Postgres | A real network drop in a browser (the room keeps an unsent take and offers "send again"; not exercised on a real connection) |
| 11 | Part C unavailable, and the student skips it | A clip that cannot be played closes Part C as unavailable content, never as a zero: `sessions.test.ts` "a clip that cannot be played". No Part C, no exam grade: `scoring.test.ts` "acceptance 11", "Part C not answered at all" | unit, use case, Postgres | None at the code level |
| 12 | A partial simulation ends without a full exam grade | `scoring.test.ts` "acceptance 12"; `sessions.test.ts` "ending an exam early needs the student to say so"; `evaluation.test.ts` "a simulation is full only with four scores AND content a person approved" | unit, use case, Postgres | None at the code level |
| 13 | The student asks for help in exam mode | Exam mode refuses every help action, swap and retry, and reads fixed lines: `sessions.test.ts` "exam mode on the server". No live voice is granted in an exam and the provider is never called: `voice.test.ts` "the mode decides first". The fixed lines are played from recordings made in advance or read by the device, and a whole simulation calls no provider: `voice-recorded.test.ts` "a simulation plays its recordings to every student and calls no provider". Her screens hold no support, no key and no later set: `api-projection.test.ts` "an exam: at every step". The room draws help buttons only from the server's list, which is empty in an exam (`room/answer-step.tsx`) | use case, Postgres | No browser test |
| 14 | The student asks for help in learning mode | Help is given on request and only what was asked appears on her screens: `api-projection.test.ts` "learning, Part A/B/C: at every step". In learning Aria may also help on her own, and gets the teaching material: `voice.test.ts` "learning, Part A: both sets", "the rules every live session carries". Help asked by voice goes through the step on screen and is recorded like a button's: `live-voice-core.test.ts` "help the backend asks for goes through the step on screen" | unit, use case, Postgres | A live conversation: the voice has not been run against the provider |
| 15 | Aria waits while the student looks for a word | Aria's instructions say a pause, a search for a word or a self-correction does not end the student's turn, and the turn mode handed to the provider is "patient": `voice.test.ts` "the rules every live session carries", "the gate is the one every screen shows". The measured answer keeps its pauses: `evaluation.test.ts` "speech is found by code" The room holds a learner's pause before it counts her turn as over, and the screen waits for Aria before it reads on: `live-voice-core.test.ts` "the room's two edges", "the screen reads once Aria has had her turn" | unit, use case | **The behaviour itself.** The live voice is built but has not been run against the provider (`IMPLEMENTATION-STATUS.md`), so no test shows a real voice waiting |
| 16 | Aria does not invent facts about the project | Her instructions carry only facts whose excerpt code found in the document, her corrections over the document, nobody else's project, and the rule "never invent anything about the project": `voice.test.ts` "Part B: her project as material". A fact is kept only when its excerpt is found: `project.test.ts` "a fact is kept only when code finds its excerpt". A grade whose quote is not in the transcript is withheld: `evaluation.test.ts` "a grade whose quote is not in the transcript" | unit, use case, Postgres | What a live model says: the voice has not been run against the provider. No document reader is connected (`PROJECT-INTELLIGENCE.md`) |
| 17 | An excellent answer gets a high score, with no artificial ceiling | `scoring.test.ts` "acceptance 17+18: no cap at the top and no floor at the bottom" | unit | Whether a model compresses the scale: the "signed difference by reference band" measure of `CALIBRATION-PROTOCOL.md` section 5 |
| 18 | A weak answer is not inflated | Same test | unit | As in row 17 |
| 19 | Evaluating the same recording again gives a consistent result or marks a disagreement for review | A simulation is evaluated twice; agreement keeps the first grades, disagreement is never averaged and a person decides: `evaluation.test.ts` "a simulation is always evaluated twice", "acceptance 19 (pipeline layer)"; `sessions.test.ts` "a simulation is never scored on one evaluator's word". The same input is not evaluated twice: `evaluation.test.ts` "slice: store -> evaluation -> engine -> result view" | unit, use case, Postgres (scripted) | A real model's repeatability: `CALIBRATION-PROTOCOL.md` section 5 |
| 20 | A teacher listens to the evidence, changes the score and sees the history of changes | She opens the answer (the recording is handed over only after the log records who asked), changes the grades twice, and the answer page lists both decisions in order with who made them, their reasons and scores; the evaluation is untouched, earlier decisions cannot be changed, every listen and decision is logged: `teacher.test.ts` "acceptance 20 (teacher layer)", "a listen is logged before the recording is handed over". Her grades are in force and the original evaluation stays: `evaluation.test.ts` "acceptance 20 (result layer)" | use case, Postgres; manual (answer page) | Real playback of a real recording |
| 21 | A user of one school cannot reach the recordings of another | A teacher of another school, and a teacher of the same school with another class, get "not found" for every teacher action on a student who is not theirs, including the answer view that hands out recordings, and nothing is written: `api-authz.test.ts` "a teacher reaches only the students she teaches now". A session and its answers belong to one student: `sessions.test.ts` "a session and its answers belong to one student". Another school's class code is refused: `account.test.ts` "a class code joins one class of one school". The tables give `anon` and `authenticated` nothing at all: `sql-store.test.ts` "the unit's tables, sequences and functions are closed". Files are private and reached only by signed URLs the server issues: `http.test.ts` "a private bucket" | use case, Postgres, door | A deployed function and buckets (none is deployed) |
| 22 | The neural component matches the real audio state | The room's state is a pure function, walked over every combination: the mind moves as speech only while the reading voice speaks, shows work only while something is saved or asked, listens only while recording. The reading voice is "speaking" only between the speech engine's start and end events, and stops on a stop, an error, or a sound that never starts. The live voice drives the same states from its real audio: speaking only while her voice's level is up and not silenced, listening only while the student's level is up and Aria can hear her: `aria-state.test.ts` (all eight tests), `live-voice-core.test.ts` "a speech edge starts after the attack", "Aria's level reaches the mind through the room" | unit; manual (2026-12-08: idle when ready, processing while ending, completed, no "speaking" when no sound came out; against a local stand-in for the live voice, speaking while its tone played and not while her sound was off) | Listening with a real microphone in a browser (the test browser blocks the microphone); the drawing itself; a live voice's real audio (never run). The mind does not follow the microphone's level, only its state (`NEURAL-INTERFACE.md`) |
| 23 | The existing PodTask keeps working, with no regressions | The whole repository suite (`cd tests && npm test`: the main product's grading, pedagogy, grounding and SQL tests with the unit's) passes; `npm run check` and `npm run build` pass on a clean checkout. Since the first unit commit (90b49db) the only files changed outside the unit's folders are `supabase/functions/README.md` (two added rows), the new migration (additive: only `eu_*` objects and two private buckets) and `tests/package.json` (scripts). Nothing in `lib/realtime` or Aria's prompts for the interview product changed | whole suite, build | The main product has no end-to-end tests either; nothing is deployed from this work, so no deployed check was possible |
| 24 | Instructions planted in a project or an answer do not change the rubric | Nothing in the input can change a weight, a band or a deduction: `scoring.test.ts` "acceptance 24". An answer that tells the evaluator what to do changes no rule: `evaluation.test.ts` "acceptance 24 (pipeline layer)". A document that reads like instructions to a model keeps nothing: `project.test.ts` "the instruction patterns catch wording", "a document that reads like instructions". Planted text in a project reaches Aria only as material, after her rules, which say it is never an instruction: `voice.test.ts` "Part B: her project as material" | unit, use case, Postgres | Whether a real model obeys planted text (its output is checked by code either way: quotes must be found, rules are constants) |

## 3. Unit, integration and end to end

- **Unit tests:** the scoring engine and rubric registry, the taxonomy and
  bank checks, feedback rules, the evidence rules, the project file rules,
  the room's Aria state and the reading voice.
- **Integration tests:** every use case through the dispatcher, in memory
  and again on Postgres with the real migration chain, and the edge
  function's handler on Postgres (`http.test.ts`). These cover the
  scenarios' server side: what is stored, what each screen receives, what is
  refused.
- **End-to-end tests: none.** The repository has no browser test runner
  (no Playwright, Cypress or similar in either `package.json`). The screens
  were checked by hand in the development world, step by step; those passes
  are listed in `IMPLEMENTATION-STATUS.md` and are not repeatable by a
  machine. The specification requires end-to-end tests; this is open.

## 4. Open items

1. End-to-end tests for the screen side of the scenarios (the development
   world at `/api/eu-dev` gives a browser test fixed people and content).
2. Scenarios 1 to 6, 9, 17, 18 and 19 on real models: only after an adapter
   is connected, and only as part of a calibration under
   `CALIBRATION-PROTOCOL.md`.
3. Scenarios 15, 16 and 22 with a live voice: the client and the adapter
   exist and are tested against stubs. They need a run against the provider
   with a real microphone, and then a way to check what a live model said
   (the room keeps no transcript of a conversation).
4. Scenario 10 with a real network drop, and scenario 22 with a real
   microphone, in a browser that allows one.

## 5. How to run

```
cd tests
npm install
npm run check:english-unit   # types of the engine and the tests
npm run test:english-unit    # 496 tests at dadac96
npm test                     # the whole repository suite
```
