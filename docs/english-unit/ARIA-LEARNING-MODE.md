# Learning mode: Aria teaches, nothing is scored

What learning mode allows, and where each rule is enforced. The common
parts of Aria's instructions are in ARIA-MASTER-PROMPT.md.

## What the server enforces (`modes.ts`)

| Rule | Learning |
| --- | --- |
| Session kinds | intro, part, focus |
| A live voice | Yes, with AI consent on record and a provider |
| Help | repeat_question, explain_question, help, retry |
| Written support | Shown when she asks for it |
| A new attempt | Yes |
| Scored | Never |
| Feedback | None (nothing is assessed) |
| Content | The practice bank only |
| Clock | None |
| Question wording | On screen, and read aloud |
| Weight in the learning profile | 0.3, times 1 / 0.6 / 0.3 for independent / light / significant help |

A learning session is never scored: its results screen shows no answers,
only what to practise next (`sessions/results-view.ts`).

## What Aria may do

As the spec asks: explain a question, teach vocabulary, give examples,
correct mistakes that get in the way of meaning, suggest better wording, ask
for another try, and show how a good answer could be built. The
instructions say so in those words.

- **Teaching material.** She is given each set's whole written support and,
  for an approved set, what a good answer could include (one way among many;
  an opinion is never wrong). For an approved Part C clip she is given what
  happens in it, with times, so she can point the student to a moment. She
  is told never to add anything that is not written there.
- **After an answer** she may say one thing that worked, one thing to
  improve and a better way to say something, and offer another try.
- **Help on her own.** She calls `use_help` when the student asks for help,
  so that it is recorded; she may also help without being asked.
- **Pronunciation.** Only when a word could not be understood. An accent is
  not a mistake.

## Language

English, with a few words of Hebrew when the student is stuck, then back to
English. Her Hebrew uses forms that assume neither a girl nor a boy (the
infinitive or the plural). Hebrew is allowed in learning mode only.

## What she is never given

- An answer key's alternatives, evaluator notes or grading guidance.
- What a good answer includes, or what happens in a clip, when nobody
  approved it.
- Anything from the confidential bank.
- Scores, skill levels, earlier sessions, other students, or anything that
  identifies her.

## The first meeting (`intro`)

A learning session of its own, about six minutes, not a test. Aria explains
that she wants to hear how the student speaks so practice can fit her,
explains the three parts of the exam, asks a few easy questions about her
life one at a time, avoids sensitive subjects, and suggests where to start.
It has no sets and no help tool.

Open: the spec's initial pedagogical snapshot from this meeting is not
built. The intro creates no evidence for the learning profile.

## Tests

`tests/english-unit/voice.test.ts`: the teaching material in learning, the
answer key only where a person approved it, the clip's content only for an
approved clip, the intro, the rules of the mode, and the builder applying
the mode rules on its own.
