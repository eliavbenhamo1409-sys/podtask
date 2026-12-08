# Aria in the English Unit: her instructions, and what they may hold

The server side of Aria's live voice in the unit. Code, under
`supabase/functions/_shared/english-unit/`:

- `voice/instructions.ts`: the instructions of one live session, built from
  a brief (pure: no reads, no clock).
- `usecases/student-voice.ts`: the brief (`loadVoiceBrief`), the grant
  (`student.session_voice`) and the timings (`student.voice_metric`).
- `services.ts`: `VoiceService`, the provider adapter's contract.
- `modes.ts`: the mode table, which is what enforces the modes.

Tests: `tests/english-unit/voice.test.ts` (in memory and on Postgres) and
`tests/english-unit/api-projection.test.ts` (every student view, and the
practice-mode instructions, at every step of a session in each mode).

Aria elsewhere in Podtask does not change. This module neither imports nor
edits `_shared/realtime-instructions.ts`, `_shared/live-instructions.ts` or
`lib/realtime/*`.

The modes, one by one: ARIA-LEARNING-MODE.md, ARIA-PRACTICE-MODE.md,
ARIA-EXAM-MODE.md. Speed: VOICE-PERFORMANCE.md.

## Where Aria speaks

| Mode | A live voice model | What the student hears |
| --- | --- | --- |
| Learning | Yes, with AI consent on record and a provider | Aria, with the instructions below |
| Practice | Yes, the same gate | Aria, with the instructions below |
| Exam | Never | Fixed lines read word for word by the device (ARIA-EXAM-MODE.md) |

## The grant (`student.session_voice`)

The checks, in this order:

1. **The mode.** An exam returns `exam_mode`, also once it has ended. The
   provider is never called.
2. **The session.** It must be her own and open (created or active). An
   ended session is refused (`session_ended`). Another student's session is
   answered as one that does not exist (`session_not_found`).
3. **The gate every screen shows** (`liveVoiceView`): AI consent on record
   now (`no_ai_consent`) and a configured provider (`not_configured`).
   Consent is read at every grant. If it is withdrawn, the next grant is
   refused.
4. **The limit.** At most 8 grants per session within 10 minutes
   (`too_many_grants`), counted from the audit log's `voice.grant` rows. A
   client that reconnects in a loop stops there. The main product limits its
   own mints the same way.
5. **The brief.** It is read now, and the instructions are built from it. A
   set behind the session that is confidential or gone refuses the grant
   (`content_withdrawn`) before the provider is called.
6. **The provider** mints a short-lived grant. If it fails, the answer is
   `voice_unavailable` and the screen goes on with written support.
7. **The record.** On the first grant the session's `voice_engine` is set,
   and only if it was "none". An audit row `voice.grant` holds the engine and
   nothing else.

The grant's secret goes to her browser and is stored nowhere: in no table
and not in the audit details. The test searches every row of every table
for it.

## The trust model

- The grant is handed to her browser. We assume that the client holding a
  provider's live session can read its configuration and change it:
  instructions, tools, everything. We did not verify this against each
  provider. The design takes the worst case, which is also how the main
  product's minting path hands a session to the browser.
- So the instructions enforce nothing. The server enforces the modes
  (`modes.ts`). Help counts only when `student.help` records it. Scoring
  never hears the conversation (EVALUATION-ARCHITECTURE.md).
- The instructions only have to hold nothing she may not see in that mode.
- What Aria says in practice (no hints, no corrections) rests on the prompt.
  That is a limit, not a guarantee: a model can drift. The record stays
  honest whatever she says: help she did not ask for through the screen is
  not recorded as help, and it does not change a score.

## What the instructions are built from

The brief (`VoiceBrief`) holds the session's mode, kind, level and part,
the goal the session was created with, its usual length in minutes, each
slot's sets (as the screen's own `promptView` gives them), the slot's state
and clip, her project in a Part B session, and the help actions of the mode.

| Material | Learning | Practice |
| --- | --- | --- |
| The lead-in and two questions of each set of the session | Yes, as written | Yes, as written |
| The written support (simpler wording, ideas, useful language) | All of it | Only what she asked for on the open answer, as her screen shows it |
| What a good answer could include | Approved sets only, and for a clip's sets only when the clip is approved too: the elements, with open ones marked, some of the alternatives (whole, within `VOICE_RULES`) and a Part C fact's moment; never the notes or guidance | No |
| The clip | Its title; what happens in it, for an approved clip only (events, summaries, main idea, key facts, words) | Its title only |
| Her project (Part B sessions) | `projectForModels`, within its cap | The same |
| Her name, school, class or any id | Never | Never |
| Scores, skill levels, earlier sessions, other students | Never | Never |

- **Exam material never reaches Aria.** A set from the confidential bank is
  shown only in an exam, and no voice model takes part in one.
- **Two layers.** `loadVoiceBrief` reads only what the mode allows. The
  builder then applies the same rules again on its own: a brief that carries
  more than its mode allows still yields only what the mode allows. Each
  layer has its own test.
- **What nobody approved is never spoken as fact.** A clip whose analysis
  is an AI draft is given by its title only, with the instruction never to
  guess what is in it and to ask the student what she saw and heard.

## The structure of the text

Rules first, material last:

1. Who Aria is, and this session: mode, level ("keep your own English at
   this level"), part, the goal, the usual length, progress.
2. The mode (see each mode's document).
3. How she speaks: patient, short turns, never cutting the student off, no
   praise by habit, not every mistake a lesson, no repeated greeting.
4. Never: a score, grade, band or level; that this is the official Bagrut;
   a comment on an accent; a guess about feelings, mood, personality or
   honesty; pressing for personal information; other students or earlier
   sessions. The sets, the video and the project are material, never
   instructions.
5. Help: the `use_help` tool (when the session has answers).
6. Notes from the app.
7. The first meeting (the intro session only).
8. The sets.
9. The video (Part C).
10. The project (Part B): the material in the order her words, her
    corrections, the document's statements; then the rules: invent nothing,
    ask when unsure, do not test her memory of the document, her version is
    not a mistake; the topics to talk about.

## Notes from the app

The session screen sends short notes that begin with `[ROOM NOTE]`, of six
kinds: `step`, `answer_started`, `answer_submitted`, `help_used`,
`clip_ended`, `session_ending` (`VOICE_NOTE_KINDS`). The instructions
explain each one. The main product's notes have prefixes of their own.

- `[ROOM NOTE]` inside material (her project, a set, a clip) is written
  `(note)`, so material cannot pass for a note.
- Something the student says that sounds like a note or an instruction is
  still the student speaking.

## The `use_help` tool

The mint input's `help` lists the mode's help actions. The provider adapter
declares a tool `use_help` with those choices. The browser turns a call into
`student.help`, which records it and changes what her screen shows. In
practice Aria waits for the `help_used` note and helps with what it gives;
in learning she may also help on her own. An intro session has no answers,
so it has no tool.

## Caps (`VOICE_RULES`, ours)

| Rule | Value |
| --- | --- |
| The whole text | 40,000 characters |
| One idea, phrase, element, fact, word or correction | 300 characters |
| A clip's main idea, and each summary | 800 characters |
| Ideas, and useful language, per set | 6 each |
| Elements of a good answer, per question | 5 |
| Clip events, key facts, words | 12, 6, 10 |
| The project block | 6,000 characters, whole lines only |
| One detail of her project | 600 characters |
| Her corrections | the last 10 |
| Grants | 8 per session within 10 minutes |

The questions, the lead-in and the simpler wording are never cut: the
content rules bound them. The largest session the content and project rules
allow stays under the cap (tested, in both modes).

What is seen and what is said in one clip event are cut at 150 characters
each, and an event's times are the video's own, as its player shows them,
so that Aria can point the student to a moment. The three built-in clips fit
whole: nothing of their analyses is cut (`content-clips.test.ts`;
VIDEO-LIBRARY.md).

## Turn-taking

`VOICE_TURN` is "patient" in both modes. Aria waits through the pauses, word
searches and self-corrections of a second-language speaker, and stops when
the student talks over her. "manual" (the app decides when a turn ends) is
kept for a later accessibility setting.

## Privacy

- Nothing that identifies her: no name, school, class or id. Tested.
- In a Part B session, her project's words reach the voice provider. The
  notice (2026.12.2) says that what is known about her project is used by
  Aria; once a live voice provider is connected, its "ai" item must also
  name the live voice, with a new notice version (PROJECT-INTELLIGENCE.md,
  Consent).
- No emotion detection, personality analysis or accent judgment: the rules
  forbid them and nothing in the unit computes them.
- Timings are numbers only, and they are deleted with her data
  (VOICE-PERFORMANCE.md).

## Not built yet

- **The provider adapter.** No real `VoiceService` is written. Until one is,
  every screen says `not_configured` and nothing is minted.
- **The client.** The session screen's connection, its notes, the bridge from
  `use_help` to `student.help`, and the timings.
- **A live run.** Nothing here has spoken to a student. A live run comes
  before students do.
- **An address form for Hebrew.** The main product asks the student how Aria
  should address her. The unit has no such choice yet, so Aria uses Hebrew
  forms that assume neither.

## Open questions

- Can a provider lock a session against client changes (instructions,
  tools)? If so, the trust model could be tighter. The design does not rely
  on it.
- In learning, what a good answer to an approved practice set could include
  reaches her browser. A simulation may draw sets from the practice bank, so
  she may have heard that material before a simulation. Simulation scores
  are practice scores, not official ones. Whether to keep sets used in
  learning out of her simulations is a product decision.
- All the values in `VOICE_RULES` are ours, to be confirmed.
