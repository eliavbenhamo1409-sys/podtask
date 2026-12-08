# Aria in the English Unit: her instructions, and what they may hold

The server side of Aria's live voice in the unit. Code, under
`supabase/functions/_shared/english-unit/`:

- `voice/instructions.ts`: the prompts of one live session, built from a
  brief (pure: no reads, no clock). On GPT-Live these are three texts: the
  voice's instructions, the prompt of the reasoning model behind the voice,
  and the message that has Aria open the conversation (`buildVoicePrompts`).
- `voice/notes.ts`: the notes the room sends during a session, shared with
  the room's code so the two never drift apart.
- `voice/live-provider.ts`: the GPT-Live adapter; `voice/reading-provider.ts`:
  the natural reading of fixed lines; `voice/recorded.ts`: a simulation's
  lines, recorded in advance with that reading and played from the unit's
  own store.
- `usecases/student-voice.ts`: the brief (`loadVoiceBrief`), the grant
  (`student.session_voice`), a fixed line read aloud (`student.read_aloud`)
  and the timings (`student.voice_metric`).
- `services.ts`: `VoiceService` and `ReadingService`, the adapters'
  contracts.
- `modes.ts`: the mode table, which is what enforces the modes.

The room's side (the connection, the turns between the screen and Aria,
what the student controls) is in `AUDIO-VISUAL-CONTRACTS.md`, section 6.

Tests: `tests/english-unit/voice.test.ts` (in memory and on Postgres),
`tests/english-unit/voice-live.test.ts` (the Live adapter and its prompts,
the reading, on a stub of the provider) and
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
| Learning | Yes, with AI consent on record, the current notice read and a provider configured | Aria, with the instructions below; the sets are read by the screen, word for word, in a natural voice |
| Practice | Yes, the same gate | The same |
| Exam | Never | Fixed lines, word for word: played from recordings made in advance in Aria's voice, or read by the device. No model is in the room (ARIA-EXAM-MODE.md) |

## The grant (`student.session_voice`)

The checks, in this order:

1. **The mode.** An exam returns `exam_mode`, also once it has ended. The
   provider is never called.
2. **The session.** It must be her own and open (created or active). An
   ended session is refused (`session_ended`). Another student's session is
   answered as one that does not exist (`session_not_found`).
3. **The gate every screen shows** (`liveVoiceView`): AI consent on record
   now (`no_ai_consent`), the current notice read (`notice_not_read`; the
   notice names the provider) and a configured provider (`not_configured`).
   Consent is read at every grant. If it is withdrawn, the next grant is
   refused.
4. **The limit.** At most 8 grants per session within 10 minutes
   (`too_many_grants`), counted from the audit log's `voice.grant` rows. A
   client that reconnects in a loop stops there. The main product limits its
   own mints the same way.
5. **The offer.** On GPT-Live the browser sends its WebRTC offer with the
   request; one that sends none is refused (`sdp_required`).
6. **The brief.** It is read now, and the prompts are built from it. A
   set behind the session that is confidential or gone refuses the grant
   (`content_withdrawn`) before the provider is called. A grant handed out
   in this session before means the connection dropped: Aria is told to
   come back in a few words, not to greet again.
7. **The provider.** On GPT-Live the adapter opens the session with the
   browser's offer and the grant is the provider's answer (its SDP and the
   session's id): no key and no secret reach the browser. If it fails, the
   answer is `voice_unavailable` and the screen goes on with written
   support.
8. **The record.** On the first grant the session's `voice_engine` is set,
   and only if it was "none". An audit row `voice.grant` holds the engine and
   nothing else.

The grant goes to her browser and is stored nowhere: in no table and not in
the audit details. The test searches every row of every table for it. (The
contract also allows a Realtime engine, whose grant is a short-lived client
secret; no adapter for it is wired, and the room speaks GPT-Live only.)

## The trust model

- The session belongs to her browser's connection. On GPT-Live the adapter
  closes what that connection may do: its data channel may add a note, mute
  her microphone, answer a help call and close; it may not replace the
  prompts or the tools, and it is not sent the session's configuration
  (`LIVE_CLIENT_EVENTS`, `LIVE_SERVER_EVENTS`). We did not verify against
  the provider that these lists hold in every case, so the design still
  takes the worst case: a client that can read and change everything.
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
  shown only in an exam, and no voice model takes part in one while it
  runs. (Its lines can be recorded in advance by a speech synthesis, which
  is sent each line's text once and writes no word: `ARIA-EXAM-MODE.md`.)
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
5. Help (when the session has answers). On GPT-Live also: turns (stop when
   the student talks over her, almost no backchannels, silence while the
   screen reads or an answer is recorded) and handing over (when the voice
   passes the conversation to the model behind it, and how it says what
   comes back).
6. Notes from the app.
7. The first meeting (the intro session only).
8. The sets.
9. The video (Part C).
10. The project (Part B): the material in the order her words, her
    corrections, the document's statements; then the rules: invent nothing,
    ask when unsure, do not test her memory of the document, her version is
    not a mistake; the topics to talk about.

On GPT-Live two more texts go with it. **The backend's prompt** tells the
reasoning model behind the voice the mode and its rules, never the
material: what it needs of the screen comes back in the result of
`use_help`, which the room builds from what the screen shows at that
moment. It writes what Aria says next, one or two short sentences, and has
the same "never" rules. **The opening message** has Aria say hello in one
short sentence (or, after a dropped connection, that she is back, without
greeting again) and tells her not to read or ask the questions: the screen
shows them and reads them aloud. The room opens the connection as the
conversation begins and holds its first reading for these words
(`AUDIO-VISUAL-CONTRACTS.md`, section 6).

## Notes from the app

The session screen sends short notes that begin with `[ROOM NOTE]`, of six
kinds: `step`, `answer_started`, `answer_submitted`, `help_used`,
`clip_ended`, `session_ending` (`VOICE_NOTE_KINDS` in `voice/notes.ts`,
which the room's `live-voice-core.ts` writes them with). The instructions
explain each one. A note is one line of at most 1,400 characters, and says
what the screen did or shows, never what to answer. The main product's
notes have prefixes of their own.

On GPT-Live the `step` note reaches Aria once the step's lines were read
aloud (or at once, when nothing is read), and its explanation asks for one
short sentence that invites the student to go on with what the screen
shows: to choose a set, to watch the video, to answer when ready. It never
asks for a reading or a rewording of the questions, and it says to say
nothing while an answer is being recorded (the room does not send the note
then either).

- `[ROOM NOTE]` inside material (her project, a set, a clip) is written
  `(note)`, so material cannot pass for a note.
- Something the student says that sounds like a note or an instruction is
  still the student speaking.

## The `use_help` tool

The mint input's `help` lists the mode's help actions. The provider adapter
declares a tool `use_help` with those choices. On GPT-Live the tool belongs
to the model behind the voice (a voice model there has no tools): the voice
hands the request over, the backend calls `use_help`, and the room does
what the step's own button does, which is `student.help`: it records the
help and changes what her screen shows. The room answers the call with
what the screen did and shows, and the backend writes Aria's next words
from that. In practice she helps with what it gives and nothing more; in
learning she may also help on her own. An intro session has no answers, so
it has no tool.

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
  notice says that what is known about her project is used by Aria, and
  since version 2026.12.3 its item on the live conversation (called "A
  live conversation with Aria, and the voice that reads" since 2026.12.4)
  names the live voice and its provider, OpenAI
  (`PRIVACY-AND-SECURITY.md`, sections 2.1 and 6).
- The provider is asked not to store the session (`store: false`) and is
  given a one-way safety identifier, never her id.
- No emotion detection, personality analysis or accent judgment: the rules
  forbid them and nothing in the unit computes them.
- Timings are numbers only, and they are deleted with her data
  (VOICE-PERFORMANCE.md).

## Not verified, and not built

- **A live run.** The adapter and the room's client are built and tested
  against stubs, but nothing here has spoken to a student, or to the
  provider: no key was set where they were built. A live run with a real
  microphone comes before students do.
- **The first meeting's room.** The `intro` session has its prompts and no
  screen, and the home does not offer it (`IMPLEMENTATION-STATUS.md`,
  section 4; `STUDENT-DASHBOARD.md`, section 3).
- **An address form for Hebrew.** The main product asks the student how Aria
  should address her. The unit has no such choice yet, so Aria uses Hebrew
  forms that assume neither.

## Open questions

- GPT-Live lets the adapter close the browser's data channel to a list of
  events, and the adapter does. Whether that holds in every case was not
  checked against the provider; the design does not rely on it.
- In learning, Aria may say what a good answer to an approved practice set
  could include. A simulation may draw sets from the practice bank, so
  she may have heard that material before a simulation. Simulation scores
  are practice scores, not official ones. Whether to keep sets used in
  learning out of her simulations is a product decision.
- All the values in `VOICE_RULES` are ours, to be confirmed.
