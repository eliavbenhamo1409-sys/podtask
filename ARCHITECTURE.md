# Podtask — architecture map

Read `CLAUDE.md` first for the one-paragraph brief. This file is the map an
engineer or agent needs before touching the pipeline.

## 1. The pipeline

```
upload (browser)            prepare-submission (edge)                 interview room (browser)                 after the interview (edge + queue)
──────────────────────      ────────────────────────────────────      ─────────────────────────────────────    ─────────────────────────────
student picks a file   →    submissions.status:                  →    create-realtime-session mints an    →    complete-interview marks the
submissions row created     uploaded → parsing → parsed →             OpenAI Realtime client secret;           interview completed; a DB trigger
file → Storage bucket       analyzing → analysis_ready →              browser opens WebRTC directly to         queues a grading job (outbox);
                            interview_ready                           OpenAI; host speaks first.               grading-worker grades it with the
                            + document_parses, document_analyses,     Every host/student utterance is          versioned engine (§9) → reports
                            interviews (status ready),                saved via save-interview-message.        row (status ready, report_ready).
                            interview_plans (5 questions)
```

Processing is polled by `submissions/[id]/processing` (`observeSubmissionProcessing`
in `lib/student/student-service.ts`): it invokes `prepare-submission`, subscribes
to Postgres changes on the submission row and falls back to polling.

## 2. The four status vocabularies (`lib/student/status.ts`)

| Vocabulary | Lives on | Written by | Meaning |
| --- | --- | --- | --- |
| `submission_status` | `submissions.status` | `prepare-submission`, `complete-interview`, `generate-report` | Where the file is in the pipeline. `failed` carries `failure_reason`. |
| `interview_status` | `interviews.status` | `prepare-submission` (ready), `startInterviewSb` (in_progress), `complete-interview` (completed) | Lifecycle of the interview row. |
| `interview_runtime_state` | `interviews.current_state` + the browser FSM in `lib/realtime/interview-session.ts` | browser | Second-by-second state of the room (`host_intro`, `ai_speaking`, `student_turn`, …, `closing`, `completed`). |
| `student_assignment_status` | derived only (never stored) | `projectAssignmentStatus` in `student-service-supabase.ts`, mock data | What the dashboard card shows: `upload_required`, `processing`, `ready_for_interview`, `mic_test_required`, `interview_in_progress`, `completed`, `failed`. |

Derivation rules:
- submission `uploaded…analysis_ready` → assignment `processing`; `interview_ready` → `ready_for_interview`; `interview_completed`/`report_ready` → `completed`; `failed` → `failed`; no submission → `upload_required`.
- Route for a card: `lib/student/routing.ts` (`nextRouteForAssignment`).
- Processing screen step: `processingStepFor` in `status.ts`.

The enums are hand-mirrored from `lib/supabase/database.types.ts`; keep them in
sync when a migration changes an enum.

## 3. Modes

| Flag | Where it lives | Effect |
| --- | --- | --- |
| `NEXT_PUBLIC_MOCK_MODE` | `lib/env.ts` → `MOCK_MODE` | **Mock is the default**; only the literal `"false"` enables Supabase. Mock serves `lib/student/mock-data.ts` and skips auth in the middleware. Even in real mode, non-UUID ids (`a1`, `int-a4`, `self-…`) stay on mock (`isUuidLike`). |
| `NEXT_PUBLIC_REALTIME_ADAPTER` | `lib/env.ts` → `REALTIME_ADAPTER` | `"openai"` = real WebRTC voice session; anything else = timer-driven mock FSM in the room. |

## 4. The interview room (`app/[locale]/student/interviews/[interviewId]/`)

- `page.tsx` loads the interview + plan (server) and marks it `in_progress`.
- `interview-client.tsx` is the stateful room; its file header documents the
  mode rule, the two drivers and the three close paths.
- `interview-parts.tsx` holds the hook-free presentational pieces.
- `lib/realtime/openai-adapter.ts` wraps WebRTC + the Realtime event stream.
- `lib/realtime/interview-session.ts` is the FSM (`TRANSITIONS`) plus the
  persistence side effects (`saveInterviewMessage`, `completeInterview`).
- `lib/realtime/host-text-heuristics.ts` infers question progress and closing
  from the host's words. **Its ordinal words and farewell phrases must match
  the prompt in `supabase/functions/_shared/realtime-instructions.ts`**, for
  all three interview languages (he / en / ar).
- `lib/realtime/student-text-guard.ts` judges every final student transcript
  before the room counts it as an answer: a turn with no words in the
  interview language's script (`off_language`, judged per word so Hebrew
  sentences full of Latin tool names still pass; fewer than four words are
  never judged) or a transcription artefact (`noise`: a "thank you for
  watching"-style phrase that is the whole turn, looping words, a near-full
  echo of the transcription prompt, an empty transcript) is recorded as a
  `discarded_utterance:<kind>` system message, never counted, and the host is
  told through a `[SYSTEM NOTE]` (`buildUnintelligibleDirective`) not to
  build on it. The note is skipped while the student is already speaking the
  real answer and once the farewell has started. The farewell the room requests is grounded the same way:
  `buildFarewellInstructions` gets the assignment title and whether any
  usable answer was captured, so a dead microphone ends with a neutral
  goodbye instead of an invented recap.

### Interview language

The student picks the interview language in the lobby
(`InterviewLanguagePicker` → `setInterviewLanguage` → `interviews.language`,
owner RLS, only while the interview is `created` / `ready`). It is independent
of the UI locale. `create-realtime-session` reads it first (the assignment
language is only the fallback), builds the prompt for it, pins the input
transcription to it (`audio.input.transcription.language` + a short
vocabulary `prompt`), enables input noise reduction (`far_field` by default,
`assignments.settings.noise_reduction` overrides) and returns it to the room,
which uses it for every heuristic, directive, caption rate and text direction.
The plan and analysis stay in the assignment language (he / en); for an
Arabic interview the host is told to ask them in Arabic in its own words.
`generate-report` writes the report in the interview language.

Observed live (2026-10-14): with the transcription pinned, speech in another
language comes back as a translation into the interview language (an English
answer in a Hebrew interview was transcribed as Hebrew), so the transcript is
single-language by construction and the `off_language` verdict mostly catches
transcriber artefacts. The host is instructed to ask for the interview
language when it hears another one, but that is best-effort: in the live run
it simply answered the translated content in Hebrew. White noise at a
realistic level did not open a turn at all (noise reduction + VAD threshold).

Close paths (all end in `session.close()` → FSM `closing` → redirect to
`/complete`): the `finish_interview` tool call (waits for the farewell audio),
the closing-phrase watchdog, and the final-answer fallback.

## 5. Data layer (`lib/student/`)

| File | Runtime | Role |
| --- | --- | --- |
| `student-service.ts` | browser (`"use client"` callers) | Public API for client components. Dispatches per call to mock data or to `student-service-supabase.ts` (lazy import). |
| `student-service-server.ts` | server components | Same dispatch for RSC pages, using the cookie-bound Supabase server client. |
| `student-service-supabase.ts` | both | The real queries + row → UI mapping (`rowToSubmission`, `rowToProfile`, …). |
| `mock-data.ts` | both | Mutable in-memory demo fixtures (`a1`–`a4`, `int-a4`, …). |
| `status.ts`, `routing.ts`, `types.ts` | both | Vocabularies, card routing, UI types. |

The two dispatchers are maintained by hand; when you add a function, add it to
both (or only to the one whose runtime needs it) and keep the mock branch.

## 6. Tooling and deploy

- Gates: `npm run check` (= `tsc --noEmit` + `eslint .`), `npm run build`.
  There is no test suite; the gates plus a manual walkthrough are the safety net.
- Web deploy: `scripts/deploy.sh` (clean tree → check → push `main` → wait for
  Vercel). Edge functions: Supabase MCP, see `supabase/functions/README.md`.

## 6b. Performance model (2026-10-06)

Supabase (Postgres + Auth) lives in Tokyo. Every round trip to it costs
~200 ms from Vercel's default Washington region and ~300 ms from a browser in
Israel, so latency is dominated by the NUMBER OF SEQUENTIAL ROUND TRIPS, not by
rendering. Rules that keep pages fast:

- `vercel.json` pins server functions to `hnd1` (Tokyo): a query is ~5 ms
  there. The visitor pays one Tokyo round trip per page instead of one per
  query. (Moving the Supabase project to eu-central would make everything
  faster for Israeli users; it needs a new project + data migration.)
- Identity is read from the session JWT and verified locally with the
  project's ES256 key (`auth.getClaims()`), both in the middleware and in
  `student-service-supabase.ts`; never `auth.getUser()` on a hot path.
- Server reads in `student-service-server.ts` are wrapped in React `cache()`
  so `generateMetadata` and the page body share one fetch per request.
- Independent queries go through `Promise.all`; `getAssignmentByIdSb` queries
  by id instead of loading every assignment.
- The browser never calls Supabase just to render chrome: the top-bar avatar
  initial is cached per tab (`lib/student/profile-initial.ts`), and the login
  screen loads the Supabase SDK after first paint.
- The root layout preconnects to the Supabase origin for the browser-side
  calls (upload, realtime session, transcript).

## 7. Known issues (audit, 2026-10-01) — not fixed, owner decision needed

1. ~~Repo ≠ production for two edge functions.~~ Reconciled 2026-10-01
   (`create-realtime-session` v13, `generate-report` v6 deployed from the repo).
2. ~~`create-realtime-session` has no status guard.~~ Fixed 2026-10-14: requires
   `in_progress` and is rate limited per interview (see §8).
3. ~~`complete-interview` is not idempotent.~~ Fixed 2026-10-14.
4. ~~Live mode never advances `questionIndex`.~~ Fixed 2026-10-01: the room
   mirrors the host's ordinal announcements into the FSM and binds persisted
   messages to the detected plan question.
5. **Student answers may be persisted twice** (both `conversation.item.done`
   and `input_audio_transcription.completed` carry the text). The guard note
   to the host is rate-limited (4 s) so a double event sends one note.
6. **Real-mode dashboard cards all link to `/upload`**: the server pages resolve
   card routes through mock-data lookups that return `undefined` for UUIDs.
7. **`create-guest-session` is unauthenticated** and creates real auth users;
   rate limited since 2026-10-14 (6 per address per hour, 150 global), still
   no CAPTCHA. Guests are enrolled (trigger on `profiles` insert, guest e-mail
   patterns) in three invented demo courses in the Demo sandbox
   (`DEMO-PSY101`, `DEMO-ECO102`, `DEMO-WRT100`, one published assignment
   each; migration `20260520000001_guest_demo_assignments.sql`), so a new
   guest's dashboard shows those three. Retire them by archiving the
   assignments.
8. **Visible-but-small UI bugs:** the student avatar initial in the room is
   sliced from a translated greeting (blank in Hebrew); `Link` wrapping
   `button` in two cards is invalid HTML; `animation: pulse` references a
   keyframe that doesn't exist.
9. **Uncommitted rewrite of `supabase/migrations/20260506000003_anonymous_auth_support.sql`**
   in the working tree contradicts the version already applied in production.
10. `_shared/providers.ts` is dormant mock code; `podtask 2/` is the static
    design prototype. (`evaluate-answer` / `generate-report` are thin
    re-queue wrappers since §9.)
11. **PERSONAL assignments have no owner column**, so RLS lets every member
    of an institution read all of its PERSONAL course's published titles. The
    student list hides PERSONAL rows without the caller's own submission
    (`loadAssignmentsSb`); the by-id path and the raw API still expose them.

## 8. Integrity system and lecturer dashboard (2026-10-14)

Goal: fewer opportunities for outside help during the interview without
turning it into an interrogation. Every signal is EVIDENCE for a human
reviewer; nothing fails a student automatically.

### Trust model

| Layer | Written by | Trust |
| --- | --- | --- |
| `interviews.status`, `started_at`, `completed_at`, `metadata.attempts` | `interview-control` / `complete-interview` (service role) | server fact |
| `system_events` `realtime.client_secret.created` | `create-realtime-session` | server fact (session count) |
| `interview_messages` (+ `metadata` timing) | `save-interview-message`, from the room | **client telemetry**: the browser owns the OpenAI data channel |
| `interview_integrity_events` (`source = client`) | `interview-control` `events`, from the room | client telemetry |
| `interview_integrity_events` (`source = server`) | `interview-control` (`session_resumed`) | server fact |
| `interview_flags` `host_tool` | the host's `flag_answer` tool, relayed by the room | host impression, client-relayed |
| `interview_flags` `server_*` | `complete-interview` → `_shared/integrity.ts` | server analysis over stored rows |
| `answer_evaluations` | `evaluate-answer` | knowledge only, never integrity |

Students can no longer insert transcript rows directly, read the plan before
the interview is over, or change interview / submission status
(`20260514000002_integrity_lockdown.sql`: policies + `guard_*` triggers).
Profiles: `guard_profile_self_update` blocks role / institution changes
from PostgREST; a lecturer role is granted by SQL only.

### Student flow (what changed)

lobby → **consent** (`/student/submissions/:id/consent`, acknowledgement
recorded server-side, version `CONSENT_VERSION`) → mic + camera check →
room. Under Ocean (§11) these are one screen, `/student/submissions/:id/prepare`:
the student may turn the devices on before ticking the acknowledgement, and
the consent is recorded when they press "enter" (the room still refuses to
start without it). The room page calls `interview-control` `start` (ready → in_progress,
or resume), which returns the outline (ids + topics, no text), the resolved
`IntegritySettings` and the resume point. The room then:

- attaches per-turn timing to each persisted answer (`lib/integrity/types.ts`
  `TurnTimingMetadata`: latency from the host's playback stop, speech length,
  barge-in, mute toggles, hidden/blur counters) with a `clientId` for dedupe;
- runs `ActivityMonitor` (visibility, blur, fullscreen, pagehide, offline)
  and `CameraMonitor` (self-view + MediaPipe Face Landmarker on-device in a
  Web Worker: face count and head orientation only, no frames leave the
  browser; the wasm runtime is loaded from jsDelivr, the model from
  `/models/face_landmarker.task`, see the exam-integrity section below)
  and ships events through `IntegrityEventQueue`;
- nudges gently after `silenceNudgeSeconds` of silence on the student's turn
  (two per question at most, `buildSilenceNudgeDirective`), and asks once for
  the idea "in your own words" when an answer matches the submitted text
  (`lib/integrity/overlap.ts`, `buildOwnWordsDirective`);
- relays the host's `flag_answer` calls, reports disconnects, and resumes
  from the last question after a reload (`buildResumeDirective`).

Feature flags live in `assignments.settings.integrity` and are resolved by
`resolveIntegritySettings` (camera off/on/required, activity monitoring,
silence nudge seconds, overlap check, host flags, per-answer evaluation,
consent). Personal (self-initiated) assignments default to no camera and no
activity telemetry, except for guest (demo) accounts: a guest gets the
lecturer defaults even on the PERSONAL course, because the guest path is where
the whole integrity flow is exercised while there are no real users
(`isGuestIdentity`, resolved identically by the app and `interview-control`).

### Exam integrity layer (2026-10-16): tab monitoring + camera proctoring

Built on the telemetry above; nothing here changes the knowledge score.

- **Event engine** (`lib/integrity/types.ts`, `_shared/integrity-events.ts`,
  migration `20260516000001_integrity_event_engine.sql`): every event carries
  a client UUID (`event_id`, unique per interview) and a `client_seq`.
  Interval kinds (`visibility_hidden`, `face_missing`, `multiple_faces`,
  `head_away`, `tracking_unavailable`) are sent twice under the same id:
  once when they open, once when they close. `interview-control` upserts
  with ignore-duplicates and then fills `ended_at` on rows still open, so a
  browser that dies mid-interval leaves the start behind and a retried or
  re-sent batch never duplicates. `created_at` is the server-received time.
  Per-interview cap 3000 rows (429 → the room drops the batch). Spec names:
  TAB_HIDDEN/TAB_RETURNED = `visibility_hidden` + `tab_returned`,
  CAMERA_DISCONNECTED = `camera_off`, CAMERA_PERMISSION_DENIED =
  `camera_denied`, NO_FACE = `face_missing`, HEAD_AWAY = `head_away`.
- **Queue** (`IntegrityEventQueue`): batches of ≤ 50 every 4 s, retry with
  backoff on network / 5xx, drop on 4xx, re-flush on `online`, unsent buffer
  mirrored to `sessionStorage` and re-sent after a reload (same ids), one
  keepalive batch on `pagehide`. Sync state feeds the room's badge.
- **Tab monitoring** (`ActivityMonitor`): `visibilitychange` is the source
  of truth; a hidden episode shorter than 300 ms is flicker and dropped;
  `blur` alone is a `window_blur` (≥ 1.5 s) and never a tab exit;
  `pagehide` closes an open episode without a return. The room shows
  "✓ ניטור הבחינה פעיל" with a live exit counter and a calm notice on
  return (a firmer reminder from the third exit; nothing is ever failed).
- **Camera** (`CameraMonitor` + `face-worker.ts` + `PresenceTracker` +
  `head-pose.ts`): MediaPipe Face Landmarker (model vendored at
  `public/models/face_landmarker.task`, wasm from jsDelivr) runs in a Web
  Worker on 320×240 bitmaps at ~2 fps, adaptive down to 0.5 fps when
  inference is slow; main-thread fallback when workers are unavailable. The
  worker returns only a face count, yaw/pitch and a coarse eye direction
  (three blendshape sums, `live-warning.ts`). Filters: no face ≥ 5 s
  opens `face_missing`, closes after 0.8 s of presence; ≥ 2 faces for ≥ 2 s
  opens `multiple_faces`; |yaw| ≥ 35° or |pitch| ≥ 30° for ≥ 4 s opens
  `head_away` (hysteresis 25°/20°, 1.5 s to close). Camera integrity:
  track `ended` → `camera_off`, track muted ≥ 3 s → `camera_off`
  (reason muted), no new frames for 4 s or a detector failure →
  `tracking_unavailable` (distinct from "no face"). Mic-test: device picker,
  frame check, and a recorded **camera exemption** (reason + note, action
  `camera_exemption`) for camera-required interviews. Default for lecturer
  assignments is now `camera: "required"` (`settings.integrity.camera`
  relaxes it; `head_pose: false` disables orientation).
- **Live warning sign** (`lib/integrity/live-warning.ts`,
  `LiveWarningMonitor`, fed by `CameraMonitor`): an amber frame + short
  text on the self-view, with a soft two-note chime
  (`warning-chime.ts`), only on reasonable suspicion: one look off the
  screen lasting 25 s (`look_away`; a return under 2.5 s or a tracking drop
  under 3 s does not break the look, so reading with quick glances up is
  one look), looks of ≥ 2 s adding up to 54 s of the last 90 s over ≥ 2
  looks (`glances`, reading in chunks), a `multiple_faces` or
  `face_missing` interval open. A few seconds down or to the side and any
  look up (head or eyes) never show a sign. Smoothing is time-aware, so a
  slow device (2 s samples) does not stretch looks. "Off the screen" is measured against the student's own
  running-median baseline (learned only from on-screen samples after a
  15-sample warm-up); eyes alone count only while the head is near its
  baseline, a moderately turned head plus eyes further the SAME way counts
  (`PITCH_DOWN_SIGN`, `YAW_EYE_SAME_SIGN` encode the sign conventions),
  eyes counter-rotating against the head never do,
  and a nearly closed eye (blink ≥ 0.8) is skipped rather than read. Each
  appearance is stored once per reason per 60 s as `integrity_warning`
  (payload `reason`, `cue` head/eyes/both, `away_ms`, `episodes`) and the
  lecturer sees it as "needs a check". `?proctorDebug=1` prints the raw
  readings under the self-view.
- **Lecturer** (`components/lecturer/exam-integrity.tsx`,
  `lib/lecturer/exam-integrity.ts`): "Exam Integrity" panel with counts,
  away time, camera state / exemption, a three-lane timeline with question
  marks, and every event classified technical / monitoring / needs a check
  (hidden ≥ 10 s, no face ≥ 20 s, head away ≥ 30 s, any multiple faces, or
  an interval that never closed). Copy insists on a human check.
- **Privacy**: no frames, landmarks or embeddings leave the worker; no
  video is recorded; students cannot read any events (no select policy);
  retention hook `purge_interview_integrity_events(interval)` (not
  scheduled). Limits stated to the student and the lecturer: second device,
  split screen, virtual camera and gaze are not detectable.
- **Tests**: `node --experimental-transform-types --import
  ./tests/integrity/register.mjs --test "tests/integrity/*.test.ts"`.

### Lecturer side

`/[locale]/lecturer` (layout = role gate on `profiles.role`), dashboard
(courses, assignments, counts, create course / assignment, enrol students by
username or e-mail through `lecturer_create_course` / `lecturer_add_course_members`),
assignment page (roster with status, score, flags, review state), interview
report (score + rubric, per-question answers with the knowledge evaluation,
integrity signals with limitations, browser/camera events, transcript, review
panel → `interview_reviews`). Data layer: `lib/lecturer/*`; all reads run
under the lecturer's session and the lecturer RLS policies.

### Accounts and sign-in (2026-10-19)

No self sign-up: an admin creates every student and lecturer account with a
username and a password (`20260519000001_username_accounts.sql`).

- **Username model.** `profiles.username` (unique, `^[a-z0-9][a-z0-9._-]{1,30}[a-z0-9]$`,
  frozen by `guard_profile_self_update`). Supabase Auth still signs in by
  e-mail, so each account has the synthetic auth e-mail
  `<username>@users.podtask.app` (never receives mail). The login screen
  derives it from the username (`lib/auth/username.ts`, `signInEmailFor`), so
  there is no lookup endpoint to enumerate. Input with `@` is used as an
  e-mail, which keeps the older e-mail accounts working. `accountLabel()`
  shows the username instead of the synthetic e-mail (roster, report, profile).
- **Login card** (`app/[locale]/login`): tabs at the top, `כניסת סטודנט/ית` /
  `כניסת מרצה` (`.auth-tabs` / `.auth-tab[aria-selected]`). `?mode=lecturer`,
  or a `next` path under `/lecturer` (set by the middleware), opens the
  lecturer tab; after sign-in the user returns to `next` when it is a
  validated in-app path of the same area. The lecturer tab reads the
  profile role after sign-in; a non-staff account is signed out (local scope)
  and told to use the student tab. The guest button stays on the student
  tab. The magic link was removed (no mailbox behind username accounts, and
  the auth Site URL still points at localhost).
- **Creating accounts.** `public.admin_create_account(username, full_name,
  role, password?, institution_id?, courses[]?, locale?)`, executable by the
  service role only, inserts a confirmed auth user + identity (bcrypt via
  pgcrypto, the same shape GoTrue writes), sets the profile (username, name,
  role, institution; default Demo sandbox) and course memberships (by id or
  code; lecturers become course lecturers, students are enrolled). A null
  password makes the database generate one and return it once.
  `public.admin_set_password(username, password?)` resets a password. Two
  ways to call them:
  - `SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/create-account.ts
    --username noa.levi --name "נועה לוי" --role student [--course <id|code>]...
    [--institution <id>] [--password-prompt]` (and `--reset-password --username <u>`).
    The script never takes a password as an argument.
  - Supabase SQL editor (or the Supabase MCP), no key needed:
    `select public.admin_create_account('dr.cohen', 'ד״ר יעל כהן', 'lecturer', null, null, array['AI101']);`
    Leave the password null so it is not stored in the editor's query history.

## 9. Grading engine v2 and the grading queue (2026-10-14)

Code: `supabase/functions/_shared/grading/*` (runtime-neutral: Deno in the
edge functions, Node in `tests/`, `bench/`, `load/`), `grading-worker`,
migrations `20260515000001_grading_engine.sql`, `20260515000002_grading_cron.sql`,
`20260515000003_grading_capacity.sql`. In production since 2026-10-15.

### One source of truth for the score

| step | where | what |
| --- | --- | --- |
| material | `transcript.ts` | per planned question: student turns (directives / echoes / discarded turns removed), host turns (first = question, rest = follow-ups), `skipped_question:N` / `replaced_question:N` markers (by `plan_question_id`, else ordinal), technical signals (disconnects, resumes, mint failures). |
| context | `context.ts` | the two document chunks that overlap the question's anchor / key points most (lexical, deterministic). The document checks claims; it never stands in for the spoken answer. |
| evaluation | `prompt.ts` + `provider.ts` | ONE strict-JSON call per answered question: `answer_status` (correct / partially_correct / vague / incorrect / missing / unassessable), six criterion scores 0-5 against the anchors in `rubric.ts`, correct facts, errors, missing points, verbatim evidence quotes, rationale, confidence, uncertainty reasons. |
| evidence check | `evidence.ts` | every quote must be found as one contiguous token run (≥ 80 %) in the student's own turns for that question (same normaliser as the overlap check); otherwise it is kept but `verified: false`. |
| score | `score.ts` (pure) | question score = weighted mean of the criteria APPLICABLE to the question's kind (`KIND_WEIGHTS`; e.g. no `application` for a concept question) → 0-100. Overall = mean of question scores (skipped = 0, counted once; replaced = normal; unanswered = 0, or excluded + human review when the interview shows technical trouble; `unassessable` = excluded). Four display dimensions from a one-to-one criterion map (conceptual ← accuracy, relevance; reasoning ← application, consistency; evidence ← process; communication ← explanation). Levels 0-49/50-69/70-84/85-100 unchanged. |
| second pass | `pipeline.ts` | independent re-evaluation (no exposure to pass 1) when: evidence unverified with credit ≥ 40, low confidence, status/score contradictions, the question could flip the overall level (±10), or a 10 % QA sample. ≤ 20 points apart → averaged; otherwise pass 1 is kept as provisional and the report is `requires_human_review`. No tiebreak judge until the benchmark shows it helps. |
| narrative | `prompt.ts` | one call that explains the computed numbers and may not change them; deterministic fallback text (he/en/ar) when nothing was assessable or the call fails. |
| persistence | `persist_grading_result` | one transaction: `grading_runs` → succeeded, `answer_evaluations` replaced (legacy columns + provenance), `reports` upserted on `submission_id`, `submissions.status = report_ready`, job done, `report.generated` event. |

Reproducibility: every run stores rubric / prompt / scoring versions, models,
params, provider, the canonical SHA-256 `input_hash`, the evaluations, the
computed result, usage and timings. The same input with the same versions
reuses the stored run with no model call; a forced re-grade is a new
`run_no`, never an overwrite. `reports.rubric_result` keeps its four keys +
`overall_score` + `skipped_questions` + `replaced_questions` and gains a
provenance block (`engine: v2`, versions, `grading_run_id`,
`requires_human_review`, `review_reasons`, `confidence`, `coverage`,
`question_scores`).

### Durable queue

- `interviews.status → completed` fires `enqueue_grading_on_complete`, which
  inserts the `grading_jobs` row in the same transaction (outbox). Unique per
  interview. `grading_config.queue_enabled` is the switch;
  `reconcile_since` keeps old interviews out.
- `complete-interview` only KICKS `grading-worker` (service role, `waitUntil`
  when available). `GRADING_LEGACY_SYNC=1` restores the old synchronous path.
- `claim_grading_jobs` = `FOR UPDATE SKIP LOCKED` + lease; a worker extends
  its lease every 45 s; an expired lease is reclaimed; `fail_grading_job`
  applies 15 s·2ⁿ backoff with jitter (or the provider's Retry-After), dead
  letter at `max_attempts`; `reconcile_grading` (cron, 5 min) queues
  completed interviews without a job, re-queues done jobs whose report is
  missing, expires leases and capacity slots.
- pg_cron ticks `private.grading_tick` every 10 s; it POSTs to the worker
  only when there is something to claim, fanning out up to 8 invocations by
  backlog. The request carries `x-grading-token`, a random token the
  migration generated in Vault; the worker (deployed with
  `verify_jwt = false`) accepts only that token or the exact service-role key.
- One `worker` capacity slot per invocation (pool full → the invocation
  returns at once). Inside it, `worker_batch` lanes (2) each grade a job and
  keep claiming the next one for 120 s, so a backlog drains without waiting
  for ticks. A wait for model capacity hands the job back with
  `defer_grading_job` (no attempt spent; the run stays resumable).
- Interrupted runs resume from their checkpointed evaluations; a run that
  lost its lease to a newer run is `superseded` and cannot publish.
- `grading_status(interview_id)` (owner / lecturer) exposes job status,
  stage, attempts and a sanitised error code; the report page polls it.

### Global concurrency gate

`ai_capacity` pools with `acquire_ai_slot` / `release_ai_slot` leases in
Postgres (row lock per pool, TTL expiry). Production values (2026-10-15):

| pool | max | basis |
| --- | --- | --- |
| `realtime` | 12 | last measured OpenAI Realtime limit (200k TPM); not re-verified |
| `evaluate` | 40 | gpt-4.1 2M TPM measured from response headers; one busy slot ≈ 35k TPM |
| `verify` | 16 | shares the gpt-4.1 budget |
| `narrative` | 16 | gpt-4.1-mini 10M TPM measured |
| `prepare` | 8 | unchanged |
| `worker` | 8 | concurrent `grading-worker` invocations (× 2 lanes = 16 jobs) |
 Background pools wait with backoff instead
of bursting into 429s; `create-realtime-session` acquires one `realtime`
slot per interview for the whole session and answers `503 at_capacity` +
`retryAfterSeconds` when the pool is full. **`realtime.max_concurrent`
defaults to 12 (the measured OpenAI Build tier) and must be raised by hand
after the org tier is verified.**

### Verification status (2026-10-15)

Tested: 42 engine + SQL tests (`cd tests && npm test`, pglite applies the
real migrations), mock benchmark and in-process load model.

Verified in production (numbers in `load/README.md`):
- Real models, 4 interviews (good / wrong with the right terms / mixed with
  a skip / Arabic): 94 / 31 / 49 / 88, evidence verified in Hebrew and
  Arabic, completion to report 16 s p50; ≈ $0.04-0.06 per interview.
- Completion bursts of 20 to 250 interviews within 30 s through the real
  functions (server-side mock model, 4.5 s per call): every report written
  exactly once, zero retries, zero dead jobs; 200 → p50 86 s, p95 153 s.
- Scenario A and the realtime admission burst: see `load/README.md`.

Not verified: the realtime pool (12) against the org's current Realtime
limit; 200 live voice sessions (WebRTC + OpenAI Realtime were not driven);
real-model grading under a 200 burst (pools are sized from measured limits,
not from a measured burst); grading accuracy against lecturer ratings (no
human-labelled set yet; a verbatim-read Arabic answer scored 93 on knowledge,
which the integrity overlap flag reports separately).

## 10. The GPT-Live voice engine (opt-in via podtask.org/test, 2026-11-28)

Built in the podtask2 experiment (branch `test`) and merged into `main` on
2026-11-29. A second voice engine for the interview room, next to the Realtime one. The
Realtime path (`create-realtime-session`, `OpenAIRealtimeAdapter`) is
unchanged and is what the room falls back to.

### What runs

| Part | Model / place | Job |
| --- | --- | --- |
| Voice | `gpt-live-1.1`, voice `marin`, WebRTC | Aria herself: listens and speaks at the same time (full duplex), reacts, asks, yields when interrupted. Short prompt: persona, speaking and listening style, boundaries, the five topics, when to delegate. |
| Director | `gpt-6.2-sol` through Responses delegation (`reasoning.effort` medium, priority tier) | The reasoning engine behind her. Holds the plan with anchors and key points, the analysis, and the interviewing protocol; follows the whole conversation; writes her next move (follow-up, concrete example, a tension between two statements, next topic, goodbye); calls `flag_answer`. |
| Server | `supabase/functions/live-session` | Builds both prompts and the greeting, exchanges the browser's SDP offer with `POST /v1/live/sessions`. The key stays on the server and the browser never gets a client secret. `report` action stores the room's measurements. |
| Browser | `lib/realtime/live-core.ts` (pure), `live-adapter.ts` (WebRTC) | Speech edges from the real audio, turns from transcript fragments, director notes and tool calls, measurements, graceful close. |

### Engine choice (`lib/realtime/voice-adapter.ts`)

First match wins:

1. Arabic interviews always run on Realtime (Live speaks he / en here).
2. A per-browser override, stored in localStorage: open **`/test`**
   (podtask.org/test) once to switch that browser to Live and continue to the
   student area, `/test?off` to switch it back; or any page with
   `?voice=live`, `?voice=realtime` or `?voice=default`. It also works in the
   middle of a demo, without a rebuild. Nobody who skips it gets Live.
3. The experiment's own addresses run Live: a host starting with `test.`
   (test.podtask.org) or a Vercel preview of the `test` branch
   (`…-git-test-…`). The main product's addresses never match.
4. `NEXT_PUBLIC_REALTIME_ADAPTER=live` starts real sessions on Live;
   `openai` keeps Realtime.

If Live refuses before the conversation starts (model access, an OpenAI
error, an unsupported language), the room continues on Realtime by itself.

### How Live differs from Realtime, and what the room does about it

- **No turns.** Live sends `session.input_transcript.delta` /
  `session.output_transcript.delta` fragments and nothing that marks the end
  of a response. `LiveCore` decides who is speaking from the audio levels of
  the remote track and the microphone (attack / release times), groups the
  fragments into turns when both the audio and the text have been quiet, and
  flushes what is open when the room closes (`VoiceAdapter.flush`), so the
  last answer is always stored. The old server VAD, `response.create` and
  `response.cancel` are not used.
- **Greeting.** A `developer` message in `session.input` makes her open with
  the welcome and the first question; no kick from the browser. On a
  reconnect the same field carries the earlier conversation (from
  `interview_messages`) and a "we are back, continue from topic N" line.
- **Which planned question is on the table.** She no longer announces
  ordinals. Every director reply starts with a status tag,
  `[[q:<n> move:<stay|next|wrap>]]`; the room reads it from the nested
  Responses events and applies it to the host turn that speaks the note
  (`directorPendingRef`). Fuzzy matching against the planned questions stays
  as the fallback (one step forward at most). Student answers are bound to
  the question that was on the table when the speech began
  (`questionTimelineRef`), because transcripts arrive late.
- **Room directives** (skip, swap, unintelligible turn, silence nudge, own
  words, farewell) are `session.instructions.append`: trusted instructions,
  not fake user messages. Live-specific wording lives in
  `lib/realtime/live-directives.ts`.
- **Ending.** `move:wrap` means her next turn is the goodbye; the room waits
  for her to fall silent and closes. A 12 s watchdog asks for the goodbye
  explicitly if she never starts it. The closing-phrase detection and the
  "End interview" button work as before.
- **Listening sounds.** A short host sound over the student's speech
  ("mm-hm") is not a turn: it is not stored, not shown, and does not move the
  status chip.
- **Echo.** The microphone is opened with echo cancellation. A "student"
  transcript that mostly repeats what the host was saying at that moment is
  dropped, never stored as an answer.
- **Indicators.** Speaking / listening come from the real audio of each side,
  so both can show at once. "Thinking" is exactly the time the director is
  working while nobody speaks.
- **Close.** `session.close`, then the connection is kept (up to 4 s) until
  `session.closed` reports the final usage. The microphone is released at once.
- **Director trouble.** No note within 10 s: the room tells her to carry on
  alone for this step. Backend configuration rejected
  (`responses_validation_failed`): she runs the rest of the interview from
  her own outline.

### Data channel permissions

`client.data_channel.allowed_client_events` lists only what the room sends
(the three append events, mute / unmute, `session.close`,
`response.item.create`, `response.create`). `session.update` is left out, so
the browser cannot replace the director's model, prompt or tools.

### Measurements

`LiveCore.metrics()`: voice latency per exchange (student's level falls ->
her first sound), delegation time, note -> speech, counts (turns, listening
sounds, echoes dropped, barge-ins, stalls, warnings), voice seconds, backend
tokens, an estimated cost. The room logs a summary to the console and sends
it to `live-session` (`report`), which stores numbers only in
`system_events` (`live.session.report`). Session creation is logged as
`realtime.client_secret.created` with `engine: "live"`, so the per-interview
session count and the creation rate limit cover both engines.

### Deploying `live-session`

A new function, deployed on its own; no existing function changes. After a
deploy run `node scripts/live-selfcheck.mjs`: it compares a hash of the
prompts the deployed function builds with the ones this checkout builds.
Overrides without a redeploy (function secrets, or
`assignments.settings`): `live_backend_model`, `live_backend_effort`,
`live_service_tier`.

### Verification status (2026-11-28, against the live API)

Measured with a headless Chrome room driver (WebAudio microphone fed with
`say -v Carmit / Samantha` clips) on the real app and the real functions.

| Check | Result |
| --- | --- |
| Both models on the account | `gpt-live-1.1` sessions created; `gpt-6.2-sol` answers delegations (reasoning effort medium, `service_tier` priority reported back as `fast`). |
| Full Hebrew interview through the room | Run 4 times. Greeting, 5 planned questions in order, follow-ups, a contradiction raised against the first answer, goodbye written by the director, room closed by itself, report generated (status `ready`, grading job done in one attempt). 13 to 16 student turns per run, none without a planned question. |
| Full English interview | Same flow to the report (14 student turns, report `ready`); "End interview" button -> spoken goodbye -> close also checked. |
| Silent host | In one run she stayed silent after a complete answer; the room now asks her to continue after 8 s (`LIVE_REPLY_WATCH_MS`). Seen firing and working in the last run. |
| Long goodbye | A goodbye longer than the 12 s backup timer no longer triggers a second one (fixed after the English run, checked in the next Hebrew run). |
| Barge-in | She stops within about a second and answers the interruption. |
| Pause mid-answer (4.5 s) | One listening word ("okay"), no takeover; the two halves are one answer. |
| Self-correction | Stored and treated in its corrected form. |
| Clarification request | Rephrased by the voice alone, no delegation. |
| Memory / contradiction | "At first you said drip irrigation helped, now you say it changed nothing: how do the two fit?" |
| Reconnect (page reload mid-interview) | New session with the earlier conversation as history; continues instead of restarting. |
| Fallback | With `live-session` blocked, the room continued on Realtime by itself. |
| Concurrent sessions | 5 opened at the same moment: all accepted and connected. The real limit was not reached and is not reported in response headers. |
| Resources | After close: peer connection closed, microphone track ended, one AudioContext closed. |
| Timing | Connect to first word about 1.3 s; delegation to note 0.9-2.6 s (median about 1.4 s); note to her speaking it about 1 s; student stops -> her first sound 1.5-5.4 s (median about 2.8 s, mostly the listening word). |
| Cost (estimate) | $0.40-0.57 per 5-8 minute interview: voice $0.05/min plus director tokens. |

Not verified: a real microphone and speakers (echo cancellation, room noise,
a real voice), how natural her Hebrew sounds to a human ear, Arabic on Live
(by design it stays on Realtime), the concurrency limit beyond 5, sessions
longer than about 6 minutes, and the Vercel preview in a browser (it is
behind Vercel login).

## 11. The Ocean skin (opt-in visual identity, 2026-11-29)

The new Podtask look (palette navy / teal / sand / cream, the neural-network
"mind", the yellow check) lives next to the existing look as an opt-in
**skin**, gated like the Live engine. Rules and rationale: `DESIGN.md`.

### Who sees it

`lib/theme/skin.ts` → `resolveSkin(cookie)`:

| Visitor | Skin |
| --- | --- |
| Opened `/test` (cookie `pt_skin=ocean`) | Ocean |
| Opened `/test?off` (cookie `pt_skin=off`) | default |
| No cookie, `VERCEL_ENV` is not `production` (test.podtask.org, local dev) | Ocean |
| No cookie on podtask.org | default (forest/classic, unchanged) |

`app/[locale]/test/voice-engine-switch.tsx` writes the cookie together with
the voice-engine override and then does a full page load, so the server
renders the skin from the first byte.

### How it is built

- `<html data-skin="ocean|default">` from the root layout (`getSkin()`).
  An Ocean browser always runs the **forest** layouts underneath
  (`getTheme()` returns `forest`, the theme pickers hide).
- CSS: `styles/themes/ocean/*.css`, imported after the forest files; every
  selector starts with `[data-skin="ocean"]`, so default browsers never match.
- Markup: Ocean-only branches behind `useOcean()` (client, from
  `ThemeProvider`) or `(await getSkin()) === "ocean"` (server). Ocean-only
  components: `components/student/ocean/*` (home), `ocean-processing.tsx`,
  `ocean-lobby.tsx`, `ocean-report.tsx`, the Ocean branches of
  `ForestStage`/`ForestProgress`, the lecturer `forest/*` pages and login.
- The prep screen `submissions/[submissionId]/prepare/*` (+ `prepare.css`,
  `lib/student/use-device-check.ts`, `lib/hooks/use-fit-to-screen.ts`)
  replaces processing / lobby / consent / mic-test for Ocean browsers (those
  routes redirect to it). `ocean-lobby.tsx` and `ocean-processing.tsx` are
  therefore unreachable; they stay in the tree until the prep screen is settled.
- `components/podtask/neural-mind.tsx`: the brand canvas (530 nodes, shell +
  core). Inputs: `state` (`idle|listening|thinking|speaking`), `level` (raw
  host audio level, read every frame from a ref), `tone` (`night` on navy,
  `day` on cream), `ambient`, `stage`. Pauses offscreen and on hidden tabs,
  one still frame under reduced motion, DPR capped at 1.5, glyph sizes scale
  with the sphere. In the room it gets `hostOrbState` and, in live sessions,
  `hostLevel` (both engines report it: `onAssistantAudioLevel`).
- `components/podtask/check-badge.tsx`: the yellow check for every done state.
- Speed: `NavProgress` (top line from the click until the URL commits),
  pending pills in the top bar (`useLinkStatus`), a neutral route skeleton
  for the student area and a new `app/[locale]/lecturer/loading.tsx`.
- Fonts: Frank Ruhl Libre (dates) and IBM Plex Mono (meta) are loaded with
  `preload: false`, so default browsers never fetch them.

### Caveats

- `app/[locale]/lecturer/loading.tsx` applies to **both** skins: lecturer
  navigation now streams, so a `notFound()` on a missing assignment or
  interview probably answers HTTP 200 with the not-found page instead of 404.
- Under Ocean the "no automatic verdict" sentence opens the full integrity
  notice (a band at the top of the prep screen's notice window).
- Not verified: a live voice run with the mind on real audio, and the
  report's ready state with a real report (mock mode only reaches "scoring").
- Promotion to `main` keeps default browsers on the current look, but
  local dev of the main repo would default to Ocean (no `VERCEL_ENV`).
