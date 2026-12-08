# The teacher's side: what she sees, what she changes

The server side of the teacher dashboard. Code, under
`supabase/functions/_shared/english-unit/`:

- `usecases/teacher.ts`: classes and join codes, the school's consent, the
  review queue, one answer, decisions and new runs.
- `usecases/teacher-classes.ts`: her home, a class, her students' activity,
  one student, one session; renaming, archiving and restoring a class,
  removing a student, accommodations, the school's own assessment.
- `usecases/teacher-report.ts`: the Hebrew report on one student, and the
  list of students she can make one on.
- `views/teacher.ts`: a student's row and the class's picture.
- `views/shared.ts`: the definitions that the student's screens and the
  teacher's both count by.
- `api/scope.ts`: who a teacher reaches.

Tests: `tests/english-unit/teacher.test.ts`, `teacher-classes.test.ts`,
`teacher-report.test.ts` and `api-authz.test.ts` (every action, every role,
strangers). They run in memory and on Postgres.

## Who she reaches

- **A class she opened**, in any status.
- **A student she teaches now**: an active member of one of her active
  classes, at that class's school. Her place ends when she is removed, when
  the class is archived, or when she moves to another school.
- **A student in two of her classes** is counted once, in the older class.
- **Anyone else's row** is answered exactly like a row that does not exist
  (`not_found`), so ids cannot be probed. The authorization test checks
  every action's roles, and calls each action that names a row as a teacher
  of another class at the same school and as a teacher at another school.
  It calls them again after the student left the class and after the class
  was archived.
- **An archived class** teaches nobody. Its screen names no student, its
  activity list is empty, and nothing can be done to a student through it.
  She can still rename it or restore it.

## The screens

| Action | What it shows |
| --- | --- |
| `teacher.home` | Every class of hers, archived ones too, each with its number of students and of answers waiting for review; the total waiting; whether she belongs to a school (she needs one to open a class). |
| `teacher.class_view` | The class, a row for each student, how many students practised, how many answers wait for review, and the class's picture skill by skill (below). |
| `teacher.activity_view` | Her students' latest sessions, newest first. It can be narrowed to one class and to practice or simulations. Each row carries the summary the student's own history shows, plus her name and class. |
| `teacher.student_view` | One student: her row, the goal of her next practice, every skill with its level, her history (up to 100 sessions), and the school's assessments of her sessions. |
| `teacher.session_view` | One session: its result as the student's results page computes it (none for a learning session), the status of each answer, the school's assessments of it, and whether one can be added. |
| `teacher.student_report` | One student's Hebrew report, to print or save as a PDF (below). |
| `teacher.report_index` | The classes she teaches now, each with its students by name, for the list of reports. An archived class and a student who left are not in it. |
| `teacher.review_queue` | The answers waiting for a teacher and why (`review/queue.ts`), up to 200, newest first. |
| `teacher.response_view` | One answer with everything it rests on: the set, the clip, the recordings (short-lived signed links), the evaluation with its transcript and evidence, the rubric, the result in force, the reviews, and her request for a review if she made one. The access is written to the audit log before anything is handed over. |

A student's row holds:

- her name, unit level and the day she joined the class;
- her last activity;
- her practice sessions, the simulations she took, and her answers waiting
  for review;
- whether AI processing is allowed for her, and on what basis;
- her extra time, and whether the question is also shown to her as text.

## What the lists count

These definitions live once, in `views/shared.ts`. The student's screens and
the teacher's use the same ones, so they never disagree about the same
student.

- **History**: a session that ended, in which at least one answer was
  submitted. An answer still being recorded does not count. An abandoned
  session with nothing submitted appears in no list.
- **A practice session**: one part or one skill, in any mode, learning
  included. An intro is a first meeting and appears in no list. Simulations
  are counted separately.
- **A simulation taken**: one that was completed, or cut short by the clock
  or a lost connection. A simulation still running is not counted.
- **Last activity**: the latest time she opened, began or ended a session,
  or submitted an answer.
- **The goal**: the learning profile's goal for her next practice. It is
  absent when it names a skill the unit no longer has.
- **A skill's level**: building, steady or strong, from the learning
  profile's evidence. There is none until the evidence is enough
  (`memory/profile.ts`).

A session's result, and what it stands as, come from the same code as the
student's results page (`results.ts`):

- "practice score" for practice;
- "preliminary assessment" for a simulation;
- "teacher reviewed" only once a teacher has decided on every answer.

A screen must show this label as it is. An automatic assessment is a draft
until a teacher approves it.

## An exam whose time ran out

Sometimes an exam's time runs out while no screen is open. Whichever screen
reads that exam first closes it (`settleSessions`), and a teacher's screen
counts too. The exam ends as interrupted, keeping what was submitted.

So a teacher never sees a simulation as running after its time is over, and
her screens and the student's show the same status. This also means that
opening a teacher's screen can write to the database.

## The class's picture

For each learner skill, the screen counts how many of the class's students
the evidence shows as building, steady or strong, and how many it says
nothing about yet. It shows counts only: never a mean, and never a guess.

A skill is named a gap of the class when:

- at least 2 students are still building it, and
- they are at least a third of the students whose evidence names a level
  for it.

Students with no level count neither way. At most 3 gaps are named, the
widest first; skills with as many students keep the order of the skill list.
These numbers (`CLASS_SNAPSHOT_RULES`) are our product decision, not a
Ministry rule.

## The Hebrew report

A teacher can export an organised report on a student, in Hebrew. The page
`/englishunit/teacher/students/<id>/report` shows `teacher.student_report`
in Hebrew, right to left, whatever language the interface is in. Her browser
prints it or saves it as a PDF; the server makes no file.

What it holds, read through the same code as the student and session views:

- who made it and when; the student's name, unit level and class;
- the goal of her next practice, and every skill with its level;
- her history, newest first, up to 100 sessions, with a line when older ones
  were left out. Each session has its result and what that result stands
  as. Each answer has its score in force, where the score comes from (the
  system's draft, approved by a teacher, or a teacher's grades), the four
  criteria's grades, and any deductions or zero conditions;
- the school's own assessments, under a heading of their own and never as a
  COBE score.

A learning session is listed with no score, and a practice has no total. An
automatic score is marked as a draft until a teacher decides on it, as on
every other screen.

What it never holds: recordings, transcripts, quotes from her answers, the
wording of the questions, the assessor's reasoning, the answer key, a
teacher's reasons, her review requests, her project and her feedback. The
test of the teacher's screens (below) checks the report with the others, and
`teacher-report.test.ts` also looks in it for her answer's words, the
evidence quotes, the assessor's reasoning, teachers' reasons, the questions,
the answer key and where her recordings are kept.

Opening a report writes no row to the audit log, like the student and
session views. The log records the opening of what holds her recordings,
transcripts and words (`teacher.response_view`), and a report holds none of
them.

## What she changes

| Action | What it does | Audit row |
| --- | --- | --- |
| `teacher.class_create` | Opens a class at her school with a join code. The code is shown once; only its hash is stored. | `class.create` |
| `teacher.class_code_reset` | Makes a new code. The old one stops working. | `class.code_reset` |
| `teacher.class_update` | Renames a class, archives it or restores it. Archiving retires its join code: a restored class has no code until she makes a new one. | `class.update`: which fields changed and the status before and after, never the name |
| `teacher.member_remove` | Ends a student's place in an active class. Her data stays hers, and she can join again with the class's code. | `class.member_remove`: the student's id |
| `teacher.accommodation_set` | Records extra time (a whole percentage from 1 to 100, or none), whether the question is also shown as text, and whether a Part C clip's own captions may be turned on in a simulation. | `accommodation.set`: which ones changed, never their values |
| `teacher.consent_record`, `teacher.consent_withdraw` | The school's consent to AI processing, for named students of a class. | `consent.record`, `consent.withdraw` |
| `teacher.review_decide` | A decision on an evaluation (below). | `review.decide`: the decision and which evaluation, never a grade |
| `teacher.evaluation_rerun` | A new run of the automatic assessment. | `evaluation.rerun` |
| `teacher.school_assessment_create` | The school's own assessment of a session (below). | `school_assessment.create`: which assessment of which session, never its score |

A call that changes nothing writes nothing and logs nothing: the same name,
the same accommodations, or the same assessment sent twice.

A change made on a stale screen is refused and writes nothing. If someone
changed the class or the student's accommodations after the screen read
them, the server answers `class_changed` or `student_changed`.

### Accommodations

- **Extra time must always be sent.** A call that leaves it out is refused,
  so a form that forgot the field can never take a student's extra time
  away. To remove extra time, send null. Leaving out the question-text or
  the clip-captions setting keeps it as it was.
- **A clip's captions are a product accommodation.** In practice and
  learning the student may turn a clip's own captions on; in a simulation
  they stay off unless her teacher set `clip_captions`. It is not a Ministry
  accommodation: nothing in the sources lists captions for the COBE.
- **They apply from her next session.** A session keeps the time limit it
  started with.
- **The 1 to 100 bound only catches typing mistakes.** The real limits come
  from the school: the usual accommodation is 25%, approved by the school's
  committee, and anything more needs the exceptions committee
  (`RESEARCH-2026-12-07.md`, 1c).

### A score changes only through a decision

A review never changes an evaluation. It is a new row next to it, and rows
are only added, so the system's original score is always kept. The teacher
gives grades for the four criteria and the facts; she never gives the score
itself, and the input has no place for weights. The engine computes the
number from the same rubric version, with the official weights and
deductions.

An adjustment and a return need a reason of at least 10 characters. A
decision made on a screen whose evaluation has since been replaced is
refused (`evaluation_changed`).

### The school's own assessment

A school may also assess an answer on its own scale, provided the result is
never presented as a COBE score. `eu_school_assessments` keeps it apart:

- **What it holds:** a title, a score out of a maximum she chooses (1 to
  1000), and an optional comment of up to 1000 characters. It has no
  weights, criteria or bands. It is not the rubric, and nothing in the unit
  turns it into one.
- **When:** only for an assessed session that has ended. A learning session
  is never scored, not even on the school's own scale.
- **What it changes:** nothing else. Not the session's result, not what the
  result stands as, not the learning profile. The student never sees it.
- **Double clicks:** the same assessment sent twice is recorded once.
- **The database enforces the same bounds:** the migration's check
  constraints match the code, so both stores refuse the same rows.

## Never on a teacher's screen

- Her project: its document, facts, details, corrections, or whether an
  analysis was flagged. A flag concerns a file, never her
  (`PROJECT-INTELLIGENCE.md`).
- Her feedback: the strengths, focuses, example and next action written for
  her.
- Any transcript, recording or typed text of hers, including the words of a
  review request, in the lists and in the class, activity, student and
  session views. Those appear only in `teacher.response_view`, which writes
  the access to the audit log first.
- Any conclusion about cheating, emotion or personality. The unit computes
  none, so no screen can show one.

A test plants a marker in each of these: a guardian's name in the consent
evidence, a project's title and topic, a flagged analysis, a transcript, a
feedback row and a review request. It then opens the home, class, activity
and student views, the session view of a practice and of a simulation, and
her report. It checks that none of them carries a marker, a field of these
by name, or the word "flagged", and that opening them adds no access row to
the audit log.

## Reads and limits

Every screen reads in a fixed number of queries, however large the class or
the history. The tests count the reads with 2 students and with 6 (and with
1 session and 5) and require the same number.

The limits (`TEACHER_LIST_LIMITS`, product decisions):

- the activity list shows 60 rows, chosen from the latest 120 sessions of
  each kind;
- a student's history shows 100 sessions, on her page and in her report;
- the review queue shows 200 answers.

## What the student is told

The privacy notice (version 2026.12.2, items "listen" and "teacher") tells
her that her class's teacher can listen to her recordings, that every
listen is logged, and that the teacher sees when she practised, her scores
and feedback, what she said (when there is a transcript), the help she
used, her requests for a second look, the goal of her next practice, her
skills overview and a report that can be printed; and that none of it is
seen once she leaves the class.

## Not built yet

- A report on a whole class.

## Open questions

- Nothing records which approval an accommodation rests on.
- A school assessment cannot be corrected or withdrawn yet.
- It does not name its author, and a student's new teacher sees the
  assessments of a former one.
- Should printing a report be recorded? Today nothing is, because a report
  holds nothing whose opening the log records. Recording it would need a new
  action in the migration's list of audit actions.
- The report does not name the school.
