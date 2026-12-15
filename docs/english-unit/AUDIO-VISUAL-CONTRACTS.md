# English Unit: audio and video contracts

| | |
| --- | --- |
| Status | Partly built. The recording, its upload and storage, a teacher's listening, the reading voice, the clip player and Aria's live voice are built and tested in code; the recorder and the player were checked in a desktop browser only. The live voice (section 6) and the natural reading voice (section 3) are connected to OpenAI in code, behind the unit's own key. Both ran against the provider for the first time on 2026-12-09, in the development world with the developer's own key: the live voice in conversations with recorded sentences for a microphone, the natural reading as the screen's reading of sets, and with the sound off, so **no person has talked with her or heard either** (section 8, item 1). Before that the room's side of both was walked by hand in a desktop browser against a local stand-in for the provider, which shows the room's wiring and nothing about the provider. The recorded voice of a simulation (section 3) is built and tested in code and was walked the same way; **nothing has been recorded with the provider**, so no simulation anywhere plays a recording yet. No real voice has been measured by the speech detector. |
| Verified against | The code at commit dadac96, by reading it and by the tests named in each section. The exam rules about lengths and files are in `SCORING-RULES.md` and `COBE-SPECIFICATION.md`; this page states none of them. |
| Code described | `lib/english-unit/client/recorder.ts`, `upload.ts`, `speech.ts`, `reading-voice.ts`, `reading-plan.ts`, `live-voice.ts`, `live-voice-core.ts`, `room-voice.ts`, `youtube.ts`; `components/english-unit/room/` (`answer-step.tsx`, `choose-step.tsx`, `ready-step.tsx`, `clip-player.tsx`, `live-panel.tsx`, `room.tsx`, `room-parts.tsx`, `use-devices.ts`, `use-live-voice.ts`); the recorded voice's card in `components/english-unit/content/library.tsx`; under `supabase/functions/_shared/english-unit/`: `services.ts` (`EU_LIMITS`, `VoiceService`, `ReadingService`), `usecases/student-sessions.ts`, `usecases/student-voice.ts`, `usecases/content.ts` (`content.voice_view`, `content.voice_record`), `voice/` (`instructions.ts`, `notes.ts`, `live-provider.ts`, `reading-provider.ts`, `recorded.ts`), `sessions/exam-script.ts`, `evaluation/audio.ts` and `wav.ts`; `supabase/functions/eu/index.ts`; `lib/english-unit/server/dev-voice.ts` |
| Open items | Section 8 |

This page fixes what each side of an audio or video exchange may expect from
the other. Aria's visual states are in `NEURAL-INTERFACE.md`; how an answer
is measured and judged is in `EVALUATION-ARCHITECTURE.md`.

## 1. The recording

**What the browser makes** (`recorder.ts`): WAV, 16 kHz, mono, 16-bit. The
microphone is opened with echo cancellation, noise suppression and automatic
gain asked for, and **never with the camera** (`video: false`; the unit opens
no camera anywhere). Samples are captured on the audio thread (an
AudioWorklet; older browsers get main-thread capture) at the device's rate
and converted to 16 kHz once, at the end. Three measurements are taken of the
finished file: peak level, average level and the share of clipped samples.
They describe the recording, never the speaker, and are used only to tell a
broken recording from an answer.

**How it reaches the server** (`student.recording_start`, then
`recording_commit`):

1. The server names the path (`<student>/<session>/<response>/<n>.wav`) and
   returns a signed upload URL for exactly that path, valid 10 minutes.
2. The browser uploads the file there.
3. The browser commits it with its size, length and the three measurements.
   The server checks the file is there under that name and within the
   limits, and trusts only what it stored.

| Rule | Value | Where |
| --- | --- | --- |
| Files per answer | at most 2 | `sessions.test.ts` "recordings: two files at most" |
| Size of one file | at most 16 MiB (about 8 minutes) | `EU_LIMITS.recordingMaxBytes`, and the bucket's own limit |
| Types accepted by the bucket | `audio/wav`, `audio/x-wav`, `audio/wave` | the migration |
| A file that never arrived | the answer's log says so; it is a technical failure, never a zero | `sessions.test.ts` "the exam clock is the server's" |

**When something breaks.** A microphone that goes away turns the room's
microphone off (`device_lost`); the next recording asks for it again, and a
room with a live conversation on asks for it again at once, one time. A take
that could not be sent stays on the screen with "send again". Deleting an
answer deletes all of its files, in every mode, until the time is over
(`COBE-SPECIFICATION.md`, section 10).

**What code measures on the server** (`evaluation/audio.ts`): where speech
starts and ends, with an energy detector of fixed parameters, and the
answer's length from that. It has only ever measured synthetic recordings
(`EVALUATION-ARCHITECTURE.md`, section 14).

## 2. Listening to a recording

Only a teacher of the student's current class, through the answer view
(`teacher.response_view`). The audit log records the listen **before** the
recording is handed over; the URL is signed for that one file and lives 5
minutes (`EU_LIMITS.recordingUrlSeconds`). Tests: `teacher.test.ts` "a listen
is logged before the recording is handed over", "acceptance 20 (teacher
layer)"; `api-authz.test.ts` (nobody else). The room does not play a
student's takes back to her: it lists each take with its length, and she can
delete them all and record again.

## 3. The reading voice

A step's fixed lines are read aloud word for word: the lead-in and
questions of a set, or the simulation's fixed lines. Three voices can read
them, and none writes words of its own, so nothing can be rephrased, added
or hinted at. Which one reads a step is decided in one place
(`reading-plan.ts`).

**When a step is read.** In a simulation, always, on arrival. In learning
and practice the screen reads a step on arrival only when Aria's live voice
is not in the room (it is not offered, it is switched off, it has not
joined in time or it has failed): with her voice live she presents the step
herself, in conversation, and the screen reads nothing (section 6;
`useReadOnEntry` in `room-parts.tsx`). "Hear again" reads the step word
for word in every case.

**The device's voice** (`speech.ts`) reads wherever neither of the other
two does, and takes over when one of them fails. It is picked from the
device's English voices (US, then British; a voice of the device itself
before a network one).

**The natural voice** (`reading-voice.ts`, `student.read_aloud`,
`voice/reading-provider.ts`) reads in learning and practice only, for a
student with AI consent who read the current notice, when the provider is
configured (the live voice's gate, section 6). It is a speech synthesis
(OpenAI's `gpt-4o-mini-tts`, voice `marin`): it turns given text into
sound and is told to change no word.

**The recorded voice** (`voice/recorded.ts`) reads a simulation: the same
speech synthesis, run in advance and stored, so that a simulation plays
sound the unit already holds and asks no provider for anything (its rules
are below).

The natural voice:

| Rule | How |
| --- | --- |
| Only the line on screen | The browser asks for a line by its place in the step; the server takes the text from the session's own view, never from the browser, so nothing else can be read with it |
| Only the line is sent | The provider gets the line's text and a delivery instruction, nothing about the student or the session |
| The clip is the line | Each clip comes back with its text; the room plays it only if that text is the line on its screen |
| One line at a time | The next line is fetched while one plays; a line read once is kept on the server instance and in the room, so "listen again" costs nothing |
| Any failure falls back | No clip within 8 seconds, a different text, a clip that will not play: the device's voice reads on from that line, so every line is heard. After two failures in a visit the natural voice is not asked again |
| Never from an exam | From an exam or a simulation `read_aloud` calls no provider, whatever her consent: it hands over a recording made in advance or answers `not_recorded` |

The recorded voice of a simulation:

| Rule | How |
| --- | --- |
| What is recorded | The script's spoken lines (`examSpokenScript`: 17 today), and the lead-in and two questions of every set a person approved that a simulation may use at some level: Part A, Part B, and both sets of each clip a simulation may play. A set nobody approved is not recorded, so a simulation that uses one is read by the device |
| Who records | A unit administrator (`eu_admin`), with the button of a card in the content library (`content.voice_record`): 8 lines a call, asked again by the screen until none is missing. Everyone with a content role sees how many lines are recorded (`content.voice_view`): counts, never a line's wording |
| What is sent, and when | At recording only: the line's text and the delivery instruction, to the reading provider, once per line. Nothing about any student. The wording of approved sets of the confidential bank is part of it |
| What is stored | The sound (`eu_reading_audio`) and, apart from it, a row with no words (`eu_readings`): the recorded voice's id, a hash of the line's words, its length, the sound's type and size, the service it was recorded with, and when. A line is found by that hash; a line is recorded once in each voice. The audit log keeps that lines were recorded and how many (`voice.record`), never their words |
| One recorded voice | `aria-1` is one provider, model, voice and delivery. A change of any of them is a new id, and lines recorded under another id are never played. With a reading service of another name nothing is recorded and the card says why (`voice_changed`); the same with none configured (`not_configured`) |
| One voice per simulation | A session is read from the recordings only when every line it will read was recorded by the time it was created (`recorded_reading` in her view): the sentence of the equipment check, the script, both offered sets of Part A, Part B, both sets of Part C. Otherwise the device's voice reads all of it, to its end, and lines recorded meanwhile change nothing for her. The form of a simulation is locked, so the answer does not change while it lasts |
| Every student | The recordings play with or without AI consent. Her session calls no provider and sends nothing of hers |
| Only the line on screen | As for the natural voice: a line is asked for by its place in the step, taken from the session's own view, handed over with its text, and played only if that text is the line on screen |
| Before she begins | The instructions stay in writing. Only their first sentence is spoken, as the sample of the equipment check; where the device will read, the sample is the device's own sentence. So she hears the voice that will read her simulation |
| Any failure falls back | No recording within 4 seconds, a different text, a clip that will not play: the device's voice reads on from that line to the end of that step. The next step asks for the recordings again; after two failures in a visit the device reads alone |
| A line read once is kept | The room keeps each clip by its words, so a line heard when the sets were offered is not fetched again when the chosen set is read, and "listen again" asks the server for nothing |
| Nobody has listened | The room plays a recording only under the exact words it was made from. That it says those words, and says them well, is checked by no person: a step where a person listens and approves is not built (section 8, item 2) |

What a reading ends as, whichever voice read:

| Outcome | Meaning | What the room does |
| --- | --- | --- |
| done | every line was read | goes on |
| stopped | a new reading or a stop ended it | nothing |
| blocked | the browser refuses to speak before a touch, or no sound started within 3 seconds | offers a button |
| unavailable | the device cannot read English aloud | shows the lines in writing |

"Speaking" is reported only between the engine's own start and end events,
or while a clip actually plays (`NEURAL-INTERFACE.md`). Tests:
`aria-state.test.ts`, the five reading-voice tests (on a faked engine), the
nine reading tests in `live-voice-core.test.ts` (on a faked audio element
and device: the natural voice, which voice reads in each mode, lines read
alone by their place, the 4-second wait, the equipment check), in
`voice-live.test.ts` the provider's request, its failures and
`read_aloud`'s gate (on a stub of the provider), and
`voice-recorded.test.ts` (7 tests, in memory and on Postgres, on a stub of
the provider): what is listed for recording; recording by an
administrator, in calls of 8, each line once, leaving sound and counts and
never words; no provider, another provider, a provider that fails; a whole
simulation of a student without AI consent, each line her steps read, with
no call to the provider; extra time; one voice per simulation; learning
and practice as they were.

The provider retires its current speech models on 2027-01-06
(`VOICE-PERFORMANCE.md`). For the natural voice the model is an option and
any failure leaves the line to the device's voice, so a retired model
degrades to the device's reading, never to silence. For the recorded voice
it means more: lines already recorded keep playing, and a set approved
after that date cannot be recorded in the same voice, so a simulation that
uses it is read by the device until all the lines are recorded again in a
new voice (section 8, item 3).

## 4. The clip (Part C)

| Rule | How |
| --- | --- |
| Only YouTube's official embed | The room makes its own iframe on `youtube-nocookie.com` (privacy-enhanced mode) and drives it with YouTube's IFrame Player API. **Nothing of a video passes through this app: it is never downloaded, copied or uploaded again.** |
| Only a clip that may be played | A clip goes out only after a person played it in the content screen (`content.video_playback`) and its rights allow embedding (`embed_only`) |
| The part of the video the clip is | `start` and `end` of its range; the room pauses it just before the end so YouTube's end screen never shows |
| Documented player parameters | English player and captions language, no related videos from other channels, no annotations, inline play on phones |
| Exam mode | YouTube's controls and keyboard are off, and the room's own buttons play it. Captions are on only where a teacher set them as an accommodation (`cc_load_policy`); otherwise they are turned off each time it plays (`hideCaptions`, which uses player methods missing from the API reference) |
| Practice and learning | YouTube's own controls (seeking, captions) are there too |
| Sounds never overlap | The clip silences Aria when it starts (her live voice too, which also does not hear the room while it plays); the reading voice and the microphone pause it; it does not play while a recording is made |
| Nothing over the player | YouTube's Required Minimum Functionality: what the student needs is said under the player. YouTube's own title and "Watch on YouTube" link stay, also in a simulation |
| A clip that cannot be played | Part C closes as unavailable content, never as a zero (`sessions.test.ts` "a clip that cannot be played") |

Details, and how the player was checked: `VIDEO-LIBRARY.md`, section 7.

## 5. Aria's state on screen

Driven only by the states above (recording, saving, the reading voice, the
network, the end) and, during a live conversation, by the live voice's own
audio: Aria is speaking while her voice is heard, listening while the
student's microphone carries speech she can hear, and working while the
reasoning model behind her voice works (`NEURAL-INTERFACE.md`). The mind
moves with the level of her live voice.

## 6. The live voice

Aria talks with the student in learning and practice, on OpenAI's GPT-Live
(`gpt-live-1.1`, voice `marin`), with a reasoning model behind the voice
(`gpt-6.2-sol` through Responses delegation) that handles help and longer
thinking. `VoiceService` (`services.ts`) is the contract; the adapter is
`voice/live-provider.ts`; the room's client is `live-voice.ts` (one
connection), `room-voice.ts` (the whole visit) and `use-live-voice.ts` with
`live-panel.tsx` (the screen).

**Where it is wired.** The `eu` edge function wires the voice and the
natural reading with its own secret `EU_OPENAI_API_KEY` when it is set
and, until then, by the owner's decision of 2026-12-15, with the main
product's `openai_realtime`, the key of `live-session` (`eu/index.ts`); no
other secret of the main product is read. The
local development world wires the same adapters with a key of the
developer's own, `EU_DEV_OPENAI_API_KEY` in `.env.local`
(`lib/english-unit/server/dev-voice.ts`), read on each call; a production
build has none of that code. With no key, the room works as before: the
device's voice reads, help is written, the student records.

**How a connection opens.** The browser makes a WebRTC offer and sends it
with `student.session_voice`; the server checks the gate, builds the
session's prompts (`voice/instructions.ts`) and opens the session with the
offer (`POST /v1/live/sessions`), and returns only the provider's answer.
No key and no client secret reach the browser. The voice gets a copy of the
microphone track the room already opened.

**When the microphone is asked for.** A conversation needs it, so where a
live conversation is offered and switched on, the room asks for the
microphone as the conversation begins: a new session turns it on before
"begin" (its equipment check), and a session entered again asks once on
entry, not at the first recording. One that was refused or failed is left
to the student's own button. Where no conversation is offered (an exam, a
simulation, no AI consent, no provider) nothing asks before the first
recording, as before. A connection that was closed while its offer was
being made asks the server for nothing.

| Rule | Value |
| --- | --- |
| Modes | learning and practice only; an exam (also a simulation) gets no grant and the provider is never called. What reads a simulation is section 3's recorded voice or the device, never this one |
| Who | a student with AI consent on record who read the current notice (it names the provider), in an open session of her own |
| How often | 8 grants per session in 10 minutes |
| What the session is sent | the voice's instructions, the backend's prompt, the greeting, the backend's tools (`use_help`, and `choose_set` while a set is still to be chosen; the voice has none); `store: false`; a one-way safety identifier (a hash), never who she is |
| What the browser may send on the data channel | a room note, mute and unmute of her microphone, the answer to a call of the backend's tools, close; never a change of the prompts or the tools |
| What the browser receives on it | Aria's words as she says them, the handover's lifecycle, errors; never the session's configuration, the student's transcript or usage |
| A dropped connection | opened again, twice in a row at most; after that the voice is off and the room goes on without it, until she presses "try again". Never after the session has ended: a voice that drops during the goodbye closes there |
| Timings the client reports (`student.voice_metric`) | connect, first audio, response start (milliseconds, bounded), reconnects; at most 500 per session; no audio and no text (`VOICE-PERFORMANCE.md`) |

**Turns between the screen and Aria** (`room-voice.ts`):

- Sounds never overlap. While the screen reads, a clip plays or the student
  records, Aria's sound is off. While the screen reads or a clip plays, her
  microphone is muted to Aria too. As a clip starts Aria is told so
  (`clip_started`) and is silent until `clip_ended`, and as the screen
  starts to read she is told so too (`reading_started`): without the note
  she took the silence of a student who was watching, or listening to the
  reading, for a silence, and spoke into it. Her sound is off then, so
  nothing was heard, but a sentence begun there could end after it.
- While the student records an answer, Aria hears it in learning (she may
  talk about it afterwards) and does not hear it in practice. The mute is
  set before the recorder starts.
- Aria opens the conversation. A connection opens as soon as the
  conversation begins, and the step on screen waits for her first words on
  it: up to 8 seconds for her to join, then up to 4 for her first word,
  then until she has finished (12 seconds at most). The set is on screen
  from the first moment; only its presentation waits. This holds for every
  connection the room opens: the first (her hello), one after "try again"
  or after the room was entered again (a word that she is back). Before
  the session begins the panel says that Aria joins when it does.
- Aria leads (the owner's decision of 2026-12-09). When that wait is over
  the step settles, and who presents it is decided there
  (`useReadOnEntry`): if her voice is live (`RoomVoice.leads`) the step is
  hers and the screen reads nothing; if it is not (still joining,
  reconnecting, failed, off), the screen reads the step word for word as
  it always did; if nothing can be read (a recording is on, the device has
  no voice) it stays in writing.
- No step is left with nobody to present it. A step that was Aria's, and
  that she had not presented when her voice failed for good (it dropped
  and was not opened again: the table above), is read aloud by the screen
  at that moment, as in a room without her; the panel says then that Aria
  keeps reading the questions. It is never read into a clip (it is read
  when the clip stops), and not once the student has started an answer or
  a reading of her own. A step she has presented starts no reading: the
  text is on screen and "Hear again" reads it. Nor does a voice the
  student switched off herself. While a voice that was in the room is
  being opened again the step waits in writing, up to about half a minute
  when the attempts run to their limit (section 8, item 1). The steps
  after a failure are read by the screen.
- The room never opens a connection while the screen reads, a clip plays or
  an answer is recorded, where her first words would play unheard: it opens
  one when that ends. A dropped connection is different: while the session
  lasts it is opened again by itself whatever the room is doing, and is not
  waited for, so her word on coming back may play unheard; the room's next
  note brings her in. Once the session has ended it is not opened again
  (the last point of this list).
- Each new step waits for Aria to finish: at once while she is quiet, up to
  8 seconds for her reply after an answer is submitted, and never longer
  than 12 seconds (30 after a submitted answer). Her turn is over when her
  voice has stopped and no word of hers has come for 1.5 seconds. Her
  voice alone does not say it: it stops for a moment between two
  sentences, while the words of the next one are already coming (her
  words run about a second ahead of her sound), and a note sent in that
  moment cuts her off in the middle. She is told of a submitted
  answer before the screen moves on, so the next step already waits for
  her word about it; and when that answer ends the session, she hears of
  the answer first and of the ending after it.
- When a step has settled the room tells her (`stepNote`): what the screen
  shows, in the screen's own words (at a choice both sets; at an answer the
  chosen set, the attempt, whether its clip was watched, how many
  recordings are saved), and who presents it: "yours to present", "the
  screen has read it aloud" or "it is written on the screen". Her
  instructions say what to do with each (`ARIA-MASTER-PROMPT.md`, "Notes
  from the app"). A step that settles while an answer is being recorded is
  not told to her then (the note is kept for the next connection), and her
  instructions say to stay silent about a step while an answer is recorded.
  The note stands for where the room is only from when the step settled
  until it is left: a connection that opens while the next step is still
  settling (after "answer again", or a reconnection) is told nothing of
  the step before, and hears of the new one once it has settled.
- A step is presented once, and stays presented. Aria has presented a
  step when her first turn about it is over (the end of a turn is the one
  above: her voice has stopped and no word of hers has come for 1.5
  seconds). That is noted when it is first seen and holds until the step
  is left. A connection that opens after it hears the note in the form
  that has her pick up ("do not present it again"), also when it went
  while she was talking about the step later. One that went while she was
  still presenting, or in a pause between two of her sentences, hears the
  note as it first was: the student did not hear it to the end. A limit:
  her word that she is back is a turn too, so after two drops in a row a
  step can count as presented when only a part of it was heard. The text
  is on screen, and "Hear again" reads it.
- A clip watched to its end renews the step (Part C,
  `RoomVoice.stepRenewed`). A connection that opens from there hears that
  the clip was watched; before 348264a it was told what the screen showed
  when the step settled ("has not watched it yet"). A live voice is not
  told the step again: it hears of the clip's end in its own note
  (`clip_ended`). What else follows depends on when the questions are
  asked. In learning Aria asks them after the clip, so her word before it
  (the lead-in, and what the questions will ask) is not their
  presentation: when the clip ends the step is to be presented anew, a
  connection that opens then is given it to present, and a voice that has
  failed for good has the screen read it (the point above on a step with
  nobody to present it). In practice she asked both questions before the
  clip, and the step stays as presented as it was: a new connection only
  has her pick up, and nothing is read.
- A set the student chooses by voice goes through the step on screen: the
  model calls `choose_set` with "1", "2" or "other", and the step does what
  its own buttons do (`student.set_choose` with the first or second set it
  shows, `student.set_swap`), with the same guards; the model hears only
  what the screen did. After a choice the new step waits up to 2.5 seconds
  for the word or two the model writes about it, and for her to finish
  her turn, before its note is sent. She goes on from that word to
  present the chosen set, which she knows from the choice's note, so the
  step's note usually reaches her after she has presented it; her
  instructions say not to start again then.
- The screen tells her what it did with room notes (`voice/notes.ts`): the
  step on screen, a recording started, an answer submitted, a help used and
  what it shows, the screen started to read aloud, the clip started, the
  clip ended, the session ending. A note says what the
  screen did, never what to answer, and holds only what the screen shows at
  that moment.
- Help she asks for by voice goes through the step on screen: the model
  calls `use_help`, the step does what its own button does with the same
  guards, and the model hears only what the screen did. A retry only opens
  the step's own confirmation; Aria never discards an answer herself.
  "Hear again" pressed on the screen is told to her as the reading
  starts and when it is over (she does not hear it): she is silent while
  it reads, and does not say the questions again after it.
- At the end Aria has up to a minute for a word about the last answer and
  her goodbye, then the voice closes by itself, or when the student leaves.
  A connection that drops in that minute is not opened again: the session
  is over, the voice closes there, and the screen says nothing of it.

**What the student controls.** A switch turns the conversation off and on
(kept for the browser tab only, so a shared school computer forgets it), a
second button stops Aria hearing her, and "try again" opens a new
connection after a failure. The microphone must be on; the room says so.
While a conversation that is wanted has not opened yet (the microphone is
being asked for, or the voice waits for a reading, a clip or a recording to
end), the panel says that it is connecting.
A step's own line says who presents it (`LiveRoom.leading`): the
conversation ("Aria tells you about both sets and asks which you'd like")
while a live conversation is on or on its way, and the reading ("Aria
reads both sets") when there is none, once the voice has failed, and
while a voice that has never got through is being tried again, when the
screen is the one reading. A voice that was in the room and dropped keeps
the conversation's words while it is opened again. One gap is left: where
the voice never gets through and its first attempt runs to its limit, the
screen starts to read after its 8 seconds of waiting, and the line names
the conversation until that attempt is given up, 5.8 seconds into the
reading in the walk of section 8.
A problem is worded on screen (no AI consent, the notice not read, not
configured, too many attempts, unavailable, the connection failed, the
browser cannot do it), with the action that fixes it where there is one.

**For screen readers.** Her words appear as captions on screen only; each
finished utterance goes once to a polite log. A caption is of what can be
heard: words that reach the room while her sound is off (the screen
reading, a clip, a recording) are neither shown nor logged, and never join
what she says next. A sound the provider writes into her words ("[sigh]",
"[chuckle]") is heard and never shown or logged. Speaking, listening and
working are shown and never announced, so a screen reader does not talk
over her.

Tests: `voice.test.ts` (16 tests, the contract with a scripted service);
`voice-live.test.ts` (the adapter's request on a stub of the provider, its
refusals and failures, the gate on Live, `read_aloud`);
`live-voice-core.test.ts` (speech edges, events, timings, captions, notes,
help results, and the visit's turns on a fake voice). What the room knows
when her voice goes is tested there (a step that stays presented, whether
she was ever in the room, what has the floor, a step renewed by its
clip), and each of those tests was seen to fail when the line it covers
is broken (nine such breaks, tried on a copy); the step's own decision to
read (`useReadOnEntry`) and the line that says who presents
(`LiveRoom.leading`) are the screen's wiring, have no automated test, and
were walked by hand (section 8, item 1). The WebRTC
connection itself has no automated test; it was walked by hand against a
local stand-in, and then against the provider with recorded sentences for
a microphone (section 8, item 1).

## 7. What never happens

- No video is downloaded, stored, re-uploaded or analysed from copied frames.
- No camera is opened. No emotion, mood or personality is read from the
  voice or a face; nothing is derived from an accent.
- No recording is sent to a model without AI consent on record
  (`EVALUATION-ARCHITECTURE.md`, section 7), and no assessment model is
  connected, so none is sent today. The live voice hears the microphone
  only during a conversation, with the same consent, and never in an exam;
  nothing of the conversation is stored.
- No model takes part in an exam or a simulation while it runs, and no
  provider is called from one: its fixed lines are played from recordings
  made in advance, or read by the device's voice.

## 8. Open items

1. No person has talked with the live voice, and the natural reading has
   not been heard: a first run with a real microphone and a person, then
   the timings (`VOICE-PERFORMANCE.md`), before any real student uses
   them. What was done on 2026-12-09, against the provider, is at the end
   of this item.
   What was done first, on 2026-12-08: the room was driven by hand in a
   desktop browser against a local stand-in. A second tab answered the
   room's WebRTC offer, played a quiet tone as her voice and sent her words
   and a help call on the data channel; a stub served the speech clips; a
   synthetic tone was the microphone; the server was kept from reaching any
   other host. Walked that way, in learning and practice of Part A and in
   practice of Part B: her hello before the first reading; each reading and
   the note after it; her microphone silent to the stand-in during readings
   and practice recordings, and heard during a learning recording; help by
   voice; the ending and the goodbye; "answer again"; a dropped connection;
   the switch; leaving and entering again; a refusal; and a student without
   AI consent, who gets no panel and for whom nothing is asked of the
   provider. The walk found the five defects fixed in 2ba91ff.
   It shows the room's wiring and nothing about the provider: what the
   model says and when, how it takes two notes in a row or a note that
   arrives with its greeting, how long it takes, how it sounds. The live
   voice in Part C (a clip, and a step that follows a submitted answer)
   was not walked and rests on the tests alone. The development world has
   a clip, and a simulation that can start, only after a reset with the
   `review` seed, which approves what a simulation needs at 5 units; that
   walk did not use them, and item 2's did. Of thirteen connections one
   never opened on the stand-in's side; the room opened another after its
   12-second limit, and it did not happen again.
   **Against the provider, on 2026-12-09.** The development world's room
   (`EU_DEV_OPENAI_API_KEY`), in a desktop browser, as the student with AI
   consent. The microphone was a stand-in: recorded English sentences
   ("The second one, please", "I don't know", "Can I have other topics?",
   "Yes, please", a 25-second answer) played into the track the room and
   the voice take. Aria's side was read from the data channel: her words,
   the delegations, the tool calls, the room's notes and their times. Her
   sound was kept off on the machine, so nobody heard her. Nine sessions:
   - Part A, learning (two): her hello alone, then both sets offered in
     her own words and the question which one; a set chosen by voice
     ("The second one, please": delegation, `choose_set("2")`, the screen
     moved); other sets asked for by voice (`choose_set("other")`, two new
     sets offered); the chosen set presented once, with its first question
     only; "I don't know" twice (a smaller question about the student's own
     day, then another direction); a way to begin built from the student's
     own words; "Can you explain the question?" (`use_help`, the simpler
     wording on screen and in her words); the invitation to record; a
     recording she listened to in silence; her word about the answer, then
     the goodbye; a connection switched off and on in the middle of the
     choice (she said she was back and did not offer the sets from the
     start).
   - Part A, practice (three): "Hear again" (the screen read both sets with
     her microphone muted to Aria, and she was told afterwards); a set
     chosen with its button, then presented by her in the note's words
     with both questions and the invitation to record; "I don't understand
     the question" (an offer of help, nothing recorded); "Yes, please"
     (`use_help("explain_question")`, "help is recorded" on screen, the
     question asked again in the simpler wording); a recording she did not
     hear (muted); one short sentence and the goodbye. In the second,
     after the fixes below: "Hear again" at the choice and at the answer
     (told as each reading started, she was silent through 33 and 16
     seconds of it, and said one short sentence after it, with no question
     in it). In the third: the conversation switched off while she was
     offering the two sets and on again (she said she was back and offered
     both from the start), and again after she had finished (she said she
     was back and asked only which one).
   - Part C, learning (two, the second after the fixes below): the lead-in
     and what the two questions ask before the clip; silence for the whole
     clip; the first question when it ended; an answer; her word about it
     said to its end; the second set presented; the goodbye after the last
     answer.
   - Part C, practice (two): the lead-in and both questions in the note's
     words before the clip; silence for the whole clip; the invitation to
     record when it ended; a recording she did not hear; one short
     sentence, and then the second set, presented in the note's words 1.6
     seconds after her last word. The student ended the practice there:
     the room leaves at once, and no goodbye is waited for.
   **Without the live voice, the same day**, at 1082b7f: two sessions in
   practice of Part A with the conversation switched off before the
   session began. No connection to the voice was opened. The screen read
   both sets as they appeared, line by line with the line marked, then the
   chosen set, and that set again behind "can I hear the question again?";
   its own lines were the ones for a room without her ("Aria reads the two
   sets"). Every line was played from a clip of the speech service
   (`student.read_aloud`, audio/mpeg) and none by the device's voice. Sets
   read earlier that day came from the server's memory in under 10
   milliseconds. Six lines of two sets never read before took 1.5 to 1.9
   seconds each to arrive; the first began to play 1.9 seconds after the
   press, and each next clip was fetched while the one before it played,
   so the reading did not stop between lines. The sound was off: nobody
   heard a clip, and that a clip says its line word for word was not
   checked by ear.
   The runs found, and the same day fixed: a delegation policy the voice
   did not act on (`ARIA-MASTER-PROMPT.md`, "What the provider showed");
   a set presented twice after it was chosen by voice; a ready reason
   given to a stuck student; no word about the last answer before the
   goodbye; a question asked into the clip (now `clip_started`), and what
   the video shows given away before it was watched; her word about an
   answer cut in the middle by the next set's note (the end of her turn,
   above), and, by the same pause in her voice, a step counted as
   presented after its first sentence; "[sigh]" in a caption; both
   questions said again by her right after the screen had read them
   ("Hear again"); a sentence spoken into that reading, unheard (now
   `reading_started`); and a line on the practice screen that promised a
   talk about the questions, which only learning has.
   **With the connection cut or blocked, the same day.** Ten more
   sessions in the same room, with the same stand-in microphone, to see
   what the student meets when a voice that is wanted cannot come, or
   goes. The connection was cut from inside the page (its data channel
   closed), and new ones were kept from opening in one of two ways: the
   browser refused to make a connection at all, so that every attempt
   fails at once, or made one that can reach nobody, so that every
   attempt runs to its 12 seconds. Neither is a network: what a school's
   filter does to the voice was not seen. The first session ran at
   1082b7f; four ran while 348264a was being written, and five on its
   code as committed (Part C to the clip's end in each mode, the second
   cut in Part A, the voice that never gets through walked again, and
   the cut before the clip).
   - A voice that never gets through, attempts running to their limit
     (Part A, practice, at 1082b7f): the sets were on screen at once; the
     screen began to read them 8.1 seconds after the press that begins the
     session; the panel said it was connecting, and from 13.7 seconds
     that the connection had dropped and was being opened again; the
     voice was given up 42 seconds after the press, after three attempts,
     for each of which the server opened a session with the provider that
     nobody used; the next step was read at once. For those 42 seconds
     the step's own line named the conversation while the screen was
     reading. Walked again on 348264a, with the same times (the reading
     at 8.1 seconds, the first attempt given up at 13.7, the voice at
     41.7): the line named the conversation until 13.9 seconds, 5.8
     seconds into the reading, and from the first retry it was the one of
     a room without her; nothing was read a second time when the voice
     was given up.
   - The same, attempts failing at once (Part A, practice): three
     attempts in 2.5 seconds, none of which reached the server; the
     screen read the sets 2.5 seconds after the press, and its line was
     the one of a room without her from the first retry.
   - A cut while she presents the first step (Part A, practice, twice).
     With attempts running to their limit: the panel said the connection
     had dropped, the step's line kept the conversation's words, and 28
     seconds later the voice was given up and the screen read both sets
     at that moment, its line now the one of a room without her; "try
     again" on an open connection told her "The screen has read it
     aloud", and she said she was back and asked only which set. With
     attempts failing at once: the screen began to read 2.5 seconds after
     the cut.
   - A cut 20 seconds after she had presented both sets to the end
     (Part A, practice): the voice was given up 2.7 seconds later, and
     nothing was read in the 16 seconds that followed; the set chosen
     then was read by the screen at once.
   - A cut before the clip, in practice (Part C): the cut came 2 seconds
     after she was given the step, in her first sentence, and the clip
     was started while the voice was being opened again; the voice was
     given up 28 seconds after the cut, 19 seconds into the clip, and
     nothing was read in the 25 seconds the clip went on playing; when
     the student paused it the screen read the lead-in and both questions
     at once (17 seconds of reading).
   - A cut during the clip, in practice (Part C, twice; the clip watched
     to its end in the second): nothing was read while the clip played,
     and nothing when it ended, since she had asked both questions before
     it; "try again" told her that the student "has watched it" and "do
     not present it again", and she said: "I'm back. You just saw the
     clip, so let's go to your recorded answer when you're ready."
   - A cut during the clip, in learning (Part C): she had said the
     lead-in and what the two questions will ask; the cut came 5 seconds
     into the clip and the voice was given up 2.7 seconds later; nothing
     was read for the rest of the clip (1:46); when it ended the screen
     read the lead-in and both questions, the first line 1.9 seconds
     after the end (a line never read before takes that long to arrive)
     and 17 seconds in all; "try again" told her that the clip was
     watched and "The screen has read it aloud", and she said she was
     back and went to the first question.
   (In one more session the stand-in microphone's track had ended before
   the voice opened. It showed only that a voice with no live microphone
   is given up at once, with no second attempt.)
   These walks, and a reading of the room after 1082b7f, found what
   348264a fixed: a step Aria had presented given to her to present
   again when the connection went while she talked about it later; a
   step left with nobody to present it when her voice failed for good in
   the middle of it, while the panel said that she keeps reading the
   questions; the conversation's words on a step's line for as long as a
   voice that never got through was tried again, with the screen reading;
   and a connection that opened after the clip told that the clip was
   not watched yet. Each case was walked once on the code as it now is,
   with the sound off. What they leave open is in section 6 (the wait
   while a voice that was in the room is opened again, the first seconds
   of the line on a network that blocks the voice, two drops in a row)
   and in `IMPLEMENTATION-STATUS.md`, section 6.
   Not walked against the provider: Part B (the development world's
   student had a Part B practice of another working session open, which a
   new one would have ended); a second viewing of the clip;
   a personal topic; a retry; "hear again" asked of Aria by voice; a help
   the student may not have; a refusal of the grant; anything on a phone.
   A simulation's room was not opened again after Aria came to lead
   learning and practice: it takes the same path as a room without her,
   and rests on that walk and on the tests.
   Each fix was seen to hold in one or two conversations, which shows that
   it can hold and not how often it does: what a model says varies from
   one conversation to the next. Not known from any of it: how she
   sounds, how well she hears a real second-language speaker in a
   classroom, and whether the pace feels right to a person.
2. The recorded voice of a simulation: nothing has been recorded with the
   provider, and no person has heard a recording.
   What was done instead, on 2026-12-09: a walk by hand in a desktop
   browser against the same local stand-in, on a development world reset
   with the `review` seed. A stub answered each speech request with a
   quiet hum; a synthetic tone was the microphone; the server was kept
   from reaching any other host. Walked that way:
   - the administrator's card: 0 of 17 and 0 of 15 lines at first. One
     press recorded all 32 in four calls and moved focus to the result.
     The stub received 32 requests, each a different line, with the model
     and the voice of section 3;
   - a whole simulation of a student without AI consent, at 5 units. The
     equipment check played the first sentence of the instructions from
     its recording. Every step was then read from the recordings: the
     room asked the server for 32 lines and each came back as a recording
     (the equipment check, 12 lines of Part A's offer, 1 more for the
     chosen set, whose other three were kept from the offer, 6 of Part B,
     7 and 5 of Part C). "Listen again" asked the server for nothing. The
     device's voice was asked for no line, and the stub received no
     request while the simulation ran;
   - a student at 4 units, whose simulation uses sets nobody approved:
     the equipment check and the first step of Part A asked the device's
     voice, and no recording was asked for, although those lines of the
     script were recorded;
   - a student with AI consent: the same recorded reading, no conversation
     panel, and again no request to the stub;
   - a recording that fails in the middle of a step (the third line of
     Part A's offer was dropped on its way to the room): the two lines
     before it played, the device's voice was asked for the rest of that
     step, and the next step played from the recordings again.
   What that walk cannot show: how a recording sounds (the stub's clips
   are a hum), and the device's voice, which the test browser lists and
   never speaks. There the room showed the lines in writing, as it should;
   after the failed recording the wording stayed on screen until a reading
   completed, and that answer was marked for the teacher as shown in
   writing. Extra time was not walked (its test passes). The walk found
   one defect, a line said twice on the administrator's card, fixed in
   dadac96.
   Open before any recording with the provider: its terms and agreement,
   because the wording of the confidential bank's approved sets is sent
   (`PRIVACY-AND-SECURITY.md`, section 13); and a step where a person
   listens to each recording and approves it before students hear it,
   which is not built.
3. The speech model behind the natural reading and the recorded voice is
   retired by the provider on 2027-01-06. Lines recorded before then keep
   playing. From then on a set that is approved or changed cannot be
   recorded in the same voice, and a simulation that uses it is read by
   the device until every line is recorded again under a new recorded
   voice (a new id in `RECORDED_VOICE`, with another model). For learning
   and practice: another model, or the device's voice alone. The owner's
   decision.
4. Phones: the player and the recorder were checked on a desktop browser
   only; a phone may need a touch on the video for its first play (the room
   says so), not checked on iOS or Android.
5. Recording while a clip is on screen was not tried in a browser (the test
   browser has no microphone).
6. `hideCaptions` relies on player methods that YouTube does not document;
   check it again whenever YouTube changes its player.
7. The speech detector on real voices, in quiet, noisy and clipped
   recordings (`CALIBRATION-PROTOCOL.md`, section 3).
