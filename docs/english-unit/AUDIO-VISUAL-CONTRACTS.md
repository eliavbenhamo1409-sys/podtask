# English Unit: audio and video contracts

| | |
| --- | --- |
| Status | Partly built. The recording, its upload and storage, a teacher's listening, the reading voice, the clip player and Aria's live voice are built and tested in code; the recorder and the player were checked in a desktop browser only. The live voice (section 6) and the natural reading voice (section 3) are connected to OpenAI in code, behind the unit's own key, and have **not been run against the provider**: no key was set where they were built. The room's side of both was walked by hand in a desktop browser against a local stand-in for the provider (section 8, item 1), which shows the room's wiring and nothing about the provider. No real voice has been measured by the speech detector. |
| Verified against | The code at commit 2ba91ff, by reading it and by the tests named in each section. The exam rules about lengths and files are in `SCORING-RULES.md` and `COBE-SPECIFICATION.md`; this page states none of them. |
| Code described | `lib/english-unit/client/recorder.ts`, `upload.ts`, `speech.ts`, `reading-voice.ts`, `live-voice.ts`, `live-voice-core.ts`, `room-voice.ts`, `youtube.ts`; `components/english-unit/room/` (`answer-step.tsx`, `choose-step.tsx`, `clip-player.tsx`, `live-panel.tsx`, `room.tsx`, `room-parts.tsx`, `use-devices.ts`, `use-live-voice.ts`); under `supabase/functions/_shared/english-unit/`: `services.ts` (`EU_LIMITS`, `VoiceService`, `ReadingService`), `usecases/student-sessions.ts`, `usecases/student-voice.ts`, `voice/` (`instructions.ts`, `notes.ts`, `live-provider.ts`, `reading-provider.ts`), `evaluation/audio.ts` and `wav.ts`; `supabase/functions/eu/index.ts`; `lib/english-unit/server/dev-voice.ts` |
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
questions of a set, or the simulation's fixed lines. There are two voices,
and neither writes words of its own, so nothing can be rephrased, added or
hinted at.

**The device's voice** (`speech.ts`) reads in an exam and a simulation
always, and everywhere when the natural voice is not offered or fails. It is
picked from the device's English voices (US, then British; a voice of the
device itself before a network one).

**The natural voice** (`reading-voice.ts`, `student.read_aloud`,
`voice/reading-provider.ts`) reads in learning and practice only, for a
student with AI consent who read the current notice, when the provider is
configured (the live voice's gate, section 6). It is a speech synthesis
(OpenAI's `gpt-4o-mini-tts`, voice `marin`): it turns given text into
sound and is told to change no word.

| Rule | How |
| --- | --- |
| Only the line on screen | The browser asks for a line by its place in the step; the server takes the text from the session's own view, never from the browser, so nothing else can be read with it |
| Only the line is sent | The provider gets the line's text and a delivery instruction, nothing about the student or the session |
| The clip is the line | Each clip comes back with its text; the room plays it only if that text is the line on its screen |
| One line at a time | The next line is fetched while one plays; a line read once is kept on the server instance and in the room, so "listen again" costs nothing |
| Any failure falls back | No clip within 8 seconds, a different text, a clip that will not play: the device's voice reads on from that line, so every line is heard. After two failures in a visit the natural voice is not asked again |
| Never in an exam | `read_aloud` answers `exam_mode` and the provider is never called; the room gives an exam no natural source at all |

| Outcome | Meaning | What the room does |
| --- | --- | --- |
| done | every line was read | goes on |
| stopped | a new reading or a stop ended it | nothing |
| blocked | the browser refuses to speak before a touch, or no sound started within 3 seconds | offers a button |
| unavailable | the device cannot read English aloud | shows the lines in writing |

"Speaking" is reported only between the engine's own start and end events,
or while a clip actually plays (`NEURAL-INTERFACE.md`). Tests:
`aria-state.test.ts`, the five reading-voice tests (on a faked engine), the
five natural-reading tests in `live-voice-core.test.ts` (on a faked audio
element and device), and in `voice-live.test.ts` the provider's request,
its failures and `read_aloud`'s gate (on a stub of the provider).

The provider retires its current speech models on 2027-01-06
(`VOICE-PERFORMANCE.md`). The model is an option and any failure leaves the
line to the device's voice, so a retired model degrades to the device's
reading, never to silence. Clips rendered and checked in advance are the
lasting path (section 8).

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
natural reading only when its own secret `EU_OPENAI_API_KEY` is set
(`eu/index.ts`); the main product's OpenAI secrets are never read. The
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
| Modes | learning and practice only; an exam (also a simulation) gets no grant and the provider is never called |
| Who | a student with AI consent on record who read the current notice (it names the provider), in an open session of her own |
| How often | 8 grants per session in 10 minutes |
| What the session is sent | the voice's instructions, the backend's prompt, the greeting, the `use_help` tool (backend only); `store: false`; a one-way safety identifier (a hash), never who she is |
| What the browser may send on the data channel | a room note, mute and unmute of her microphone, the answer to a help call, close; never a change of the prompts or the tools |
| What the browser receives on it | Aria's words as she says them, the handover's lifecycle, errors; never the session's configuration, the student's transcript or usage |
| A dropped connection | opened again, twice in a row at most; after that the voice is off and the room goes on without it, until she presses "try again". Never after the session has ended: a voice that drops during the goodbye closes there |
| Timings the client reports (`student.voice_metric`) | connect, first audio, response start (milliseconds, bounded), reconnects; at most 500 per session; no audio and no text (`VOICE-PERFORMANCE.md`) |

**Turns between the screen and Aria** (`room-voice.ts`):

- Sounds never overlap. While the screen reads, a clip plays or the student
  records, Aria's sound is off. While the screen reads or a clip plays, her
  microphone is muted to Aria too.
- While the student records an answer, Aria hears it in learning (she may
  talk about it afterwards) and does not hear it in practice. The mute is
  set before the recorder starts.
- Aria opens the conversation. A connection opens as soon as the
  conversation begins, and the screen's next reading waits for her first
  words on it: up to 8 seconds for her to join, then up to 4 for her first
  word, then until she has finished (12 seconds at most). After that the
  screen reads on without them. The set is on screen from the first moment;
  only its reading waits. This holds for every connection the room opens:
  the first (her hello), one after "try again" or after the room was
  entered again (a word that she is back). Before the session begins the
  panel says that Aria joins when it does.
- The room never opens a connection while the screen reads, a clip plays or
  an answer is recorded, where her first words would play unheard: it opens
  one when that ends. A dropped connection is different: while the session
  lasts it is opened again by itself whatever the room is doing, and is not
  waited for, so her word on coming back may play unheard; the room's next
  note brings her in. Once the session has ended it is not opened again
  (the last point of this list).
- Each new step waits for Aria to finish: at once while she is quiet, up to
  8 seconds for her reply after an answer is submitted, and never longer
  than 12 seconds (30 after a submitted answer). She is told of a submitted
  answer before the screen moves on, so the next step's reading already
  waits for her word about it; and when that answer ends the session, she
  hears of the answer first and of the ending after it.
- After a step was read the room tells her so, and her instructions ask for
  one short sentence that invites the student to go on (to choose a set, to
  watch the clip, to answer when ready), never a reading or a rewording of
  the questions. A step that settles while an answer is being recorded is
  not told to her then (the note is kept for the next connection), and her
  instructions say to stay silent about a step while an answer is recorded.
  The note stands for where the room is only from when the step settled
  until it is left: a connection that opens while the next step is still
  being read (after "answer again", or a reconnection) is told nothing of
  the step before, and hears of the new one once it has been read.
- The screen tells her what it did with room notes (`voice/notes.ts`): the
  step on screen, a recording started, an answer submitted, a help used and
  what it shows, the clip ended, the session ending. A note says what the
  screen did, never what to answer, and holds only what the screen shows at
  that moment.
- Help she asks for by voice goes through the step on screen: the model
  calls `use_help`, the step does what its own button does with the same
  guards, and the model hears only what the screen did. A retry only opens
  the step's own confirmation; Aria never discards an answer herself.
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
A problem is worded on screen (no AI consent, the notice not read, not
configured, too many attempts, unavailable, the connection failed, the
browser cannot do it), with the action that fixes it where there is one.

**For screen readers.** Her words appear as captions on screen only; each
finished utterance goes once to a polite log. A caption is of what can be
heard: words that reach the room while her sound is off (the screen
reading, a clip, a recording) are neither shown nor logged, and never join
what she says next. Speaking, listening and
working are shown and never announced, so a screen reader does not talk
over her.

Tests: `voice.test.ts` (16 tests, the contract with a scripted service);
`voice-live.test.ts` (the adapter's request on a stub of the provider, its
refusals and failures, the gate on Live, `read_aloud`);
`live-voice-core.test.ts` (speech edges, events, timings, captions, notes,
help results, and the visit's turns on a fake voice). The WebRTC
connection itself has no automated test; it was walked by hand against a
local stand-in (section 8, item 1).

## 7. What never happens

- No video is downloaded, stored, re-uploaded or analysed from copied frames.
- No camera is opened. No emotion, mood or personality is read from the
  voice or a face; nothing is derived from an accent.
- No recording is sent to a model without AI consent on record
  (`EVALUATION-ARCHITECTURE.md`, section 7), and no assessment model is
  connected, so none is sent today. The live voice hears the microphone
  only during a conversation, with the same consent, and never in an exam;
  nothing of the conversation is stored.
- No generative voice takes part in an exam or a simulation: their fixed
  lines are read by the device's voice.

## 8. Open items

1. The live voice and the natural reading have not been run against the
   provider: a first run with a real microphone, then the timings
   (`VOICE-PERFORMANCE.md`), before any real student uses them.
   What was done instead, on 2026-12-08: the room was driven by hand in a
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
   arrives with its greeting, how long it takes, how it sounds. Part C (a
   clip, and a step that follows a submitted answer) and a simulation were
   not walked, because the development world offers its test students no
   clip and no simulation that can start; those paths rest on the tests
   alone. Of thirteen connections one never opened on the stand-in's side;
   the room opened another after its 12-second limit, and it did not
   happen again.
2. A provider voice in an exam or a simulation: today the device's voice
   reads their fixed lines, as written. Whether a natural voice may read
   them (clips rendered in advance, the same for every student) is the
   owner's decision; nothing of it is built.
3. The speech models behind the natural reading are retired on 2027-01-06.
   Before then: clips rendered and checked in advance, another model, or
   the device's voice alone (the owner's decision).
4. Phones: the player and the recorder were checked on a desktop browser
   only; a phone may need a touch on the video for its first play (the room
   says so), not checked on iOS or Android.
5. Recording while a clip is on screen was not tried in a browser (the test
   browser has no microphone).
6. `hideCaptions` relies on player methods that YouTube does not document;
   check it again whenever YouTube changes its player.
7. The speech detector on real voices, in quiet, noisy and clipped
   recordings (`CALIBRATION-PROTOCOL.md`, section 3).
