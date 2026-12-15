# Edge Functions

Deno functions deployed to Supabase project `podtask` (`jxlrpewoqikpswxmtdma`).
They are excluded from the repo's `tsc`/`eslint` gates and Deno is not installed
locally, so **there is no local gate for this folder**: review carefully and
deploy one function at a time.

## Functions

| Slug | Called from | Purpose | Secrets |
| --- | --- | --- | --- |
| `prepare-submission` | processing screen (`prepareSubmissionInvokeSb`) | Parse the uploaded file, analyze it, write a POOL of 12 typed questions (`kind`, verbatim `anchor`, `key_points`) and a seeded selection of 5 (`plan.questions`; the pool stays in `plan.pool`), store the raw document text (TXT/DOCX) for the overlap check, create the `interviews` row. Idempotent once `interview_ready`. | `openai_realtime2` |
| `interview-control` | room page (`startInterviewSb`), consent screen, mic-test (exemption), the room's telemetry queue | Service-role state changes for the student side: `consent` (records the integrity notice acknowledgement), `start` (ready → in_progress or resume; requires the consent when the assignment asks for one; returns the outline WITHOUT question text, the integrity settings and the resume point), `events` (client telemetry batch → `interview_integrity_events`; validated by `_shared/integrity-events.ts`, deduped on the client `event_id`, open/close intervals, 3000 rows per interview), `camera_exemption` (camera-required interview without a camera: reason + note), `flag` (the host's `flag_answer` → `interview_flags`), `disconnect`. | — |
| `create-realtime-session` | interview room (`createRealtimeSession`) | Mint an OpenAI Realtime client secret with the system prompt from `_shared/realtime-instructions.ts` (he / en / ar). **Requires `interviews.status = in_progress`**, is rate limited per interview (8 per 10 min, 40 total, counted from `system_events`) and acquires one `realtime` capacity slot per interview (`ai_capacity`; full pool → `503 at_capacity` + `retryAfterSeconds`). Adds the `flag_answer` tool when the assignment enables host flags, passes the conversation-care rules (silence nudges, own words) and a resume context after a drop. | `openai_realtime` |
| `save-interview-message` | `lib/realtime/interview-session.ts` | The only write path for `interview_messages`. Requires a running interview (90 s grace after completion), stores the room's per-turn timing under `metadata` (source = client) and dedupes by `clientId` (unique index). | — |
| `complete-interview` | `interview-session.ts` on `closing` | Idempotent completion, then the server-side integrity analysis (`_shared/integrity.ts`: session facts, timing extremes, verbatim overlap → `interview_flags`, summary in `interviews.metadata.integrity_summary`), releases the `realtime` capacity slot, then KICKS `grading-worker` (the DB trigger already queued the job). `GRADING_LEGACY_SYNC=1` restores the old synchronous `generate-report` + `evaluate-answer` calls. | — (legacy path: `openai_realtime2`) |
| `grading-worker` | `complete-interview` (kick), pg_cron via pg_net (tick) | Deployed with `verify_jwt = false`; accepts only the exact service-role key (the kick) or the `x-grading-token` header checked against Vault (`check_grading_worker_token`, the cron tick). One `worker` capacity slot per invocation; `worker_batch` lanes each keep claiming the next job for 120 s. Claims `grading_jobs` with a lease and runs the grading engine (`_shared/grading/*`): per-question evidence-verified evaluation, selective second pass, deterministic score, narrative, one-transaction persist. Retries with backoff / Retry-After, dead-letters, `options.provider = mock` for load tests. See `ARCHITECTURE.md` §9. | `openai_realtime2` |
| `generate-report` | student (recovery) / lecturer (forced re-run) | Thin wrapper: re-queues the grading job (`requeue_grading`) and kicks the worker. A student may only trigger it while no report exists; a lecturer of the course forces a NEW run. | — |
| `evaluate-answer` | student (recovery) / lecturer (forced re-run) | Same wrapper semantics as `generate-report` (kept for its callers). | — |
| `live-session` | interview room, Live engine (`createLiveSession`, `reportLiveMetrics`) | The GPT-Live engine (opt-in: podtask.org/test or `?voice=live`): receives the browser's SDP offer, builds the session (voice prompt, director prompt for Responses delegation, `flag_answer`, greeting / resume history) and exchanges it with `POST /v1/live/sessions`; returns the SDP answer and the session id. Same guards as `create-realtime-session` (owner, `in_progress`, creation rate limit, one `realtime` capacity slot). `action: "report"` stores the room's measurements (numbers only), `action: "selfcheck"` returns a hash of the built prompts. Hebrew and English; Arabic answers `live_language_unsupported` and the room uses Realtime. See `ARCHITECTURE.md` §10. | `openai_realtime` |
| `eu` | English Unit screens (`lib/english-unit/client/transport.ts`; first render: `lib/english-unit/server/call.ts`) | The English Unit's API, one door: `POST { action, input }` → `{ data }` or `{ error }`. The behaviour is `_shared/english-unit/http/handle.ts` (CORS for the unit's sites only, the user checked by `auth.getUser`, then `dispatch`), tested in Node on the real migration chain (`tests/english-unit/http.test.ts`); `index.ts` only wires it. Postgres via `SUPABASE_DB_URL` (postgres.js, `prepare: false`, two connections), every statement in its own short transaction as `service_role` with an 8 s timeout (`http/pg-executor.ts`); private buckets `eu-recordings` / `eu-documents` through signed URLs (`http/storage.ts`). Needs the migration `20261207000001_english_unit.sql` first. Gateway JWT check on (the browser sends the user's token, or the public key on the guardian page). | Only Aria's voice, and only when the function's own secret `EU_OPENAI_API_KEY` is set: `gpt-live-1.1` with `gpt-6.2-sol` behind it (`_shared/english-unit/voice/live-provider.ts`) and `gpt-4o-mini-tts` for reading fixed lines (`voice/reading-provider.ts`): to a student in learning and practice, and, by an administrator's action, to record a simulation's lines in advance (`voice/recorded.ts`; it sends the wording of the approved sets, and a simulation then plays the stored recordings with no call to the model). Unset: no model. The main product's secrets are never read |
| `create-guest-session` | login screen ("continue as guest") | Service-role: create a one-shot guest auth user. **`verify_jwt=false` by design** (it is the login path). Rate limited per client address (6/h) and globally (150/h) through `rate_limit_events`. | service role |

All functions share `_shared/`: `cors.ts` (responses), `supabase.ts` (user +
service clients), `openai.ts` (Responses API wrapper, model table),
`grading/` (the grading engine: rubric, transcript, context, evidence, prompt,
provider, score, pipeline, rows, store-supabase, kick; tested under Node in
`tests/`),
`document-loader.ts`, `realtime-instructions.ts` (host prompt),
`integrity-settings.ts` (per-assignment feature flags, mirrored in
`lib/integrity/settings.ts`), `integrity-events.ts` (telemetry batch
validation + dedupe, Node-tested from `tests/integrity/`), `overlap.ts`
(verbatim-overlap check, mirrored in `lib/integrity/overlap.ts`),
`integrity.ts` (post-interview analysis),
`providers.ts` (mock providers, unused in production).

## Deploying

Use the Supabase MCP tool `deploy_edge_function` with the function's
`index.ts` **and every `_shared/*.ts` file it imports** (each deploy snapshots
its own copy of the shared files). Never redeploy for comment-only changes.

### Deployed versions (keep this table current)

| Slug | Deployed version | Matches repo? |
| --- | --- | --- |
| prepare-submission | v6 (2026-10-14) | yes — question pool + seeded selection, raw document text |
| interview-control | v5 (2026-10-15) | yes — event engine (event_id dedupe, open/close with one select for still-open intervals), camera_exemption, camera default `required`, guest accounts get the lecturer integrity defaults (`isGuestIdentity`), `integrity_warning` event kind (the live warning sign on the self-view) |
| create-realtime-session | v17 (2026-11-28) | yes — model `gpt-realtime-2.1`; a failed mint retries once on the previous `gpt-realtime` with the same config (`realtime.client_secret.model_fallback` event); `realtime` admission slot per interview, `503 at_capacity` + `retryAfterSeconds` |
| save-interview-message | v5 (2026-10-14) | yes — status guard, timing metadata, clientId dedupe |
| evaluate-answer | v5 (2026-10-15) | yes — re-queue wrapper (v2 engine) |
| complete-interview | v6 (2026-10-15) | yes — integrity analysis, releases the `realtime` slot, kicks `grading-worker` |
| generate-report | v8 (2026-10-15) | yes — re-queue wrapper (v2 engine) |
| grading-worker | v3 (2026-10-15) | yes — lanes keep claiming for 120 s; `verify_jwt = false` (auth in the function) |
| create-guest-session | v2 (2026-10-14) | yes — rate limit |
| live-session | v4 (2026-11-28) | yes (verify with `node scripts/live-selfcheck.mjs`) — new function (GPT-Live engine); nothing else was redeployed for it |
| eu | v2 (2026-12-15) | yes — from podtask2 at 0fade21, with the owner's approval (v1 the same day, at 18ab3f1, after its migration); `supabase functions deploy eu --use-api` (99 files with its imports, too many to send through MCP); `verify_jwt` on. Aria's voice uses `EU_OPENAI_API_KEY` when it is set and, until then, the main product's `openai_realtime`, by the owner's decision (`docs/english-unit/IMPLEMENTATION-STATUS.md`, section 7, item 13). The unit's pages call it with `?forceFunctionRegion=ap-northeast-1`, next to the database |

**Realtime model rollback (no redeploy):** set the function secret
`realtime_model=gpt-realtime` (Supabase dashboard → Edge Functions →
Secrets); new sessions then mint on the old model. Delete the secret to
return to `gpt-realtime-2.1`. Only those two ids are accepted.

### Grading engine v2 deploy record (2026-10-15, owner approved)

1. Migrations applied: `grading_engine` (20260515000001), `grading_cron`
   (20260515000002: pg_cron + pg_net, Vault `grading_worker_token`
   generated in the database, 10 s tick, 5 min reconcile),
   `grading_capacity` (20260515000003: pools sized from the measured
   OpenAI limits). Vault also holds `project_url`.
2. Functions deployed with every `_shared` file they import, each bundle
   compared file by file with the repo after the deploy (`get_edge_function`).
   **Unicode pitfall:** the deploy payload reorders combining characters
   (Arabic harakat, U+FE0F), which once turned the diacritics regex in
   `_shared/overlap.ts` into a class that matched Arabic letters. Keep such
   characters as `\u` escapes in source and always diff the deployed bundle.
3. Rollback: `update grading_config set queue_enabled = false`, redeploy the
   previous function versions, or set `GRADING_LEGACY_SYNC=1` on
   `complete-interview`.
4. `ai_capacity.realtime.max_concurrent` is still 12 (the last measured
   OpenAI Realtime limit); raise it only after the org tier is re-verified.

Note (2026-10-16, 2026-10-15): `_shared/integrity-settings.ts` changed twice
(camera default `required` + `headPose`; then `isGuestIdentity` and the
`guest` flag of `resolveIntegritySettings`, which gives guest accounts the
lecturer defaults). Only `interview-control` (v4 and later) carries the current copy, and
`_shared/supabase.ts`'s `userClient` now also returns `email` + `userMetadata`.
`create-realtime-session`, `complete-interview` and `prepare-submission` still
bundle the old copies, which is harmless for them (they only read the
conversational flags, which are on for everyone) but means their next deploy
picks up the change.

History: on 2026-10-01 the deployed v12 of `create-realtime-session` and v5 of
`generate-report` had drifted from the repo (condensed prompt, two extra scoring
lines). Both were reconciled by deploying the repo versions (with the new
features) as v13 / v6. Before any future change, pull the live source with the
MCP tool `get_edge_function` and diff it against the repo first.

## Known limits (see `ARCHITECTURE.md` §7 and §8)

- The Realtime data channel is browser-to-OpenAI: text the browser injects
  (the room's system notes) is indistinguishable, server-side, from text a
  modified client injects. The transcript is therefore client telemetry; the
  server facts that cannot be forged are the session mints, the status
  transitions and the timestamps (`_shared/integrity.ts`).
- `create-guest-session` is rate limited but still has no CAPTCHA.
