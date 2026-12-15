# English Unit: implementation status

| | |
| --- | --- |
| Status | The state of the unit on 2026-12-08, at commit d7e2059, which added this file. The commits after it changed only this file, until one reorganised the bars and the student's home (`STUDENT-DASHBOARD.md`, sections 1 and 3; `DESIGN-SYSTEM.md`, section 4), and 1442ff1 connected Aria's live voice and a natural reading voice in code (section 3); c6c0733, ff835ea and 8b51c63 then made her open the conversation before anything is read and took a meeting no screen can hold out of the home's next step; 2ba91ff fixed five defects of the room that a browser run against a local stand-in for the voice provider showed (section 6); c8e8d90 and dadac96 made a simulation play recordings made in advance in Aria's voice, by the owner's decision (sections 2, 3 and 7); 148beda connected a real transcription and assessment in the development world only, with the developer's own key (sections 2, 3, 6, 7 and 8); 1082b7f made Aria lead learning and practice in conversation, by the owner's decision, and fixed what her first conversations with the provider showed, in the development world (sections 2, 6, 7 and 8); 348264a has the screen read a step that Aria's voice left unpresented when it failed for good, and tells a connection that opens after a clip that the clip was watched (sections 6 and 8). **Deployed on 2026-12-15** (section 5): `test` pushed at 18ab3f1, the migration applied to the production project, the `eu` function deployed (v1), and the owner's account made the first unit administrator. The same day, by the owner's decision (a page of the existing site, not a new address), the unit alone went to production: **podtask.org/englishunit** (`main` f02886c: the unit's own folders, the new `_shared/pedagogy` / `_shared/grounding` / `grading/pedagogy.ts` files its imports need, two optional fields in `grading/types.ts`, and `allowImportingTsExtensions`; nothing else of `test`). The built-in bank was installed the same day, at the owner's request, by a script proved equal to the installer (section 5). Later that day, by the owner's decision ("use podtask's API in the meantime"), `eu` v2 (0fade21) gives Aria's voice the main product's GPT-Live key `openai_realtime` while `EU_OPENAI_API_KEY` is unset (section 7, item 13), and the unit's pages call the function in the database's own region (8e6cbc3, on `main` as d9c7760): actions that took 3 to 20 seconds take 0.4 to 1.6 (section 6). Not done yet: nobody has heard the voice in production (the one account that practised there, a test student, has no AI consent, so the device read to her; section 7, item 17), and no person has played, published or approved the Part C clips. test.podtask.org is not attached to a deployment (Vercel answers `DEPLOYMENT_NOT_FOUND`) and is not needed for the unit. |
| Verified against | The code, the test runs and the hand checks named in each section, and the other documents of this folder (section 9) |
| Code described | Everything the unit adds: `supabase/functions/_shared/english-unit/`, `supabase/functions/eu/`, `supabase/migrations/20261207000001_english_unit.sql`, `app/[locale]/englishunit/`, `app/api/eu-dev/`, `components/english-unit/`, `lib/english-unit/`, `lib/i18n/messages/english-unit/`, `public/english-unit/`, `tests/english-unit/` |
| Open items | Sections 3 to 7 |

## 1. What a visitor sees

**Today (2026-12-15):** the unit is at podtask.org/englishunit (production, `main` f02886c) on the live backend (section 5); its development page and API answer 404 there. A browser signed in to an account the unit gives no role (a guest) saw "this account has no access to this area … talk to your teacher": both browsers that showed it on 2026-12-15 (the owner's and the agent's pane) held guest sessions (`…@guest.podtask.app`), the owner's again that evening, and no real account lacks the profile e-mail the role rule reads. Since that evening (test 8e46c38, main b7d9690) a guest sees "you're signed in with a guest account" and a sign-in button (seen on podtask.org in both languages): the pages apply the platform's guest rule to the session only to choose the words (`lib/english-unit/guest.ts`; the function still refuses), and the main site's sign-in keeps `next` for the unit's pages as it does for /student and /lecturer (the live page holds `/he/englishunit` and drops `/he/englishunitx`). That signing in then comes back to the unit is by the code, not seen: nobody has signed in since. By the code too, and also unseen, a lecturer or administrator who reads the notice records her own consent to AI processing (basis `staff`, `student-account.ts`), so the owner's own account should get Aria's API voice without a guardian; it would be the first live voice in production. The `test` Preview build of 8e46c38 failed on Vercel (cause unknown: no access to its logs); the same code built locally, and as main on Vercel. On a local server on the real project (`podtask2-live`, port 3500), a signed-in student got her real first screen from the `eu` function; the first call after the function sleeps took about 5 seconds (longer than the 3.5 second server prefetch), so the browser fetched the view itself. Since the bank was installed, her home offers Part A and Part B ("you have not practised this part yet", with a way in; a practice page first asks her units, as for anyone not yet onboarded) and Part C says no clip is available at her level: its clips wait for an editor. Later that day the same test student went through a whole practice there against the live function (`eu` v2): she onboarded (5 units, grade 12), read the notice, opened Part A practice, was offered two real sets of the bank, chose one, and recorded a 43-second answer from a stand-in microphone (an operating system voice played into the track the room takes); the recording was uploaded to `eu-recordings` (1.39 MB WAV) and the answer submitted ("the answers were saved; results will appear when the assessment is done": no automatic assessment is wired and she is in no class, so it waits: her results page says a teacher will check it). With no AI consent on record she had no live voice (`voice_engine` none) and the device read the sets; a guardian link was made and opened, but no consent was recorded (the agent's own safety check refused to record a parent's approval; section 7, item 17). Nobody has been seen signed in on podtask.org itself with a real account; a guest there sees "no access", now answered from Tokyo.

**Today (2026-12-16):** the owner signed in on podtask.org with his own account on the night of 2026-12-15 (22:19 UTC), after his password was set again through Supabase Auth's admin API from a one-time page on his own computer that he typed into (the site has no reset page; an earlier attempt from a terminal had stored a mistyped password). He signed in with the student tab and reached the unit, and two minutes later opened the first class in production (5 points, grade 11), but the unit had taken him to the teacher's area: its address sent every account with the teacher role there, whatever the tab, and he asked for one username and password that open teaching or practice by the tab he picks. Since test 440a55e (main 6133c3b) the tab decides (`STUDENT-DASHBOARD.md`, section 1): the login page records it at every sign-in (the lecturer tab, the teacher's area; the student tab, practice) and clears it when it opens, the bars link a teacher between her area and practice ("Practice area", "Teacher area"), each link recording the area it leads to, and with nothing recorded the address keeps the old way. A preference in the browser (`lib/english-unit/area-choice.ts`, localStorage `pt_eu_area`, 8 tests), never a permission: the function still decides by role. Seen in the development world as the unit administrator (the owner's roles), a teacher and a student, on desktop and at 360 px, in both languages; on podtask.org (main 6133c3b) the login page, opened from a guest's unit page, cleared a choice left in the browser, and the guest's page is unchanged. That a real sign-in records the tab is by the code: nobody has signed in since. His account has no student row and no consent yet: he has not practised, so Aria's API voice in production is still unheard.

**A production build of this code** (`next build`), deployed as it is,
serves every route under `/englishunit`. With no unit backend, every page
that needs data shows the unit's "not connected" state (in English: "The
unit is not connected in this environment yet", then "The screens are
ready, but the unit's server has not been switched on here. Nothing was
saved and nothing was lost."). Observed on 2026-12-08 on a production build
of 575c87d served by `next start` with no environment file: the student
home, a practice page, the teacher's area, the content area and the
guardian's page all showed that state, with the student's tabs above it;
the development page and the development API answered 404, and no page
carried the development world's marker string (which a clean build of
d7e2059 also does not contain). With Supabase configured but no `eu`
function, the code turns the gateway's answer into the same state; that
case was read from the code, not run. Nothing is faked and no demo data is
served.

**Once the migration is applied and the `eu` function deployed**, with no
AI provider connected, a visitor gets a working unit with these limits: the
device's own voice reads the questions; answers are recorded, measured by
code (length, loudness, clipping and where there is speech) and wait for a
teacher's assessment; there is no written feedback; the bank is empty until
an administrator installs the built-in sets, after which Part A and Part B
can be practised with them (AI drafts nobody has reviewed); Part C and
simulations stay closed until people review and publish content
(`QUESTION-BANK.md`, section 3); a project is described by hand.

**With a voice key on the `eu` function as well** (its own
`EU_OPENAI_API_KEY` or, while that is unset, the main product's
`openai_realtime`: the production state since `eu` v2 on 2026-12-15), a
student with AI consent who read the current notice gets,
in learning and practice only, Aria's live voice, which leads the session
in conversation (she offers the sets, asks the questions and talks about
them: section 7, item 14), and the questions read in a natural voice when
she is not there or the student asks to hear them again
(`AUDIO-VISUAL-CONTRACTS.md`, sections 3 and 6). Everything else stays as
above. A simulation is still read by the device's voice,
until an administrator records its lines in advance; from then on a
simulation whose lines are all recorded plays those recordings to every
student, whatever her consent (`AUDIO-VISUAL-CONTRACTS.md`, section 3).

## 2. Built

The engine and the views each screen reads are covered by automated tests
(`ACCEPTANCE-TESTS.md`). The screens themselves have no automated test: they
were checked by hand in a desktop browser on the development world, where a
synthetic tone stood in for the microphone.

| Area | What | Main commits |
| --- | --- | --- |
| Scoring | The rubric registry for four and five points, the deterministic exam arithmetic, deductions and zero conditions, following S1 (`SCORING-RULES.md`, where twelve product decisions await confirmation) | 90b49db |
| Evaluation pipeline | Evidence located by code, a second evaluation for simulations, no averaging, proposed zeros, versioned and hashed runs; a teacher-assessed path without AI | 90b49db, 317c761 |
| Sessions | Learning, practice and the full simulation; the exam's clock with extra time; help recorded per answer; deleting an answer and recording again; resuming | 278752a, 19624a3 |
| The question bank | 61 Part A and 14 Part B sets, 3 Part C clips with 6 sets, all AI drafts; install, publish, review, versions | 19624a3, 9021a20, 042b3cd, cd209a3 |
| Student area | Home, practice pages, the room, results, simulation, project, progress, settings, the guardian's page | 1213be1, ceda21a, 1ff5bca, b795c49, 33aebec, db6e32a, and the commit that reorganised the bar and the home |
| Project | Facts kept only with a passage that proves them, her own words apart; the details she gives by hand | 95ca8dd, 33aebec |
| Recording and playback | The WAV recorder, signed uploads, a teacher's listening behind the audit log; the clip on YouTube's own player, with its captions | 1213be1, 5a2b85d, a740ac8, 9a78ba1 |
| Teacher area | Classes and join codes, the school's consent, the review queue and the answer page, decisions with their history, a student's and a session's page, accommodations, the school's own assessment, a printable Hebrew report | e1d404e, 4ca94d3, 96bdffb, 5a2b85d, 6fbe84b, dbf26d0 |
| Content area | The library, a clip's and a set's page, playing, publishing and approving, editing with versions, a new clip from its YouTube address | 042b3cd, 614ec78, cd209a3 |
| Learning profile | Evidence from assessed answers, levels named only after enough sessions, the next goal | 8921122 |
| Consent and privacy | The notice (version 2026.12.4, which names the voice's provider and says how a simulation is read), AI consent by a guardian or the school, the guardian link, deletion, the audit log | 317c761, 819a4a9, b795c49, 1442ff1, c8e8d90 |
| Database | 21 tables, the purge function and two private buckets, tested on Postgres | 3551e77, c8e8d90 |
| The server door | The `eu` edge function: token check, roles, scopes, service role | ba36344 |
| Aria's presence | The neural mind in the room and on the home, with its six states | 1213be1, fa15799 |
| Aria's live voice | In learning and practice, on GPT-Live: the server adapter, the room's connection, the turns between the screen and Aria (she opens the conversation and then leads it: she offers the sets, asks the questions and talks about them, in all three parts), a set chosen by voice, help by voice, captions, the student's switch, the timings; the fixed lines read in a natural voice where she is not in the room and behind "Hear again", with the device's voice behind it; a step she had not presented when her voice failed for good read by the screen; a voice in the development world with the developer's own key. Tested against stubs; the room walked in a browser against a local stand-in, and on 2026-12-09 against the provider itself: conversations with recorded sentences for a microphone, and the natural reading of sets, with nobody listening to either (sections 3 and 6) | dadf3c8, a6e1a4c, 1442ff1, c6c0733, 2ba91ff, 1082b7f, 348264a |
| Automatic assessment in the development world | Adapters for transcription and for the two evaluators, and the evaluators' instructions. In the development world, with the developer's own key, an answer recorded in the browser is transcribed and assessed for real; the seeds' answers keep their script. Tested against stubs, and run from a script on answers spoken by the operating system's voices (`EVALUATION-ARCHITECTURE.md`, section 16). Not wired in the `eu` function, and not calibrated | 148beda |
| The recorded voice of a simulation | A simulation's lines recorded in advance in Aria's voice and played to every student, with no call to a provider from her session: what is recorded, the administrator's action and its card in the content library, the two tables, one voice per simulation, the device's voice behind it. Tested against a stub, and walked in a browser against a local stand-in; nothing recorded with the provider (sections 3 and 6) | c8e8d90, dadac96 |

## 3. Built, but no provider connected or never run

In `supabase/functions/eu/index.ts` every AI service is null except Aria's
voice, wired with the function's own secret `EU_OPENAI_API_KEY` when it is
set and, until then, with the main product's `openai_realtime` (since `eu`
v2 on 2026-12-15, by the owner's decision: section 7, item 13). The
contracts, the checks around them and their tests exist; for the others
the services do not.

| Service | Built in | What is missing | What the user meets meanwhile |
| --- | --- | --- | --- |
| Live voice (Aria speaks and listens) and the natural reading of fixed lines | dadf3c8, a6e1a4c, 1442ff1, c6c0733, 1082b7f, 348264a | Wired in production since `eu` v2 (2026-12-15) with the main product's key (section 7, item 13), and never heard there: no student in production has AI consent. Still missing: a run with a real microphone and a person (on 2026-12-09 both ran against the provider in the development world, the conversation with recorded sentences for a microphone, and nobody listened to either: section 6), and the provider's terms and agreement | Without AI consent: the device's voice reads fixed lines; help is written |
| The recorded voice of a simulation | c8e8d90, dadac96 | The same secret, and then an administrator's recording, which sends the provider the wording of the approved sets, the confidential bank's included: its own approval (section 5, step 6). No recording has been made anywhere | The device's voice reads every simulation |
| Transcription and assessment | 90b49db, 317c761, 148beda | Wiring in the `eu` function, the owner's decision (section 7, item 16); before it, runs on real students' voices and a calibration against teachers' grades. The adapters and their instructions exist, and only the development world uses them | Answers measured by code; a teacher assesses |
| Written feedback | 8cb0939 | A feedback writer (what it writes is already checked by code before she sees it) | No written feedback |
| Project reading | 95ca8dd | A reading provider (planned to wrap the main product's document loader) | Upload is closed; she describes her project by hand |
| Clip analysis | 6c7c2ca | A model and its prompt; a button on the clip page | A clip an editor adds is analysed by a person; the three built-in analyses were drafted with AI help and wait for a person's check against the video |

## 4. Not built

- The screen for a first meeting with Aria (the engine has the `intro`
  session kind and its prompts; the home does not offer the meeting until
  a screen can hold it, and goes on to the next practice), and the first
  pedagogical snapshot it was meant to give.
- A live voice in a simulation: by decision no model takes part in an
  exam while it runs. Its fixed lines are played from recordings made in
  advance, or read by the device's voice (`ARIA-EXAM-MODE.md`).
- For the recorded voice: a step where a person listens to each recording
  and approves it before students hear it, and an action that discards
  one recording and makes it again (section 7, item 11).
- A report on a whole class (the report is per student).
- A screen for the audit log, and any export for research.
- The calibration bench and a place to keep calibration reports
  (`CALIBRATION-PROTOCOL.md`, section 12).

## 5. Deployment

Done on 2026-12-15, with the owner's approval: steps 1 to 4 below (step 2's
Preview environment not checked: no Vercel access; step 4's secrets not
set), and the `eu_staff` row of step 5 (the owner's own account).
Step 1: no Supabase GitHub integration (no Supabase check on the repository's
commits; the one preview branch is not tied to git). Step 3 went through the
Supabase MCP as one migration (`english_unit`, recorded under the version
MCP gives, not 20261207000001); a fingerprint of every column, constraint,
index, privilege, the function and the buckets matched a PGlite run of the
same file on the chain without the platform migration (production has
neither the platform migration nor its tables). The platform migration was
not applied. Step 4 used the CLI (`--use-api`); `EU_ALLOWED_ORIGINS` is not
set, so the defaults apply. A visitor's address is podtask.org/englishunit
(section 1), not test.podtask.org.

Step 6's install was done the same day, at the owner's request, while no
administrator's browser was signed in. Instead of the button, one SQL
script: the rows `content.install_builtin` writes, taken from a PGlite run
of the real installer over the production chain and inserted in the same
order with `jsonb_populate_recordset`, after a guard that refuses to run
over existing content; run with the CLI (`supabase db query --linked -f`).
A fingerprint of both tables (counts, and the md5 of every column but
`seq` in insertion order) matched the PGlite run: 3 clips (`f3131cc8…`)
and 81 sets (`dbc98a04…`), so the content page shows them installed, not
outdated. Its audit row names the actor `system`, not a person. Practice
now has 41 Part A sets for four units and 40 for five, and 14 Part B sets
for each; the Part C clips and their sets are installed unpublished. Left:
an editor playing, publishing and approving the Part C clips (which also
opens simulations), the voice secret, and steps 7 and 8.

Each step needs the owner's explicit approval, because the only Supabase
project is the production one (`DATABASE-CONTRACTS.md`, section 8):

1. A read-only check that no Supabase integration applies migrations on
   push.
2. Pushing the `test` branch (it also carries platform work that is not the
   unit's). The Preview environment must have `NEXT_PUBLIC_MOCK_MODE=false`
   and the Supabase variables, or the unit stays "not connected" there.
3. Applying the migration.
4. Deploying the `eu` function with every `_shared/english-unit` file it
   imports, and setting `EU_ALLOWED_ORIGINS` to the web app's addresses
   (the other values it reads are the ones Supabase gives every function).
   Aria's live voice and the natural reading stay off until the secret
   `EU_OPENAI_API_KEY` is set on the function: a separate step, only after
   a run in the development world with a real microphone and after the
   provider's terms and agreement (step 8). It is the unit's own key; the
   same provider account's limits may be shared with it. The recorded
   voice of a simulation needs the same secret, and one more step (6).
   On 2026-12-15, by the owner's decision (section 7, item 13), `eu` v2
   (0fade21) reads the main product's `openai_realtime` while
   `EU_OPENAI_API_KEY` is unset, so the voice is on in production before
   the development-world run with a real microphone and before step 8.
   The unit's pages call the function with
   `?forceFunctionRegion=ap-northeast-1` (`lib/english-unit/eu-endpoint.ts`).
5. Granting the first unit administrator: a row in `eu_staff` with the role
   `eu_admin`, which only the service role can write. No screen does it.
6. That administrator installs the built-in bank (`QUESTION-BANK.md`,
   section 9); then editors play, publish and approve content. Only then,
   and only with the owner's approval for it, the administrator records
   the simulation's lines from the card in the content library: it sends
   the provider the wording of the script and of every approved set a
   simulation may use, the confidential bank's included, and writes the
   recordings to the production database. Until it is done, and again for
   every set approved or changed afterwards until it is recorded, the
   device's voice reads the simulations that use it.
7. A first run against the real project (the `eu` function has no
   self-check of its own) and the main product's regression checks
   (`DATABASE-CONTRACTS.md`, section 8).
8. The legal review and the provider agreements (`PRIVACY-AND-SECURITY.md`,
   section 13), before any real student uses it.

## 6. Never verified

- Any real feedback, voice or analysis model. Speech and assessment models
  ran on 2026-12-09, from a script and through the development world's own
  path in a separate process, on answers spoken by the operating system's
  voices (`EVALUATION-ARCHITECTURE.md`, section 16): no answer has been
  recorded for them in a browser, how they hear and grade a student's real
  voice is unknown, and nothing was calibrated.
- The results page while a real assessment runs. It keeps looking for two
  minutes since 866e889, a change type-checked and reasoned through against a
  run where a second request found the first one's claim; it has not been
  walked in a browser.
- Aria's live voice with a person, and the natural reading with a
  listener. On 2026-12-09 the room talked with GPT-Live for the first
  time, in the development world: nine sessions in a desktop browser, in
  learning and practice of Parts A and C, with recorded English sentences
  played into a stand-in microphone and her side read from the data
  channel (`AUDIO-VISUAL-CONTRACTS.md`, section 8, item 1, lists what was
  walked). That showed the request as the provider takes it, the WebRTC
  connection, the events on its data channel, the delegations and both
  tools, and how she behaves in each mode; it found defects in her
  instructions and in the room's timing, fixed the same day (the same
  item lists them). It did not show how she sounds (her sound
  was off on the machine, nobody listened), how she hears a real student,
  or how often each fix holds: each was seen in one or two conversations,
  and what a model says varies. Part B, a second viewing of the clip, a
  personal topic, a retry and a phone were not walked. The natural
  reading ran against the speech service the same day, in two practice
  sessions with the conversation switched off: every line was played from
  a clip of the service and none by the device's voice, a new line
  arriving in 1.5 to 1.9 seconds. Nobody heard a clip, so that it says
  its line word for word, and how it sounds, are not known.
- The opening of a live conversation with a person waiting for it. In the
  runs of 2026-12-09 her hello came before anything was presented, its
  first word 2.4 to 2.8 seconds after the press that begins the session
  (three sessions, one desktop, one network), and the first step was given
  to her once the hello was over. What that wait feels like, and what it
  is on a phone or a school network, is not known.
- The live voice's panel with a person. With the provider behind it, it
  was drawn and used in a desktop browser on 2026-12-09 (the switch off
  and on, the captions, "Aria is speaking with you", and, with the
  connection cut from inside the page, "the connection dropped", the
  failure's message and "try again"); a real drop of the network was not
  seen, and a refusal only against the local stand-in. Its focus order
  and what a screen reader says of it were not checked.
- A voice that is wanted and cannot come, on a real network. On
  2026-12-09 the room was walked with the connection cut, or kept from
  opening, from inside the page: ten sessions in Parts A and C
  (`AUDIO-VISUAL-CONTRACTS.md`, section 8, item 1, with the times). Seen
  there: the 8 seconds a first step waits for a voice that never gets
  through; the screen reading a step she was cut off from, once her
  voice is given up; no second reading of a step she had presented;
  nothing read into a clip, and the step read when the clip is paused;
  and after a clip, the questions read in learning and not in practice.
  Each case was walked once on the code as it now is, on one desktop,
  with the sound off. Not known: what a school's network that
  blocks the voice does (whether its attempts fail at once or run to
  their limit, which decides between about 3 seconds of waiting and 8,
  and after a drop between 3 and 28: `VOICE-PERFORMANCE.md`, "When she
  cannot come"), what those waits are like for a person, and a phone.
  What the room knows when her voice goes is tested
  (`live-voice-core.test.ts`); the step's own decision to read and the
  line that says who presents are the screen's wiring, with no automated
  test.
- A simulation's room in a world where a voice is configured was walked
  on 2026-12-09: no panel, and nothing asked of the stand-in. (The
  development world has a clip, and a simulation that can start, only
  after a reset with the `review` seed.) After Aria came to lead learning
  and practice, a room without her was walked again (the two practice
  sessions above: the screen read every set aloud, as before); a
  simulation's room was not, and rests on that walk and on the tests.
- The recorded voice of a simulation against the speech service: no line
  has been recorded with it and no person has heard a recording. How a
  recording sounds, whether it says its line word for word, and how long
  and how much it takes to record a bank are unknown. In the browser walk
  a stub's hum stood for every clip (`AUDIO-VISUAL-CONTRACTS.md`,
  section 8, item 2).
- The device's voice in the room. In the walk of 2026-12-09 the test
  browser listed English voices and never spoke, so wherever the device
  was due the room showed the lines in writing. That fallback was seen;
  the device's reading was not heard.
- The voice targets (`VOICE-PERFORMANCE.md`): nothing is measured.
- Speed on a production build of the pages. The live function's own times
  were read from its logs on 2026-12-15: run in the region nearest the
  caller (eu-central-2, from Israel), a view took 3 to 5.1 seconds, reading
  the notice 9.3, the settings view 17.6 and onboarding 20.7, because each
  of an action's queries crossed to the database in Tokyo. Since the pages
  name the database's region (8e6cbc3), the same kinds of action took 0.4
  to 1.6 seconds, and the student's home reached a local browser in about
  1 second; the first calls after the function sleeps there took 2 to 3.2
  (her results page, opened after a pause, about 3.7 in the browser).
- A real microphone: no answer has been recorded through one, or in a real
  voice. In the browser checks a synthetic tone replaced the microphone; in
  the tests and the development seed, recordings are generated WAV files.
  On 2026-12-15 one answer went through the room's recorder to production
  storage, from a stand-in microphone playing an operating system voice
  (section 1).
- A real phone or tablet; a screen reader; an accessibility audit.
- Recording while a clip is on screen; the YouTube player's behaviour on
  phones; how long the undocumented way of hiding captions keeps working.
- The Postgres driver against a real server, and concurrent use.
- The `eu` function's entry file under Deno's own checker. On 2026-12-15 it
  type-checked with `tsc` (a scratch configuration with
  `allowImportingTsExtensions`), and v1 and v2 booted and answered in
  production; the two libraries it loads by address, the Postgres driver
  and the Supabase client, are not type-checked.
- A real print of the teacher's report (only print styles at A4 width).
- Any calibration, pilot or human rating (`PILOT-AND-VALIDATION.md`).

## 7. Decisions waiting for the owner

1. Learning can expose what a full answer to an approved set includes, and
   a simulation may use the same sets: leave them out of her simulations,
   or accept it (`PRIVACY-AND-SECURITY.md`, section 7).
2. Project upload opens only when a reading provider is connected. The
   alternative is to store documents now and read them later.
3. Whether a school's AI consent ends when the student leaves its class.
4. Whether printing a teacher's report is logged (cheap only before the
   migration is applied).
5. Whether "delete everything" may remove teachers' decisions, school
   assessments and consent records (a legal question).
6. Before connecting a clip analysis model: whether "may be played" also
   means "may be shown to a model", which holds for an embedded YouTube clip
   only if the model fetches the address itself.
7. The approved-first rule of simulations: with only the minimum of approved
   sets, every simulation at a level has the same Part A and Part B form.
8. The product thresholds listed in `SCORING-RULES.md` and
   `CALIBRATION-PROTOCOL.md`, section 6, which need confirmation.
9. In a simulation, YouTube's own title and "Watch on YouTube" link stay on
   the player and lead to youtube.com, where the clip's captions and
   transcript can be opened. The specification allows no transcript in an
   exam. Hiding them would take an overlay over YouTube's player; decide
   before simulations with Part C are used (`VIDEO-LIBRARY.md`).
10. Smaller rules as built, each to confirm or change:
    - the person who approves content may be the one who wrote it;
    - a failed player check does not take a clip out by itself;
    - approval is withdrawn only by rejecting the content;
    - a school's own assessment cannot be edited or withdrawn, and does not
      name the teacher who gave it;
    - an accommodation does not record which approval it rests on;
    - the second clip's played range (1:35 to 4:33) is a proposal.
11. Decided in December 2026, and built (c8e8d90): a simulation's fixed
    lines are played from recordings made in advance in Aria's voice, the
    same for every student, with no call to a provider from a student's
    session (`ARIA-EXAM-MODE.md`). What the decision leaves open:
    - whether the wording of approved sets of the confidential bank may
      be sent to the provider when they are recorded, and under which
      terms (`PRIVACY-AND-SECURITY.md`, section 13, item 2);
    - whether a person must listen to every recording and approve it
      before students hear it. Nothing of that is built, and no action
      discards one recording to make it again;
    - the approval for the recording itself in production (section 5,
      step 6).
12. The speech model after 2027-01-06, when the provider retires it. For
    the natural reading: another model, or the device's voice alone. For
    the recorded voice: lines recorded before then keep playing, and
    every set approved or changed after it is read by the device until
    all the lines are recorded again under a new recorded voice
    (`AUDIO-VISUAL-CONTRACTS.md`, section 8, item 3).
13. The voice's key. **Decided by the owner on 2026-12-15: the main
    product's key in the meantime** ("use podtask's API in the meantime"):
    `eu` v2 reads `openai_realtime` while `EU_OPENAI_API_KEY` is unset, so
    the unit shares the live interviews' OpenAI account, limits and bill.
    Still open, and still needed before real students: the provider's
    terms and a written agreement (`PRIVACY-AND-SECURITY.md`, section 13,
    item 2).
14. Who presents the questions in learning and practice. **Decided by the
    owner on 2026-12-09: Aria does, in conversation**, in all three parts.
    With her live voice in the room she offers the two sets and asks which
    the student would like (a set can be chosen by voice), asks the
    questions herself and talks about them; in learning she eases a
    question when the student is stuck, in practice she asks in the
    questions' own words and help stays on the record
    (`ARIA-MASTER-PROMPT.md`, "Aria leads"). The screen's word-for-word
    reading stays as the fallback whenever the live voice is not there
    (since 348264a also when it goes for good before she has presented a
    step), and behind "Hear again". What the decision gives up: with a
    live voice the student may first hear a question in Aria's words, not
    the written ones (in learning by design; in practice only if the model
    drifts), and no line is marked as it is said. What it keeps: the written
    wording is on screen throughout, the recorded answer is still the only
    thing stored and assessed, and a simulation is untouched (no model is
    in an exam).
15. The microphone when a session is entered again. With a live
    conversation on, the room asks for the microphone on entry, so where
    the browser remembers her permission it turns on without a press and
    her voice reaches the provider from then (muted while the screen
    reads, a clip plays or a practice answer is recorded). The alternative
    is one press ("continue the conversation") before it opens.
16. Whether the `eu` function assesses answers automatically, with the
    adapters of 148beda. It would send students' recordings and
    transcripts to the provider (item 13 applies to it too), and its grades
    are not calibrated. Before that, the nine decisions in the evaluators'
    instructions need confirmation (`EVALUATION-ARCHITECTURE.md`,
    section 16).
17. The natural reading for a student without AI consent. It is held to
    the live voice's gate (`readingBlocker` in `student-voice.ts`), so
    without consent the device's voice reads, although only the line is
    sent to the provider; the notice keeps the promise simple ("no model
    hears anything without that consent"). On 2026-12-15 the owner heard
    the device's voice in the test run and asked why it was not the API's;
    the agent asked whether to open the reading to every student (which
    needs the notice's "voice" item reworded and its version raised, so
    every student reads it again) and whether to record a test guardian's
    approval on the test account, which its own safety check would not
    do on its own. Not answered yet.

## 8. Gates and running it locally

At commit 348264a (2026-12-09):

- `cd tests && npm test` (the whole test package: grading, pedagogy,
  grounding, the unit and SQL): 632 tests, all passing. The unit's own
  suite (`npm run test:english-unit`) is 521 of them; 176 of those run the
  engine's suites again on Postgres with the real migration chain.
- `cd tests && npm run check:english-unit` (the engine on its own, then with
  the tests): no errors.
- The app's type check over `app/`, `components/` and `lib/`, and the
  linter on the unit's folders under them: no errors. (The linter's
  configuration leaves out `supabase/functions/` and `tests/`. The engine
  check above covers `_shared/english-unit/` and the tests, but not the
  function's own entry file, `supabase/functions/eu/index.ts`, which needs
  Deno; it has not been type-checked or run, section 6.)
- On a clean copy of 348264a: the tests above, `npm run check` and
  `next build` all passed, and the build output contains neither the
  development world's marker string, nor the name of the development key,
  nor anything of the evaluators' adapters (their prompt version, tool
  name and transcription model were looked for), nor Aria's instructions
  (five phrases of theirs were looked for). The room's own side of the
  conversation is in it, as it has to be: the names of the two tools and
  the wording of the room's notes. The build passed on its second run.
  The first stopped with 30 Turbopack errors in `next/font/google` (for
  the Manrope font; on a clean copy of 1082b7f the same happened, for
  Heebo, and the second run passed there too). The fonts are loaded in
  `app/[locale]/layout.tsx`, which these commits do not touch; the cause
  was not established.
- `npm run check` and `npm run build` fail in the working folder these
  commits were made in, because its `tsconfig.json` (changed by local
  development servers, and not part of these commits) includes generated
  types of other build folders that point at routes which no longer exist.
  These are not errors in the source.

Locally, without Supabase, run the development server exactly so:
`NEXT_PUBLIC_MOCK_MODE=true NEXT_PUBLIC_REALTIME_ADAPTER=mock EU_DEV_GATEWAY=memory NEXT_DIST_DIR=.next-eu npm run dev -- --port 3310`,
and open `/he/englishunit`. The explicit `NEXT_PUBLIC_MOCK_MODE=true`
matters: the development server also reads a local `.env.local`, which may
point the rest of the app at the production Supabase project.
`NEXT_DIST_DIR` keeps this server's build folder apart from other servers
in the same folder. A development bar switches between test people: four
students (one on her first visit), two teachers (one with no school yet),
a content editor, an administrator, and signed out. The world lives in
memory and can be reset, empty or with a seed (`review`: answers waiting
for the teacher and a finished simulation, and the approvals a
simulation needs at 5 units, so a student at that level can start one;
`project`: a script that reads plain-text project documents). None of it
is served by a production build.

With the developer's own key in `.env.local` (`EU_DEV_OPENAI_API_KEY`, the
key that also gives Aria her voice there), an answer recorded in the
browser is transcribed and assessed for real (`EVALUATION-ARCHITECTURE.md`,
section 16): the results show what was said and grades given on it, after
about 15 to 40 seconds of "being assessed". Only a student with AI consent
on record (Lior) is assessed. The seeds' answers keep the script, and so
does an answer recorded in a world that was already running before
148beda. That path was run in a separate process, with a recording
uploaded the way the browser uploads it; no answer has yet been recorded
for it in a browser.

## 9. The documents

The 27 documents the specification asks for, and two more. A commit named
in a row is the last one that changed that document; "new" means it is
added by the documentation commit of 2026-12-08.

| Document | Status |
| --- | --- |
| `PRODUCT-VISION.md` | Statement of intent; a table of how far the build is from it |
| `OFFICIAL-SOURCES.md` | Verified against each official file on 2026-12-07 |
| `SOURCE-TRACEABILITY.md` | Official rules verified page by page; product decisions listed, not confirmed by any authority |
| `COBE-SPECIFICATION.md` | Checked against its pages on 2026-12-07; section 10 updated on 2026-12-08 (deleting an answer is built) |
| `RUBRICS-B1-B2.md` | Partly verified: weights, bands and descriptors agree with S1; open items |
| `SCORING-RULES.md` | Partly verified: every official line agrees with S1; twelve product decisions await confirmation |
| `SCORING-EXAMPLES.md` | Printed by the engine at 317c761; the two full examples reproduce the Ministry's calculator |
| `CALIBRATION-PROTOCOL.md` | A protocol; nothing carried out (its state section is of 2026-12-07) |
| `EVALUATION-ARCHITECTURE.md` | Describes the pipeline as built on 2026-12-07; sections 14 (not built yet) and 15 (gaps: four fixed, one partly) updated on 2026-12-08 |
| `ARIA-MASTER-PROMPT.md` | Written with its code; updated for GPT-Live after 1442ff1 and 8b51c63, and on 2026-12-09 for Aria leading the session. Its Live text was used by the provider that day and changed by what it showed ("What the provider showed") |
| `ARIA-LEARNING-MODE.md` | Written with its code; updated for the live voice after 1442ff1 and c6c0733, and on 2026-12-09 for Aria leading the conversation |
| `ARIA-PRACTICE-MODE.md` | Written with its code; updated for the live voice after 1442ff1 and c6c0733, and on 2026-12-09 for Aria leading the conversation |
| `ARIA-EXAM-MODE.md` | Written with its code; updated after c8e8d90 (a simulation is read from recordings made in advance, or by the device) |
| `QUESTION-TAXONOMY.md` | A product design, implemented and tested; no teacher or inspector has reviewed it |
| `QUESTION-BANK.md` | New; every number printed by `tests/english-unit/bank-report.ts` |
| `PROJECT-INTELLIGENCE.md` | Written with its code (last at 819a4a9); no reading provider exists |
| `AUDIO-VISUAL-CONTRACTS.md` | Partly built; the live voice and the natural reading ran against the provider on 2026-12-09, the conversations with recorded sentences for a microphone, and nobody listened to either (section 8, item 1); what the room does when her voice goes was walked with the connection cut from inside the page, never on a real network; the recorded voice of a simulation was never run against the provider (walked in a browser against a local stand-in) |
| `STUDENT-DASHBOARD.md` | New; built and checked by hand on the development world |
| `TEACHER-DASHBOARD.md` | Written with its code (last at 819a4a9) |
| `DESIGN-SYSTEM.md` | New; three contrast pairs to fix before release |
| `NEURAL-INTERFACE.md` | Built for the room's real states, the live voice's included; not looked at with the provider's voice (the runs of 2026-12-09 read her words and the data channel, not the mind; it was seen in a browser with a local stand-in's tone) |
| `VOICE-PERFORMANCE.md` | Targets and the measures the room reports; nothing measured (a few times read from the logs of 2026-12-09 are given there, and are not measures) |
| `DATABASE-CONTRACTS.md` | New; tested on Postgres, not applied |
| `PRIVACY-AND-SECURITY.md` | New; no legal review |
| `ACCEPTANCE-TESTS.md` | No test covers a real model, a live voice against its provider, or a browser end to end (the runs against the provider of 2026-12-09 were by hand: section 6) |
| `PILOT-AND-VALIDATION.md` | New; a plan, nothing carried out |
| `IMPLEMENTATION-STATUS.md` | This file |
| `VIDEO-LIBRARY.md` (extra) | The clips and their review; written with its code (last at 6c7c2ca) |
| `RESEARCH-2026-12-07.md` (extra) | A research agent's report on the official sources, saved as it was produced (last at 19624a3); `OFFICIAL-SOURCES.md` is the checked list |

No document that states exam rules is marked verified as a whole while any
of its rules is unconfirmed.
