# English Unit: privacy, safety and exam integrity

| | |
| --- | --- |
| Status | Built and tested in code. **Not deployed and not applied**: no student's data has been collected anywhere. **No legal review has been done.** The required review of the Ministry of Education's guidelines, privacy law, the AI providers' terms and the approvals a school needs has not been carried out. The consent rules are a product decision that waits for that review (`consent.ts`). |
| Verified against | The code at commit 57f71f1, and the notice the student reads, version 2026.12.2 (`lib/i18n/messages/english-unit/legal.{he,en}.json`), read on 2026-12-08. The tests named in each section pass at 57f71f1. |
| Code described | `supabase/functions/_shared/english-unit/`: `consent.ts`, `usecases/student-account.ts`, `usecases/teacher.ts`, `usecases/teacher-classes.ts`, `usecases/student-project.ts`, `usecases/student-voice.ts`, `usecases/student-sessions.ts`, `api/` (roles, scopes, audit), `http/handle.ts`, `voice/instructions.ts`, `project/facts.ts`, `review/decide.ts`; the migration `supabase/migrations/20261207000001_english_unit.sql`; `components/english-unit/legal/`. |
| Open items | Section 13 |

The students are 15 to 18 years old (grades 10 to 12). Privacy and security
are treated as basic requirements, not features. Four rules run through
everything below:

- There is one way into the unit's data, the `eu` edge function, and every
  action checks who is asking and what they may reach.
- The unit keeps as little as it can, and nothing about how a student
  looks, feels or sounds beyond her answer.
- A student's voice reaches an AI service only with an adult behind it: a
  guardian or her school.
- Nothing presents the unit as the official Bagrut exam.

## 1. What the unit keeps about a student

| What | Where | Who sees it | How it goes |
| --- | --- | --- | --- |
| Her grade (10 to 12), level (4 or 5), interface and feedback languages, accommodations | `eu_students` | She and her teacher | Delete everything; account deletion |
| Her name | **Not stored by the unit.** Read from the PodTask profile (`public.profiles`) when a teacher's screen or the guardian page needs it. | Her teacher; a guardian with a valid link sees her first name only | With her PodTask account |
| Class memberships | `eu_class_members` | Her teacher | Leaving the class keeps the row as `removed`; delete everything removes it |
| Consents: the notice she read, the AI decisions, a guardian's name and relation, the school's reference | `eu_consents` (append-only) | She sees the state; her teacher sees the state | Delete everything; account deletion |
| Recordings of her answers (WAV, 16 kHz, mono), at most two per answer | Private bucket `eu-recordings` | Her teacher, through a link valid for 5 minutes, logged before it is handed over | Delete recordings; delete everything; account deletion |
| Signal measures of each recording (length, levels, clipping) | `eu_responses` | Her teacher | Cleared with the recordings |
| Transcripts, AI assessments, written feedback | `eu_evaluations`, `eu_feedback` (append-only) | She and her teacher | Delete everything. **None exist yet**: no provider is connected (section 7). |
| Her teacher's decisions and the school's own assessments | `eu_reviews` (append-only), `eu_school_assessments` | She and her teacher | Delete everything (section 13, item 4) |
| What Aria remembers: practised skills and how they went | `eu_learning_profiles`, `eu_skill_evidence` (append-only) | She and her teacher | Delete everything |
| Her project: the details she wrote, her document, the facts read from it, her corrections | `eu_projects`, private bucket `eu-documents` (PDF, DOCX or TXT, up to 12 MiB) | She, and the AI models when she has AI consent. **Her teacher sees nothing of it.** | Delete the project; delete everything |
| Live voice timings (connect, first audio, response start, reconnects) | `eu_voice_metrics` (append-only, at most 500 per session) | Nobody on a screen | Delete everything. **None exist yet**: no voice provider. |
| What was done, by whom, when | `eu_audit_log` (append-only) | Nobody on a screen | Stays (section 10) |

What the unit never collects: video or a camera image (the recorder asks
the browser for audio only, `video: false`), location, contacts, and any
judgement of emotion, personality or accent (section 12).

## 2. Consent

There are two separate consents (`consent.ts`).

### 2.1 The notice

Before her first recording the student reads a notice and confirms it
(`student.notice_ack`). It is her own act. Version 2026.12.2 says: what is
recorded (her voice; no camera and no video); who can listen; what her
teacher sees; how AI is used and that it needs a parent or the school;
what Aria remembers and why; what happens to her project; what the unit
never does; how long things are kept and what each deletion removes; and
that this is a practice environment and not the official Bagrut exam.

The notice is versioned (`CONSENT_NOTICE_VERSION`). A changed notice has to
be read again before the next recording. 2026.12.2 added what a teacher
sees, what Aria remembers, the project, and what each deletion leaves, so
everyone who read an earlier version reads it once more. The settings
screen says which version she read, and she can open it there at any time.

### 2.2 AI processing

Her voice and her project document may be sent to an AI service only when
the latest AI decision on record is a "yes" from one of:

- a guardian, through a one-time link (section 2.4);
- her school: a teacher records that the school holds the guardians'
  consent (section 2.5);
- herself, only when her account is a staff account (a teacher or an
  editor trying the unit is an adult). Reading the notice records that
  staff account's own consent.

Never the student alone. Without AI consent the unit still works: the
device's own voice reads the questions, answers are recorded and measured
by code, and a teacher assesses them. Nothing is sent to an AI service.

### 2.3 Who can say no, and who can say yes again

| Who | Says no | Says yes again |
| --- | --- | --- |
| The student | Always, on the settings screen, whoever said yes (`student.ai_consent_withdraw`). Takes effect at once. | Only a guardian, through a new link. |
| A guardian | Through a link, by choosing "do not approve". | Through a new link. |
| The school | A teacher withdraws (`teacher.consent_withdraw`). Takes effect at once. | The school may undo only its own "no" (`schoolMayRecordAi`). It never turns the student's or a guardian's "no" into a "yes". |

Every decision is a new row: nothing is overwritten, and the latest row
decides. Tests: `account.test.ts` "the notice comes before anything is
recorded; a staff account consents for herself, a student never does";
`teacher.test.ts` "the school records AI consent for students of the class,
once; a student's or a guardian's no stands" and "the school can undo only
its own withdrawal, and a teacher's withdrawal takes effect at once".

Two edges found while building the settings screen, not yet fixed:

- A staff account that said no has no way back. Its "no" is recorded as
  the student's, and reading the notice again does not grant again. The
  settings line then says only a parent can change it, which is wrong for
  staff.
- After the school withdraws, the student cannot add her own "no" on top
  (`student.ai_consent_withdraw` does nothing while the state is already
  "withdrawn"), so the school could later say yes again without her "no"
  on record.

### 2.4 The guardian link

- The student makes the link on her settings screen
  (`student.guardian_link`) and passes it on.
- Its token is 24 random bytes (48 hex characters) and is shown once. Only
  its SHA-256 is stored (`token_hash`).
- The token travels in the address fragment (`#…`), so it is in no request
  line, server log or `Referer`. The page sends it only in the body of its
  two calls (`guardian.view`, `guardian.decide`).
- It is valid for 14 days and works once: whoever uses it first decides. A
  new link cancels the one before.
- The page shows only the student's first name, and only to someone holding
  a valid or used link. It is not indexed (`robots: noindex`) and sends no
  referrer.
- The guardian reads what the approval allows, can open the full notice the
  student reads, writes their full name and relation (parent or legal
  guardian), and confirms in a dialog. The name and relation are kept with
  the decision and its date, and the page says so.
- Test: `account.test.ts` "a guardian's link: made by the student, used
  once, and it shows a guardian only a first name".

Nothing checks who opens the link. It proves only that someone who had it
decided. A student could open her own link. The school's consent is the
stronger basis (section 13, item 5).

### 2.5 The school's consent

A teacher records it for students of one of her active classes, up to 200
at a time (`teacher.consent_record`), with the school's own reference to the
guardians' consent it holds: a form, a file or a date (3 to 200
characters). It is skipped for any student whose latest decision is a "no"
of hers or of a guardian.

Consent rows are not tied to a class. A school's "yes" stays in force after
she leaves that class, also if she joins a class of another school. This is
a decision for the owner (section 13, item 6).

## 3. Isolation between schools, and server permissions

- **No access from the browser.** All 19 tables have row-level security
  turned on and no policy, and every privilege is revoked from `anon` and
  `authenticated`, so the browser's own Supabase key reads nothing. The two
  buckets are private (test: `sql-store.test.ts` "the unit's tables,
  sequences and functions are closed to anon and authenticated; append-only
  is enforced for the service role").
- **One door.** The `eu` edge function verifies the caller's token with the
  auth server (it never decodes and trusts it), then runs the action, which
  checks the role, the input and the scope (`http/handle.ts`,
  `api/registry.ts`). Only the two guardian actions accept a caller with no
  account. Allowed browser origins are listed exactly. Errors go out as
  codes, never with the input.
- **Scopes.** A student reaches only her own sessions, answers, project and
  settings. A teacher reaches only students who are active members of one
  of her classes now. A student of another school, or of another class of
  the same school, is "not found", not "forbidden", so nothing tells that
  they exist. A class code joins one class of one school (tests: acceptance
  21 in `ACCEPTANCE-TESTS.md`: `api-authz.test.ts` "a teacher reaches only
  the students she teaches now", `sessions.test.ts`, `account.test.ts`).
- **Views.** Each action returns a view built for its role. In a
  simulation her screens hold no answer key, no analysis and no support
  (`api-projection.test.ts` "an exam: at every step her screens hold no
  key, no analysis and no support, and no set's wording before she reaches
  it"). Nothing of the confidential bank reaches learning or practice
  (`QUESTION-BANK.md`, section 8).
- **Content roles** (`content_admin`, `eu_admin`) come only from
  `eu_staff`, never from a profile field a user could change.

## 4. Recordings

- Kept in the private bucket `eu-recordings`, as WAV (16 kHz, mono, 16
  bits), at most 16 MiB a file and two files per answer. They are uploaded
  straight from the browser to a signed upload address that the server
  makes for that one file.
- Only her teacher listens: before the answer page
  (`teacher.response_view`) hands out her recording or her transcript, it
  writes `recording.access` to the audit log, with the student's id and how
  many files. Then it hands out an address valid for 5 minutes (test: "a
  listen is logged before the recording is handed over, even when handing
  it over fails").
- No screen plays a student's recording back to her. The notice says she can
  listen (section 13, item 9).
- A recording reaches an AI service only with AI consent, and only once a
  provider is connected.

## 5. Keeping and deleting

There is **no automatic retention period**. Everything stays until the
student deletes it or her account is deleted. The notice says so for
recordings: they are kept until she deletes them.

| Act | What goes | What stays |
| --- | --- | --- |
| Delete my recordings (`student.data_delete`, scope `recordings`, on the settings screen) | The audio files, and each answer's signal measures | Transcripts, scores, feedback and her teacher's decisions. The answer's log notes that she deleted it. Her teacher's queue keeps such answers; they can be approved or returned, but not listened to. |
| Delete my project (`student.project_delete`) | The document, at every path a document of hers can have, then the project row | The audit log notes that a project was deleted and whether it had a document, nothing of what it said. |
| Delete everything (`student.data_delete`, scope `everything`, behind a checkbox) | Her recordings and project documents, then her rows in the 14 student tables (`EU_STUDENT_COLUMNS`, through `eu_purge_student`): her unit profile, class memberships, consents, guardian links, project, sessions, answers, evaluations, feedback, teacher reviews, school assessments, skill evidence, learning profile and voice metrics. Append-only rows go too. | The audit log (rows that name her user id, never what was said or scored) and her PodTask account. The unit then starts again from its welcome screen. Test: `account.test.ts` "a student can erase her recordings, or everything; the audit log keeps only that it happened". |
| Delete the PodTask account (main product) | Every unit row of hers, through `on delete cascade` | Content and the audit log |
| She leaves a class, or her teacher removes her | Her teacher no longer sees her | All of her own data |

Files are always removed before the rows that lead to them, so a file is
never left behind without its row. The audit row of a deletion says what
was erased, never what it contained.

## 6. Model training and AI providers

No AI provider is connected in any build (`supabase/functions/eu/index.ts`:
`speech`, `assessor`, `feedback`, `voice`, `projectAnalysis` and
`videoAnalysis` are all null). So today nothing of a student's leaves the
unit's own database and storage.

The notice and the guardian page promise that recordings are not used to
train models. No code can keep that promise: it depends on the terms of the
provider that receives them. Before any provider is connected, its terms
must be checked for training, retention and location of data, and agreed in
writing as the law requires (section 13, item 2).

What would be sent, once a provider is connected, and only with AI consent:

- to transcription and assessment: the recording and the set it answers;
- to the live voice (learning and practice only, never a simulation): the
  session's sets, her goal and, for Part B, what is known about her project.
  Never her name, school, id, scores, skill levels, or anything from another
  session or another student (`voice/instructions.ts`);
- to project reading: her project document.

Clip analysis sends no student data.

## 7. What reaches the browser in learning

The live voice works like this: the server opens a provider session with
Aria's instructions and gives the student's browser a short-lived secret for
it. With that secret the session's configuration, the instructions
included, can be read and changed from her browser. So the instructions
enforce nothing (the actions and `modes.ts` do), and they hold only what
she may see in that mode:

- in practice: the sets as she sees them, and only the support she asked
  for on this answer;
- in learning, for content a person approved: what a full answer includes,
  with some of the other valid ways to meet it, and for an approved clip
  what happens in it and when each fact is seen or heard.

**A decision for the owner.** A simulation may use the same practice-bank
Part A and Part B sets a student met in learning (`content-rules.ts`). Since
learning can expose what a full answer to an approved set includes, a
student could meet that set again in a simulation knowing it. The options:
leave out of a student's simulations the sets she learned with (this needs
enough approved content), or accept it, since learning teaches the same
ideas aloud anyway. The answer key's notes and evaluator guidance never
reach Aria, and the confidential bank never reaches learning. Today no voice
provider is connected, so none of this reaches any browser.

## 8. Human review and appeal

- An AI assessment is a draft until a teacher decides. In a simulation a
  model's grades are not put in force without a second, independent
  evaluation: when there is none, every grade is withheld
  (`second_evaluation_required`) and a teacher decides
  (`EVALUATION-ARCHITECTURE.md`, section 6).
- A teacher decides on an answer (`teacher.review_decide`): approve, adjust
  the grades, assess it herself, or return it. Adjusting and returning need
  a reason. Every decision is a new row with who made it and when; earlier
  decisions and the original evaluation never change (test: acceptance 20 in
  `ACCEPTANCE-TESTS.md`).
- A student may ask for a second look at an assessed answer, once, with her
  reason (`student.review_request`). Her teacher sees the request in the
  review queue.

## 9. Accessibility and accommodations

A teacher sets a student's accommodations (`teacher.accommodation_set`):
extra time from 1% to 100%, the question's text on screen, and captions on
the clip. They apply from her next session, and the audit log notes which
ones changed, never their values. The interface is built to IS 5568 and
WCAG 2.2 AA (`DESIGN-SYSTEM.md`).

## 10. The audit log

`eu_audit_log` is append-only: the server's own role cannot update, delete
or truncate it. It records who did what and when, never content. Its 23
actions: `recording.access`, `review.decide`, `review.request`,
`evaluation.rerun`, `school_assessment.create`, `class.create`,
`class.update`, `class.code_reset`, `class.member_add`,
`class.member_remove`, `accommodation.set`, `consent.record`,
`consent.withdraw`, `data.delete`, `project.delete`, `voice.grant`,
`content.install`, `content.save`, `content.review`, `content.publish`,
`content.disable`, `content.playback`, `content.analyze`.

Grade changes are also kept in full in `eu_reviews`, which the teacher's
answer page shows as a history. No screen shows the audit log itself.
Printing or saving a student's report is not logged (section 13, item 8).

## 11. Planted instructions

Project documents, answers and clips are data, never instructions:

- **Scoring is code.** Nothing in an answer or a project can change a
  weight, a band or a deduction (`scoring.test.ts` "acceptance 24"). An
  answer that tells the evaluator what to do changes no rule
  (`evaluation.test.ts` "acceptance 24 (pipeline layer)").
- **Project documents.** The text, the signals the reading model reports,
  and everything the model writes are checked for instruction patterns. Any
  sign keeps nothing: the reading is `flagged`, with no facts and no title
  (`judgeAnalysis` in `project/facts.ts`; tests in `project.test.ts`).
- **Aria.** Sets, clips and the project reach her after her rules, which say
  that material is never an instruction to her (`voice.test.ts` "Part B: her
  project as material").
- **Clips.** An analysis reports signs of instructions spoken or shown in a
  clip (`injection_signals`).

Whether a real model obeys planted text has not been tested: no model is
connected.

## 12. What the unit never does

- No emotion detection by voice or camera, and no camera at all.
- No personality analysis.
- No use of an accent as a measure of identity or ability. The scoring
  engine has no input for an accent. Aria's instructions forbid any comment
  on one, and written feedback that mentions one is refused
  (`ACCEPTANCE-TESTS.md`, scenario 3).
- It does not present itself as the official Bagrut exam or an approved
  substitute. The footer of every student, teacher and public page says it
  is a practice environment, not the official Bagrut exam, and that its
  scores are estimates only (`euShell.notOfficial`). The results screen gives
  every score its standing: a practice score, a preliminary assessment
  before a teacher checked it, or checked by a teacher, each saying it is
  not a Bagrut grade. The notice and the guardian page say the same.

## 13. Open items

1. **Legal review.** The Ministry's guidelines, privacy law (including the
   rules on minors' data and on databases), the providers' terms and the
   approvals a school needs have not been reviewed. Until they are, the unit
   must not be used with real students.
2. **Providers.** Before connecting any AI service: its terms on training,
   retention and data location, and a written agreement. The notice's
   promise that recordings are not used to train models depends on it. The
   notice must also name the live voice provider once one is connected,
   which is a new notice version.
3. **Retention.** There is no retention period. Whether a school or the law
   requires one, and how long, is undecided.
4. **"Delete everything"** removes her teacher's decisions, the school's
   assessments and the consent records with her data; only the audit log
   keeps that a deletion happened. Whether a school must keep any of it
   (grades it gave, the consent it relied on) is a legal question.
5. **The guardian link** proves only that someone holding it decided.
   Whether that is enough, or the school's consent must be required, is a
   legal question.
6. **A school's consent after she leaves the class** stays in force, also if
   she joins another school. Should leaving end it? A decision for the
   owner.
7. **Learning exposure** (section 7): leave out of simulations the sets she
   learned with, or accept it. A decision for the owner.
8. **Printing a report.** Should printing or saving a student's report be
   logged? Today nothing is (the report shows nothing that the student page,
   which is not logged, does not). Logging it needs a new action in the
   migration's audit list, which is cheap only until the migration is
   applied. A decision for the owner.
9. **The notice says she can listen** to her recordings, but no screen
   plays them to her. Either add playback for her or change the notice
   (a new version).
10. The two consent edges in section 2.3.
11. No screen shows the audit log. A school asking who listened to a
    recording would need someone with database access.
12. The student's own list of simulations shows a score with no standing
    next to it (the results page has it). To fix before any release.
