# English Unit: audio and video contracts

| | |
| --- | --- |
| Status | Partly built. The recording, its upload and storage, a teacher's listening, the reading voice and the clip player are built and tested in code; the recorder and the player were checked in a desktop browser only. The live voice is a contract with no provider and no client (section 6). No real voice has been measured by the speech detector. |
| Verified against | The code at commit 57f71f1, by reading it and by the tests named in each section. The exam rules about lengths and files are in `SCORING-RULES.md` and `COBE-SPECIFICATION.md`; this page states none of them. |
| Code described | `lib/english-unit/client/recorder.ts`, `upload.ts`, `speech.ts`, `youtube.ts`; `components/english-unit/room/` (`answer-step.tsx`, `clip-player.tsx`, `room-parts.tsx`, `use-devices.ts`); under `supabase/functions/_shared/english-unit/`: `services.ts` (`EU_LIMITS`, `VoiceService`), `usecases/student-sessions.ts`, `usecases/student-voice.ts`, `evaluation/audio.ts` and `wav.ts` |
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
microphone off (`device_lost`); the next recording asks for it again. A take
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

Lines are read aloud by the device's own English voice (`speech.ts`): the
lead-in and questions of a set, or the simulation's fixed lines, word for
word. **No generative model takes part**, so nothing can be rephrased, added
or hinted at. The voice is picked from the device's English voices (US, then
British; a voice of the device itself before a network one).

| Outcome | Meaning | What the room does |
| --- | --- | --- |
| done | every line was read | goes on |
| stopped | a new reading or a stop ended it | nothing |
| blocked | the browser refuses to speak before a touch, or no sound started within 3 seconds | offers a button |
| unavailable | the device cannot read English aloud | shows the lines in writing |

"Speaking" is reported only between the engine's own start and end events
(`NEURAL-INTERFACE.md`). Tests: `aria-state.test.ts`, the five reading-voice
tests (on a faked engine).

## 4. The clip (Part C)

| Rule | How |
| --- | --- |
| Only YouTube's official embed | The room makes its own iframe on `youtube-nocookie.com` (privacy-enhanced mode) and drives it with YouTube's IFrame Player API. **Nothing of a video passes through this app: it is never downloaded, copied or uploaded again.** |
| Only a clip that may be played | A clip goes out only after a person played it in the content screen (`content.video_playback`) and its rights allow embedding (`embed_only`) |
| The part of the video the clip is | `start` and `end` of its range; the room pauses it just before the end so YouTube's end screen never shows |
| Documented player parameters | English player and captions language, no related videos from other channels, no annotations, inline play on phones |
| Exam mode | YouTube's controls and keyboard are off, and the room's own buttons play it. Captions are on only where a teacher set them as an accommodation (`cc_load_policy`); otherwise they are turned off each time it plays (`hideCaptions`, which uses player methods missing from the API reference) |
| Practice and learning | YouTube's own controls (seeking, captions) are there too |
| Sounds never overlap | The clip silences Aria when it starts; Aria's voice and the microphone pause it; it does not play while a recording is made |
| Nothing over the player | YouTube's Required Minimum Functionality: what the student needs is said under the player. YouTube's own title and "Watch on YouTube" link stay, also in a simulation |
| A clip that cannot be played | Part C closes as unavailable content, never as a zero (`sessions.test.ts` "a clip that cannot be played") |

Details, and how the player was checked: `VIDEO-LIBRARY.md`, section 7.

## 5. Aria's state on screen

Driven only by the states above (recording, saving, the reading voice, the
network, the end): `NEURAL-INTERFACE.md`.

## 6. The live voice (a contract, not connected)

`VoiceService` (`services.ts`) is what a provider adapter has to implement:
`mint` opens a provider session for one unit session, with instructions the
server built for its mode (`voice/instructions.ts`), the listening policy
("patient": a pause, a search for a word or a self-correction does not end
her turn) and the list of help actions the model may call. The grant goes to
the student's browser, so the instructions hold nothing she may not see, and
it is never a long-lived key.

| Rule | Value |
| --- | --- |
| Modes | learning and practice only; an exam gets no grant and the provider is never called |
| Who | a student with AI consent on record, in an open session of her own |
| How often | 8 grants per session in 10 minutes |
| Timings the client reports (`student.voice_metric`) | connect, first audio, response start (milliseconds, bounded), reconnects; at most 500 per session; no audio and no text (`VOICE-PERFORMANCE.md`) |

No adapter, no client and no provider exist (`supabase/functions/eu/index.ts`
wires `voice: null`). The room works without it: the reading voice reads the
lines, and the student records her answers. Tests of the contract:
`voice.test.ts` (16 tests, with a scripted service).

## 7. What never happens

- No video is downloaded, stored, re-uploaded or analysed from copied frames.
- No camera is opened. No emotion, mood or personality is read from the
  voice or a face; nothing is derived from an accent.
- No recording is sent to a model without AI consent on record
  (`EVALUATION-ARCHITECTURE.md`, section 7), and none is sent today at all
  (no model is connected).

## 8. Open items

1. The live voice: adapter, client, provider, and the notice naming the
   provider (a new notice version) before it is used.
2. Phones: the player and the recorder were checked on a desktop browser
   only; a phone may need a touch on the video for its first play (the room
   says so), not checked on iOS or Android.
3. Recording while a clip is on screen was not tried in a browser (the test
   browser has no microphone).
4. `hideCaptions` relies on player methods that YouTube does not document;
   check it again whenever YouTube changes its player.
5. The speech detector on real voices, in quiet, noisy and clipped
   recordings (`CALIBRATION-PROTOCOL.md`, section 3).
