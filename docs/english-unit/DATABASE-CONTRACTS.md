# English Unit: database contracts

| | |
| --- | --- |
| Status | Written and tested on Postgres (`pglite`, built from the whole migration chain). **Applied to the production project on 2026-12-15** with the owner's approval (migration `english_unit`, through the Supabase MCP), and the `eu` edge function deployed (section 8). The only Supabase project is the production one that podtask.org uses; any further change to these tables needs the owner's explicit approval (`CLAUDE.md`). |
| Verified against | `supabase/migrations/20261207000001_english_unit.sql` at commit dadac96, by reading it and by `tests/english-unit/sql-store.test.ts` (13 tests) and `on-postgres.test.ts` (176 tests: the engine suites again on Postgres), all passing on 2026-12-09 |
| Code described | The migration; `supabase/functions/_shared/english-unit/` `tables.ts` (row types), `sql-schema.ts` (the column map), `store.ts` (the store contract), `memory-store.ts` and `sql-store.ts` (its two implementations), `http/` (the edge function's Postgres and storage adapters), `supabase/functions/eu/index.ts` |
| Open items | Section 9 |

## 1. What the migration adds

Purely additive. It creates:

- 21 tables, all named `eu_*`, in `public` (section 3);
- 10 unique indexes and 28 ordinary indexes on them;
- one function, `eu_purge_student` (section 4);
- two private storage buckets, `eu-recordings` and `eu-documents`
  (section 6).

It changes no existing table, function, policy or default privilege. Since
the first unit commit (90b49db) no file of the main product's database or
code changed (`ACCEPTANCE-TESTS.md`, scenario 23).

## 2. One door, and nothing for the browser

The `eu` edge function is the only way in. It checks the user's token
(`auth.getUser`), then runs the action's use case, which decides who may
read or do what. Every statement runs as `service_role`, in its own short
transaction with an 8 second timeout (`http/pg-executor.ts`).

So every `eu_*` table has row level security on, **no policies**, and no
privileges for `anon` or `authenticated`: a browser holding the public key
reads nothing. Policies letting a student read "her own rows" are absent on
purpose: they would bypass what the views withhold (results not yet
visible, answer keys, the confidential bank, review flags). Test:
`sql-store.test.ts` "the unit's tables, sequences and functions are closed to
anon and authenticated".

**School isolation is enforced in the use cases**, not in the database: each
action's `scope` resolves the row through the caller (`ownResponse`,
`teacherResponse` and their kin in `usecases/`), and anything outside it is
answered exactly like a row that does not exist. Tests:
`api-authz.test.ts` (every teacher action, a teacher of another school and
one of another class) and `sessions.test.ts` "a session and its answers
belong to one student", in memory and on Postgres.

## 3. The tables

"Append-only" means the store refuses updates and deletes, and so does the
database: `service_role` has no `update`, `delete` or `truncate` on these
tables (the function runs as `service_role`, never as the owner).

| Table | Holds | Append-only | Unique rule |
| --- | --- | --- | --- |
| `eu_students` | A student's unit profile: level (4 or 5), grade, interface and feedback language, accommodations (set by a teacher), onboarding time | | key `user_id` |
| `eu_classes` | A teacher's class: name, level, school, the hash of its join code, active or archived | | `join_code_hash` when set |
| `eu_class_members` | Who is in which class, and since when; a removed member keeps the row | | one active row per class and student |
| `eu_staff` | Content roles (`content_admin`, `eu_admin`), granted by the service role only | | key `user_id` |
| `eu_consents` | The notice read, AI consent and its withdrawal, each with its basis (student, guardian, school); the latest row per student and scope decides | yes | |
| `eu_guardian_links` | The one-time link a student gives a guardian: only its hash, expiry and use | | `token_hash` |
| `eu_projects` | Her Part B project: her details, the stored document's path, the analysis and its facts, her corrections | | one per student |
| `eu_videos` | Part C clips: YouTube address and id, the part shown, rights, playback check, analysis, review and publication | | `key`, `content_version` |
| `eu_question_sets` | Question sets of all three parts, their answer keys and support, bank (practice or confidential), review and publication | | `key`, `content_version` |
| `eu_sessions` | One session: kind, mode, level, rubric, its form (sets and clips per answer), status, clock | | |
| `eu_responses` | One answer: its files, signal measurements, the event log, availability, help used, status, the evaluation in force | | `session_id`, `response_key`, `attempt` |
| `eu_evaluations` | One evaluation run: measured audio facts, transcript, coverage, criteria with quotes, flags, the engine's score, versions | yes | `response_id`, `run` |
| `eu_feedback` | The written feedback of one evaluation | | one per evaluation |
| `eu_reviews` | A teacher's decision on an evaluation (approved, adjusted, assessed, returned), with grades, facts, reason and the engine's score | yes | |
| `eu_school_assessments` | A school's own assessment of a session, on its own scale, never shown as a COBE score | | |
| `eu_skill_evidence` | What one answer showed about one learner skill, with its weight | yes | |
| `eu_learning_profiles` | The learning profile drawn from the evidence: goal, skills | | key `student_id` |
| `eu_audit_log` | Who did what: actor, role, action (one of 24 in a CHECK list), target, ids; never content or grades | yes | |
| `eu_voice_metrics` | Timings a live voice client reports (no audio, no text) | yes | |
| `eu_reading_audio` | The sound of one line of a simulation, recorded in advance in Aria's voice: one clip as base64, at most 2 MiB | | |
| `eu_readings` | That recording's row, with no words: the recorded voice's id, a hash of the line's text, its length, the sound's type and size, the service it was recorded with, when. Its key is the sound's (`on delete cascade`), so a row always has its sound | | `voice`, `line_hash` |

The last two belong to no student and name nobody (`voice/recorded.ts`;
`AUDIO-VISUAL-CONTRACTS.md`, section 3). The sound is kept apart from its
row so that asking which lines are recorded loads no sound. They are
kept in the database, not in a bucket: `student.read_aloud` hands a clip
over in its own answer. `eu_purge_student` does not know them, and an
account's deletion does not touch them.

Every table also has a hidden `seq` column (identity) that keeps the order
rows were written in; the store uses it as the default order and to break
ties. The columns mirror `tables.ts` and the column map `sql-schema.ts`
(kinds, nulls, closed sets of values); `sql-store.test.ts` compares a
database built from the migration chain with that map, reads every column
back, and checks that both stores refuse the same rows under the same
unique rules.

## 4. Deleting

- **An account** (`delete from auth.users`): every student table references
  the user `on delete cascade`, append-only tables included, so all her unit
  rows go with the account. Content and the audit log stay. Deleting a
  teacher's account also deletes her classes and their memberships (the
  students' own work stays theirs). Test: `sql-store.test.ts` "deleting an
  account deletes the student's unit data".
- **Erasure on request** (`student.data_delete`, from her settings):
  `eu_purge_student(student, tables)` deletes her rows in the named tables,
  children before parents, append-only tables included (the one way their
  rows go short of deleting the account), and returns the count. It is
  `security definer`, granted to `service_role` only. The caller removes the
  files first. The audit log keeps that a deletion happened. Test:
  "erasure on request deletes every student row, append-only included".
- **Her recordings only**, **her project**: through their own actions; the
  rows that point at files are updated, the files removed
  (`PRIVACY-AND-SECURITY.md`).

## 5. Who a user is

`sql-store.ts` (`actor`) reads the platform's `public.profiles`, which every
version of the platform has:

- no profile, or a guest by the platform's rule (guest sessions and
  anonymous sign-ins): no role at all;
- `profiles.role` lecturer or admin: teacher (and student, to try the unit);
- anyone else: student.

Where the platform's access model exists (`public.user_access`), a guest, a
suspended account or one awaiting deletion has no role. Content roles come
only from `eu_staff`. Nothing reads `auth.users` (the service role cannot).
The school is `profiles.institution_id`. Tests: "who a user is comes from the
platform's access model", "on the platform as production has it today".

## 6. Storage

| Bucket | Holds | Limit | Types | Path |
| --- | --- | --- | --- | --- |
| `eu-recordings` | Answer recordings | 16 MiB a file | WAV | `<student>/<session>/<response>/<n>.wav` |
| `eu-documents` | Her project document | 12 MiB a file | PDF, DOCX, plain text | `<student>/<project>/document-<1|2>.<ext>` |

Both are private, with no policies on `storage.objects`: the server names the
path, checks the caller, then issues a short-lived signed URL for exactly
that file (upload or read). Sizes are checked again by name after an upload.
Tests: `http.test.ts` "a private bucket", `sessions.test.ts` "recordings: two
files at most", `project.test.ts` "uploads: the server's paths".

No video is stored. Part C clips are played from YouTube's own player by
their address (`VIDEO-LIBRARY.md`).

## 7. Two stores, one contract

The engine talks to a store (`store.ts`), never to SQL. `memory-store.ts`
keeps everything in memory (tests, the development world); `sql-store.ts`
writes Postgres. Every engine suite runs on both (`on-postgres.test.ts`), so
a difference fails a test.

## 8. Applying it

Done on 2026-12-15, steps 1 to 3 (`IMPLEMENTATION-STATUS.md`, section 5):
the applied schema matched a PGlite run of this file on the chain without
the platform migration, object for object (21 tables, 10 unique and 28
ordinary indexes, `eu_purge_student`, two buckets, RLS on with no policies,
no privileges for `anon` or `authenticated`). Step 4 is still open. The
steps, in order, each only with the owner's approval for it:

1. Confirm, read only, that no Supabase GitHub integration applies
   migrations by itself on a push of this branch.
2. Apply `20261207000001_english_unit.sql` to the project.
3. Deploy the `eu` function with every `_shared/english-unit` file it
   imports (`supabase/functions/README.md`). The web app needs no switch:
   a production build with Supabase configured already calls
   `functions/v1/eu` (`lib/english-unit/server/backend.ts`), and until the
   function exists every screen shows "the unit is not connected in this
   environment yet".
4. Run the selfchecks the README lists, and the regression checks of the
   main product, before anyone uses it.

## 9. Open items

1. Applying and deploying (section 8).
2. Any new audited action needs its name in the audit CHECK list: cheap only
   until the migration is applied (for example, whether printing a report is
   logged: a decision for the owner, `IMPLEMENTATION-STATUS.md`).
3. Whether "delete everything" may remove the teacher's reviews, school
   assessments and consent records with her data, or whether a school has to
   keep some of it: a legal question (`PRIVACY-AND-SECURITY.md`).
4. Consent rows are not tied to a class: a school's AI consent stays in
   force after she leaves its class (`PRIVACY-AND-SECURITY.md`).
5. The recorded lines are base64 text in a table: a few hundred short
   clips if every set of today's bank were approved. Whether a private
   bucket should hold them instead is open. Nothing removes a recording:
   no action discards one line's recording to make it again, and
   recordings of a voice that is no longer in use stay until someone
   deletes them.
