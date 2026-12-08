# Exam mode: a neutral examiner, and no model at all

The simulation. No generative voice model takes part in it, so no model can
rephrase a question, add one, hint or comment.

## What the server enforces (`modes.ts`)

| Rule | Exam |
| --- | --- |
| Session kinds | simulation only |
| A live voice | Never: `student.session_voice` answers `exam_mode`, also after the exam ended, and never calls the provider; timings are refused. The room shows no conversation switch |
| A natural reading voice | Never: `student.read_aloud` answers `exam_mode` and never calls the provider; the room gives an exam no natural source |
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

The device reads them word for word with its own English voice
(`lib/english-unit/client/speech.ts`). When it cannot, the screen shows the
wording and reports it (`student.prompt_fallback`), which the teacher sees.

Connecting Aria's live voice (GPT-Live) and the natural reading voice to
learning and practice changed nothing here: an exam's room asks for
neither, and the server refuses both before any provider is called
(`voice-live.test.ts`). Whether an exam's fixed lines may be read by a
natural voice instead of the device's (clips rendered in advance, the same
for every student, still with no generative model in the room) is the
owner's decision; nothing of it is built (`AUDIO-VISUAL-CONTRACTS.md`,
section 8).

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

## Accommodations

A teacher can set extra time (the clock grows by that share), that the
wording stays on screen, and that the clip's own captions may be turned on
in Part C (`clip_captions`; without it a clip plays with captions off in an
exam). Nothing else about the exam changes (TEACHER-DASHBOARD.md,
Accommodations).
