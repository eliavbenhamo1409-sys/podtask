# Podtask 2 — project brief

> **This folder is `podtask2`, the side experiment of Podtask ("test").**
> Copied on 2026-11-28 from `../podtask` (commit 3d2dfb7, the version live at
> podtask.org at the time). The experiment must never affect the main product.
>
> | | Main product | Experiment (this folder) |
> |---|---|---|
> | Folder | `../podtask` | `podtask2` |
> | Git branch (repo eliavbenhamo1409-sys/podtask) | `main` | `test` |
> | Vercel | project `podtask`, Production | same project, Preview of branch `test` |
> | Address | https://podtask.org | https://test.podtask.org |
> | Supabase | `jxlrpewoqikpswxmtdma` | **the same one** |
>
> - Work on local branch `test` only (there is no local `main`). Push only
>   `test`: `scripts/deploy.sh` pushes `test:test`, and `.git/hooks/pre-push`
>   refuses any other ref. Never push to `main`, never create a local `main`,
>   never merge into `main` from here, never remove or bypass the hook.
> - Never edit files in `../podtask`.
> - **The Supabase backend is the production one**: same database, auth
>   users, storage and edge functions as podtask.org. Changes in this folder
>   are web-app code only. Do not deploy edge functions, apply migrations or
>   write data from here unless the user explicitly says so for that change.
> - Because the edge functions are shared, the experiment's web code has to
>   stay compatible with what `main` deploys. To pick up the main product's
>   latest work: `git fetch origin && git merge origin/main` on `test`
>   (pulling main INTO test is fine; the other direction is never done here).
>   Last synced 2026-11-28 at c86e114.
> - `git stash list` holds a half-done snapshot of interview-room edits that
>   another session had in `../podtask` at copy time. That work has since
>   landed on `main` (aff573d, c86e114) and is merged here, so the stash is
>   superseded; it is kept only as a safety copy.
>
> **Delete the experiment** (only when the user asks):
> 1. `git push origin --delete test` (the hook allows it; this also stops the
>    Preview builds).
> 2. Vercel → project `podtask` → Settings → Domains → remove `test.podtask.org`
>    only (never touch `podtask.org` / `www.podtask.org`).
> 3. Delete this folder.
>
> **Promote the experiment into the main product** (only when the user asks):
> never from this folder (the hook blocks `main`). Use a fresh clone in the
> scratchpad (not `../podtask`, other sessions work there), merge
> `origin/test` into `main` **without** this folder's podtask-only files
> (`CLAUDE.md`, `MCP_DEPLOY_POLICY.md`, `scripts/deploy.sh`: restore those
> three from `main` before committing), gate, then main's `scripts/deploy.sh`.
> Done once on 2026-11-29 (4aa9ac1): the Live engine is now in podtask.org
> too, **opt-in** at podtask.org/test (stored per browser, `/test?off`
> switches back); everyone else stays on Realtime. When merging `main` back
> into `test`, keep this folder's three files (git takes main's copies).
>
> **Delete the main product instead** is a much bigger, user-confirmed step
> (domain, Vercel project, Supabase); never do it from a short instruction.

**What it is:** a Hebrew-first (he/en UI) web app where a student uploads an academic
submission (PDF/DOCX/TXT) and is then interviewed about it, live and by voice, by an
AI "podcast host" (אריה / Aria). The interview itself runs in a language the student
picks in the lobby (he / en / ar, `interviews.language`); the host speaks, listens and
is transcribed in that language only. The goal is to gauge how well the student
understands their own work. After the interview the system scores the answers and
produces a report for the lecturer. The **student studio** and a first
**lecturer dashboard** (`/[locale]/lecturer`: courses, assignments, roster,
interview reports with integrity signals) are built; admin has no UI.

**Live (experiment):** https://test.podtask.org (Vercel Preview of branch
`test`)  ·  GitHub: eliavbenhamo1409-sys/podtask, branch `test`  ·  Supabase
project `podtask` (ref `jxlrpewoqikpswxmtdma`, region ap-northeast-1),
**shared with the main product** (https://podtask.org, branch `main`).

**Deeper map:** `ARCHITECTURE.md` (pipeline, the four status vocabularies, modes,
interview room, data layer, known issues). Edge functions: `supabase/functions/README.md`.

## Stack
- Next.js 16 (App Router, `app/[locale]/…`), React 19, TypeScript strict,
  Tailwind 3 (tokens mostly live in `styles/globals.css`), framer-motion,
  next-intl (`lib/i18n/messages/{he,en}.json`, locale prefix always).
  `@tanstack/react-query` is mounted as a provider only. No Radix/shadcn, no
  zustand, no form library — the UI is hand-written primitives in `components/podtask`.
- Supabase: Postgres (17 tables: profiles, institutions, courses, assignments,
  submissions, document_parses/chunks/analyses, interviews, interview_plans,
  interview_messages, answer_evaluations, reports, …), RLS, Storage, Auth
  (admin-created username+password accounts, student / lecturer login tabs,
  guest via `create-guest-session`; `ARCHITECTURE.md` §8 "Accounts and sign-in").
- Supabase Edge Functions (Deno) in `supabase/functions/`:
  `prepare-submission` (parse → analyze → question pool + seeded plan → interview row),
  `interview-control` (consent / start-resume / telemetry / host flags, service role),
  `create-realtime-session` (mints an OpenAI Realtime session, `gpt-realtime`,
  transcription `gpt-4o-transcribe`, system prompt from
  `_shared/realtime-instructions.ts`), `save-interview-message`,
  `complete-interview` (idempotent + server-side integrity analysis),
  `grading-worker` (the grading engine v2: `_shared/grading/*`, durable
  `grading_jobs` queue, versioned `grading_runs`, capacity gate; see
  `ARCHITECTURE.md` §9), `generate-report` / `evaluate-answer` (thin
  re-queue wrappers), `create-guest-session` (service-role, unauthenticated
  by design, rate limited). `_shared/providers.ts` is dormant mock code.
- **GPT-Live voice engine (this experiment, `ARCHITECTURE.md` §10):** a second
  engine next to Realtime. `live-session` (new edge function; nothing else was
  redeployed) creates a `gpt-live-1.1` session over WebRTC with `gpt-6.2-sol`
  behind it through Responses delegation (the "interview director":
  follow-ups, contradictions, memory, `flag_answer`, ending). Prompts:
  `_shared/live-instructions.ts`. Browser: `lib/realtime/live-core.ts` (pure,
  tested in `tests/realtime/live-core.test.ts`), `live-adapter.ts`,
  `live-directives.ts`, `voice-adapter.ts` (engine choice:
  `NEXT_PUBLIC_REALTIME_ADAPTER=live`, or `?voice=live|realtime|default` per
  browser; Arabic and any Live refusal fall back to Realtime). After deploying
  `live-session` run `node scripts/live-selfcheck.mjs`.
- OpenAI via `_shared/openai.ts`: gpt-4.1-mini for parse/analyze/plan, gpt-4.1
  for scoring. Two secrets: `openai_realtime` (create-realtime-session) and
  `openai_realtime2` (everything else).
- Flags live in `lib/env.ts`: `MOCK_MODE` (**mock is the default**; only
  `NEXT_PUBLIC_MOCK_MODE=false` enables Supabase) and `REALTIME_ADAPTER`
  (`NEXT_PUBLIC_REALTIME_ADAPTER=openai` for real voice on Realtime, `live`
  for real voice on GPT-Live). Non-UUID demo ids
  always stay on mock (`isUuidLike` in `lib/utils.ts`).

## Student flow (routes under `/[locale]/student`)
dashboard → assignment details → upload → `submissions/:id/processing`
(invokes `prepare-submission`, subscribes/polls) → lobby → consent (integrity
notice, recorded server-side) → mic-test (mic + camera check; for he/ar
interviews also "how should Aria address you", masculine / feminine, kept in
sessionStorage and sent to the host as a room note on both engines; on
Realtime the note's echo is stored as a `directive_echo` row like every note:
`lib/student/address-form.ts`, `addressFormRule` in `host-directives.ts`) →
`interviews/:id` (page calls `interview-control` start; WebRTC to OpenAI
Realtime, 5 planned questions chosen server-side from a pool of 12, host
announces the ordinal, calls `finish_interview` only after saying goodbye;
camera self-view, activity telemetry, gentle silence nudges, own-words prompt,
`flag_answer`) → `interviews/:id/complete` (score card, rubric, transcript).
Integrity design and trust model: `ARCHITECTURE.md` §8. Also
`student/self/new` for self-initiated assignments (personal course per
institution), history, profile, help.

**Ocean (podtask2 default, `/test` browsers): one prep screen.** Processing,
lobby, consent and mic-test are a single page, `submissions/:id/prepare`
(`prepare-client.tsx`, `lib/student/use-device-check.ts`): a calm navy Aria
panel (reading progress, topics, plan, a "tips" window) and three numbered
steps, one short line and one action each: 1 mic + camera (+ test clip),
2 language + address form, 3 the acknowledgement (full notice in a
`<dialog>`). The step to do now has a teal ring, a done step the yellow
check; the bar names the next action and holds the one "enter" button. Choices made before the
interview row exists are written when it does (language) or on enter
(consent, camera exemption, address form). In Ocean the four old routes
redirect there; default-skin browsers keep them. The page fits the window:
`lib/hooks/use-fit-to-screen.ts` sets a CSS `zoom` (0.8..1, from 960px wide).

## Working rules
- Visual identity: `DESIGN.md` (the Ocean skin, opt-in via `/test`, default on
  test.podtask.org). Ocean changes must never alter what default-skin
  browsers see; mechanics in `ARCHITECTURE.md` §11.
- Gates: `npm run check` (tsc + eslint) and `npm run build`. The grading
  engine and its migration have tests: `cd tests && npm install && npm test`
  (node --test + pglite). `bench/` (grading accuracy / model comparison) and
  `load/` (queue + concurrency) run on mocks by default. Do not land
  behaviour changes in the interview room without a live run.
- Keep `lib/realtime/host-text-heuristics.ts` and `lib/realtime/host-directives.ts`
  in sync with the prompt in `supabase/functions/_shared/realtime-instructions.ts`
  (ordinals, farewells, system-note kinds) for all three interview languages.
- Student transcripts go through `lib/realtime/student-text-guard.ts` before they
  count as answers; rejected turns are `discarded_utterance:<kind>` system lines.
- Hebrew copy uses feminine second person by default.
- `podtask 2/` is the original static HTML design prototype, not app code.
- Project skills for agents are in `.agents/skills/` (Supabase, Postgres).

## Deploying (experiment, do this after every completed change)
- **Web app → Vercel Preview (branch `test`):** a push to `test` of the
  podtask repo builds a Preview deployment in the same Vercel project, served
  on https://test.podtask.org. Commit explicitly, then run `scripts/deploy.sh`.
  It refuses unless on `test` with a clean tree, runs `npm run check`, pushes
  `test:test`, polls the Vercel status on GitHub and prints the URL.
  `scripts/deploy.sh --wait-only` just waits on HEAD. The local Vercel CLI
  token is expired; do not rely on `vercel deploy`. Preview builds use the
  Vercel env vars scoped to Preview; without `NEXT_PUBLIC_MOCK_MODE=false`
  there the experiment runs in mock mode (no Supabase).
- Local dev: `.claude/launch.json` → `podtask2-dev` (port 3300, mock) and
  `podtask2-live` (port 3500, `.env.local`, real Supabase).
- **Edge functions and migrations: not from here by default.** The only
  Supabase project is production (`jxlrpewoqikpswxmtdma`), so
  `deploy_edge_function` / `apply_migration` / data writes from podtask2 change
  the live product. Ask the user first, every time. If podtask2 gets its own
  Supabase project later, update this section. (When deploying to production
  is approved: include the `_shared/*` files the function imports, and read
  `supabase/functions/README.md` first, because the deployed
  `create-realtime-session` and `generate-report` differ from the repo.)
