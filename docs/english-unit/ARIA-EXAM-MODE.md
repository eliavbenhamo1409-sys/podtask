# Exam mode: a neutral examiner, and no model in the room

The simulation. No model takes part in it while it runs, so no model can
rephrase a question, add one, hint or comment. What she hears is fixed
lines, played from recordings made in advance or read by the device's
voice.

## What the server enforces (`modes.ts`)

| Rule | Exam |
| --- | --- |
| Session kinds | simulation only |
| A live voice | Never: `student.session_voice` answers `exam_mode`, also after the exam ended, and never calls the provider; timings are refused. The room shows no conversation switch |
| The reading voice | Recordings made in advance in Aria's voice, when every line of the simulation was recorded before it was created; otherwise the device's voice, for all of it. From an exam `student.read_aloud` never calls a provider and asks for no consent: it hands over a stored recording or answers `not_recorded` |
| Help | None: every help action is refused (`help_not_in_this_mode`) |
| Written support | Never |
| A new attempt, another set | Never |
| The form | Locked when the session is created; Part A offers two sets, she chooses one |
| Content | The practice bank and the confidential bank |
| Clock | Kept by the server, accommodations included |
| Scored | Yes; a second, independent evaluation for every answer |
| Feedback | Only after the session ends; results stay closed while it runs |
| Question wording | Spoken; only keywords on screen, as in the exam |

## What she hears

Fixed lines, read as written, then the lead-in and the two questions of the
set as stored (`sessions/exam-script.ts`, version `eu-exam-script-1`). The
lines are ours, written after the examiner's general instructions in the
Ministry's simulation and the part descriptions in `cobe-structure.ts`.
They are not the Ministry's script, and they say this is practice, never the
official exam.

One of two voices reads a simulation. The server says which in her view
(`recorded_reading`), by what was recorded when the session was created:

- **The recorded voice** (`voice/recorded.ts`). Each line was recorded in
  advance in Aria's voice, by a unit administrator's own action in the
  content library (`AUDIO-VISUAL-CONTRACTS.md`, section 3). A simulation
  is read from the recordings only when every line it will read was
  recorded before the session was created: the sentence of the equipment
  check, the script, Part A's offer of both sets, Part B and both sets of
  Part C. The same recordings play for every student, with or without AI
  consent. Her session calls no provider and sends nothing of hers
  anywhere.
- **The device's voice** (`lib/english-unit/client/speech.ts`), word for
  word, when the simulation is not wholly recorded: nothing was recorded
  yet, it uses a set nobody approved (only approved sets are recorded), a
  set was approved or changed since, or a line of the script changed. It
  then reads all of it, to the end; lines recorded while she is in the
  session change nothing for her.

So a simulation never changes its voice by design. The one exception is a
failure: a recording that does not arrive within 4 seconds, or will not
play, leaves the rest of that step to the device's voice, and the next
step asks for the recordings again; after two failures in a visit the
device reads alone. When the device cannot read either, the screen shows
the wording and reports it (`student.prompt_fallback`), which the teacher
sees.

Before she begins, the instructions are on screen in writing. Only their
first sentence is spoken, as the sample of the equipment check, in the
voice that will read her simulation.

The recorded voice is the owner's decision (December 2026): recordings
made in advance, the same for every student, and no call to a provider
from any student's session. A recording is a speech synthesis of the given
text. It writes no word of its own, and no model is in the room when it
plays. Two things the decision brings with it:

- Recording sends the wording of the script and of every approved set a
  simulation may use, the confidential bank's included, to the provider,
  once (`PRIVACY-AND-SECURITY.md`, section 6).
- Nobody has to listen to a recording before students hear it. The room
  plays a recording only under the exact words it was made from, but that
  it says those words, and says them well, was checked by no person. A
  step where a person listens and approves is not built
  (`AUDIO-VISUAL-CONTRACTS.md`, section 8).

Aria's live voice takes no part in an exam: its room asks for none, and
the server refuses a grant before any provider is called
(`voice-live.test.ts`).

Tests: `voice-recorded.test.ts` (a whole simulation of a student without
AI consent, read from the recordings with no call to the provider; one
voice per simulation; extra time), `voice-live.test.ts` (`read_aloud` in an
exam), `live-voice-core.test.ts` (what the room asks for, and the
hand-over to the device).

## What her screens hold

- No answer key, no support, nothing of a clip's analysis.
- No set's wording before she reaches it: not before the exam begins, not
  the next part's, not the second Part C set while she answers the first.
- No set the session does not use.

`tests/english-unit/api-projection.test.ts` walks a whole simulation and
searches every student view at every step for all of these.

## Confidential sets

A set from the confidential bank is shown only in an exam. Outside one,
any view that would show it refuses (`content_withdrawn`), and a voice
grant for a session behind which such a set stands is refused before the
provider is called.

One thing leaves the unit: when an administrator records the simulation's
lines, the wording of the approved confidential sets is sent to the
reading provider, once, as text to be spoken. A simulation that plays the
recordings sends nothing.

## Accommodations

A teacher can set extra time (the clock grows by that share), that the
wording stays on screen, and that the clip's own captions may be turned on
in Part C (`clip_captions`; without it a clip plays with captions off in an
exam). Nothing else about the exam changes (TEACHER-DASHBOARD.md,
Accommodations).
