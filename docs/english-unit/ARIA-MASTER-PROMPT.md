# Aria in the English Unit: her instructions, and what they may hold

The server side of Aria's live voice in the unit. Code, under
`supabase/functions/_shared/english-unit/`:

- `voice/instructions.ts`: the prompts of one live session, built from a
  brief (pure: no reads, no clock). On GPT-Live these are three texts: the
  voice's instructions, the prompt of the reasoning model behind the voice,
  and the message that has Aria open the conversation (`buildVoicePrompts`).
- `voice/notes.ts`: the notes the room sends during a session, and
  `voice/tools.ts`: the names of the backend's tools and the choices of
  `choose_set`; both are shared with the room's code so the two never
  drift apart.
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
| Learning | Yes, with AI consent on record, the current notice read and a provider configured | Aria, in conversation: she offers the sets, asks the questions and talks about them with the student ("Aria leads", below). The screen shows the same sets in writing, and reads them word for word, in a natural voice, when the student asks to hear them or when no live voice is in the room |
| Practice | Yes, the same gate | Aria says the lead-in and asks the two questions in their own words, and invites the recorded answer; the screen as in learning |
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
  her microphone, answer a call of the backend's tools and close; it may
  not replace the prompts or the tools, and it is not sent the session's
  configuration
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
5. On GPT-Live, leading the conversation (when the session has sets; see
   "Aria leads" below).
6. Help (when the session has answers). On GPT-Live also: turns (stop when
   the student talks over her, almost no backchannels, silence while the
   screen reads or an answer is recorded; in the text they come before
   "Never") and the delegation policy (when the voice passes the
   conversation to the model behind it, and how it says what comes back;
   written under the headings of Live's prompting guide, see "What the
   provider showed" below).
7. Notes from the app.
8. The first meeting (the intro session only).
9. The sets.
10. The video (Part C).
11. The project (Part B): the material in the order her words, her
    corrections, the document's statements; then the rules: invent nothing,
    ask when unsure, do not test her memory of the document, her version is
    not a mistake; the topics to talk about.

On GPT-Live two more texts go with it. **The backend's prompt** tells the
reasoning model behind the voice the mode and its rules, never the
material: what it needs of the screen comes back in the result of its
tools (`use_help`, `choose_set`), which the room builds from what the
screen shows at that moment. It writes what Aria says next, one or two
short sentences, and has the same "never" rules. **The opening message**
has Aria say hello in one short sentence (or, after a dropped connection,
that she is back, without greeting again) and then stop: she presents
nothing before the room's step note, which says what is on the screen and
whether it is hers to present. The room opens the connection as the
conversation begins and holds the step for these words
(`AUDIO-VISUAL-CONTRACTS.md`, section 6).

## Aria leads (GPT-Live)

The owner's decision of 2026-12-09, for learning and practice in all three
parts: with a live voice in the room Aria does not wait for a reading. She
offers, asks and listens, and the screen does not read the step aloud. The
section "Leading the conversation" of her instructions says how, and the
room's `step` note says when (next section).

- **Two sets to choose from.** She offers both in a sentence each, in her
  own words ("the first is about ..., the second is about ..."), and asks
  which the student would like. She does not read out the four questions.
  When the student says which, she says back which it is and delegates;
  the backend calls `choose_set` (below), and when its word confirms the
  choice she goes straight on and presents the set. The step note that
  follows does not start her again. She never chooses for the student,
  and a personal topic is offered with a way out.
- **The chosen set, in learning.** The lead-in in her own words, then the
  first question only; a real exchange about it; then the second. When the
  student is stuck she makes it easier one small step at a time: the same
  question in simpler words, then from another direction (something from
  the student's own life, a choice between two things, a yes-or-no
  question followed by "why?"), then a word or a way to begin. She leads
  the student to their own answer: she never answers for them and never
  hands them a ready reason. Then she invites one recorded answer to both
  questions, as in the exam.
- **The chosen set, in practice.** The lead-in, then both questions in the
  words of the note, and an invitation to record. She may say a question
  again in the same words (hearing a question again is not help,
  `assistanceLevel`). Anything that eases a question is the help the app
  records: when the student is stuck she offers it ("Would you like me to
  put the question another way?"), and on a yes delegates to the backend,
  which calls `use_help`. Without that she explains, simplifies and
  suggests nothing.
- **Part C.** The questions come before the clip, as in the exam (COBE
  specification S1, p. 6: listening to the questions, viewing the clip,
  answering). In learning she says what the two questions will ask, and
  nothing of what the video shows; in practice she asks them in their own
  words. From `clip_started` to `clip_ended` she is silent, and she talks
  about the clip only after it.
- **The recorded answer is unchanged.** It is still one recording per set,
  made with the screen's microphone button, and it alone is stored and
  assessed. Nothing of the conversation is stored or scored.
- **Another attempt** at a set is not presented from the start.
- **After the last answer** she says her word about it first, then one
  short goodbye (the two notes arrive together).

### What the provider showed (2026-12-09)

The first conversations with the provider (`IMPLEMENTATION-STATUS.md`,
section 6) changed six things in the text. Each is now a test in
`voice-live.test.ts`:

1. **The delegation policy has the guide's headings.** With a section of
   our own wording ("Handing over", "hand the conversation to the
   backend") the voice said "The second one, sure." and delegated nothing:
   the screen did not move. Under "Delegation policy / Backend tools /
   Delegate to the backend when / Do not delegate when", as the main
   product's Live prompt has it, it delegated within about three seconds,
   and `choose_set` and `use_help` were called.
2. **Easing is not answering.** On "I don't know" she offered a ready
   reason ("Sometimes it's just curiosity..."). The rule now says to lead
   the student to their own answer; after it she asked about the
   student's own day instead.
3. **A word about the last answer before the goodbye.** `session_ending`
   arrives right after `answer_submitted`, and she went straight to the
   goodbye.
4. **The clip.** She took the silence of a student who was watching for a
   silence and asked her first question into the clip (unheard: her sound
   is off then). The room now sends `clip_started`. Saying what the
   questions will ask, she gave away what the video shows ("why the boy
   couldn't hear"); the rule now forbids that.
5. **One presentation after a choice by voice.** The backend's word
   about the choice and the room's step note both reached her, and she
   presented the chosen set twice. She now goes straight on from the
   backend's word, and the step note does not start her again when she
   has just presented the set.
6. **"Hear again" is the screen's reading.** Now that she asks the
   questions herself she has them to say: after the screen had read them
   again, word for word, she said both once more. The rule now says that
   the student has just heard them and she does not say them again; she
   then said only "Take your time. Whenever you're ready, just record
   your answer." And, not hearing the reading, she spoke into it (unheard,
   her sound is off then) when the student's silence looked like one: the
   room now sends `reading_started`, as it does for the clip, and she was
   silent through readings of 16 and 33 seconds.

Also: "no sighs" in how she speaks (the provider wrote "[sigh]" into her
words once; the room's captions leave such sounds out).

None of this is in the Realtime text, which keeps "read each set exactly
as written" (no Realtime adapter is wired), and none of it reaches an
exam, where no model is in the room.

## Notes from the app

The session screen sends short notes that begin with `[ROOM NOTE]`, of
eight kinds: `step`, `answer_started`, `answer_submitted`, `help_used`,
`reading_started`, `clip_started`, `clip_ended`, `session_ending`
(`VOICE_NOTE_KINDS` in `voice/notes.ts`, which the room's
`live-voice-core.ts` writes them with). The instructions explain each one.
Three of them say that something else has the floor and Aria is to be
silent until it ends: a recording (`answer_started`), the clip
(`clip_started`) and the screen reading aloud (`reading_started`). She
hears none of the three, and without the note she takes the student's
silence for a silence. A note is one line of at most 1,400 characters, and says
what the screen did or shows, never what to answer. The main product's
notes have prefixes of their own.

On GPT-Live the `step` note is what has Aria present a step. It gives what
the screen shows, in the screen's own words (`stepNote` in the room's
`live-voice-core.ts`): at a choice both sets, each with its topic, lead-in
and two questions; at an answer the chosen set, the attempt, whether its
clip was watched and how many recordings are saved. It ends by saying who
presents:

| The note ends with | When | What Aria does |
| --- | --- | --- |
| "Nothing was read aloud: yours to present." | Her voice was live when the step arrived, so the screen read nothing | Presents it ("Aria leads") |
| "The screen has read it aloud." | No live voice was there when the step arrived, or her voice failed for good before she had presented it, and the screen read the step | One short sentence that invites the student to go on; she does not present it again |
| "It is written on the screen." | Nothing was read (a recording was on, the device cannot read) | The same |
| "You were on this step before the connection dropped: do not present it again." | A new connection, after she had presented the step | Picks up in a few words |

Two sets at the longest wording the content rules allow do not fit one
note with their questions; the note then gives both lead-ins and leaves
the questions to the next step's note. A question is never cut. While an
answer is being recorded she says nothing, and the room does not send the
note then either.

- `[ROOM NOTE]` inside material (her project, a set, a clip) is written
  `(note)`, so material cannot pass for a note.
- Something the student says that sounds like a note or an instruction is
  still the student speaking.

## The `use_help` tool

The mint input's `help` lists the mode's help actions. The provider adapter
declares a tool `use_help` with those choices. On GPT-Live the tool belongs
to the model behind the voice (a voice model there has no tools): the voice
delegates the request, the backend calls `use_help`, and the room does
what the step's own button does, which is `student.help`: it records the
help and changes what her screen shows. The room answers the call with
what the screen did and shows, and the backend writes Aria's next words
from that. In practice she helps with what it gives and nothing more; in
learning she may also help on her own. An intro session has no answers, so
it has no tool.

## The `choose_set` tool

On GPT-Live, while a set of the session is still to be chosen
(`hasOpenChoice`; the mint input's `choice`), the backend has a second
tool: `choose_set`, with one argument, `choice`: `"1"`, `"2"` or
`"other"`. It names a place on the screen, never a set's id. The room
turns a call into what the screen's own buttons do: `student.set_choose`
with the first or the second set the step shows, or `student.set_swap`
for two other sets. The server checks it exactly as it checks a press (a
set the session did not offer is refused; a simulation has no voice and
no swap). The room answers the call with what the screen did
(`choiceOutput`), the backend writes a word or two at most, and Aria
goes on to present the set; the next step's note gives it in the screen's
words, and does not start her again if she has just presented it. A
choice that could not be made is said in one line, and the student can
press a set as before.

## Caps (`VOICE_RULES`, ours)

| Rule | Value |
| --- | --- |
| The whole text | 40,000 characters; 46,000 on GPT-Live, whose text adds the rules of leading, help, delegation and turns (about 11,500 of Live's 16,384 tokens) |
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

- **A person in the conversation.** On 2026-12-09 the room talked with
  the provider for the first time, in the development world, with recorded
  sentences played into a stand-in microphone and Aria's side read from
  her words on the data channel (`IMPLEMENTATION-STATUS.md`, section 6,
  lists what was walked). Nobody has listened to her yet, and no student
  has spoken to her: how she sounds, how she hears a real second-language
  speaker in a real room, and whether the pace feels right are not known.
  A run with a real microphone and a person comes before students do.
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
