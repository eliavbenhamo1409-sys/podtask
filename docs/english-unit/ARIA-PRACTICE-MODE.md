# Practice mode: she answers on her own, help only when she asks

What practice mode allows, and where each rule is enforced. The common
parts of Aria's instructions are in ARIA-MASTER-PROMPT.md.

## What the server enforces (`modes.ts`)

| Rule | Practice |
| --- | --- |
| Session kinds | part, focus |
| A live voice | Yes, with AI consent on record, the current notice read and a provider configured |
| Help | repeat_question, explain_question, help, retry, each recorded on the answer |
| Written support | Only what she asked for, on the answer she asked on |
| A new attempt | Yes, with the help she already had on that set |
| Scored | Yes, a practice score |
| Feedback | After each answer (`feedback.ts`, checked by code before she sees it) |
| Content | The practice bank only |
| Clock | None |
| Question wording | On screen; asked by Aria in the same words, or read aloud by the screen |
| Weight in the learning profile | 0.7, times 1 / 0.6 / 0.3 for independent / light / significant help |

## Assisted and independent work, kept apart

Every answer carries its help (`assistance.events`) and an assistance
level:

- **independent**: no help, or only `repeat_question`;
- **light**: one `explain_question` or one `help`;
- **significant**: two `help`, or `help` and `explain_question`.

The level is on the student's results and on the teacher's screens, and it
reduces the answer's weight in the learning profile. Help is what
`student.help` recorded, nothing else.

## What her screen reveals

`repeat_question` reveals nothing. `explain_question` reveals the simpler
wording, `help` the ideas and the useful language, of the open answer's set
only (`revealedSupport` in `sessions/view.ts`). After she submits, the next
answer starts with none. A new attempt keeps the help she already had on
that set, because she has seen it.

## What Aria may do

As the spec asks: ask one follow-up question, encourage her to say more, or
suggest another try. Not: explain the questions, suggest words or sentences,
give example answers or correct mistakes, except with the help the student
asked for. After an answer, one short sentence, never whether it was good,
complete or correct. English only.

- **Help.** When the student asks, the help is recorded first and Aria
  helps with what it gives and nothing more. On GPT-Live the voice hands
  the request to the model behind it, which calls `use_help`; the room does
  what the step's own button does, with the same guards, and returns what
  the screen shows now. A "retry" asked by voice only opens the step's own
  confirmation: Aria never discards an answer.
- **When the student is stuck** Aria stays calm and kind and offers the
  help the screen has ("Would you like me to put the question another
  way?", "Would you like a few ideas?"). On a yes she delegates to the
  model behind her, the help is recorded as above, and she asks again
  with exactly what it gave. She
  does not ease a question on her own: an easier question is help, and
  help in practice is on the record.
- **Saying a question again**, in the same words, is not help
  (`repeat_question` leaves an answer independent), so she may do it
  herself with no record. "Hear again" on the screen is the screen's own
  reading, word for word: she is told as it starts and when it is over,
  is silent while it reads, and does not say the questions again after
  it.
- **Her material** is the same as the screen's at the same step: the sets,
  the clip's title, and the support revealed on the open answer. No answer
  key and nothing of the clip's analysis. Her instructions are rebuilt at
  every grant, so what she knows follows what the screen has shown.

## In the room, with her live voice

- **Aria opens the conversation.** Her voice connects as the conversation
  begins, her opening message asks for a hello in one short sentence, and
  the step waits for it (`AUDIO-VISUAL-CONTRACTS.md`, section 6).
- **Aria leads it** (the owner's decision of 2026-12-09;
  `ARIA-MASTER-PROMPT.md`, "Aria leads"). She offers the two sets in her
  own words and asks which the student would like; the student may say it
  or press a set. She then says the lead-in and asks the two questions in
  the words the screen shows, and invites the student to press the
  microphone and answer both in one recording. Before the recording she
  may talk with the student briefly and warmly, with no hint about the
  answer. In Part C she asks the questions before the clip, as in the
  exam.
- The screen shows the same sets in writing. It reads them aloud, word for
  word, in a natural voice (the device's voice when that fails) when the
  student asks to hear them again, and whenever no live voice is in the
  room, also when her voice goes for good before she has presented a
  step (`AUDIO-VISUAL-CONTRACTS.md`, sections 3 and 6).
- **Aria does not hear the answer the student records.** Her microphone is
  muted to Aria before the recorder starts and until the recording ends,
  and Aria's own sound is off meanwhile, so the recording holds the student
  alone. Between answers they talk.
- After an answer is submitted Aria says one short sentence, and the next
  step waits for it.

## The limit of a prompt

Aria's conduct in practice rests on her instructions, and a model can
drift. Since she leads the conversation, she also speaks before each
recording, which is one more place where she could say more than practice
allows (a hint, an easier wording nobody asked for). What keeps the record
honest is on the server: help she gives without a recorded request does
not count as help, does not change the assistance level, and the
evaluation never hears her. A practice answer whose conversation went
wrong is still scored on the recording alone, and the record cannot show
that it was eased.

## Tests

- `tests/english-unit/voice.test.ts`: the sets and nothing more, the support
  only once she asked for it, the rules of the mode.
- `tests/english-unit/voice-live.test.ts`: on GPT-Live, the rules of
  leading a practice conversation (the questions in their own words, help
  only through the app), and that none of learning's rules is in its text.
- Walked against the provider on 2026-12-09, in Parts A and C, with
  recorded sentences for a microphone and nobody listening
  (`AUDIO-VISUAL-CONTRACTS.md`, section 8, item 1). In those runs she
  asked the questions in the screen's words, offered help without giving
  it, and gave it only after a yes, on the record.
- `tests/english-unit/api-projection.test.ts`: at every step of a practice
  session in each part, her screens and Aria's instructions are searched for
  answer keys, clip analyses and support she did not ask for.
