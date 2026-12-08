# Learning mode: Aria teaches, nothing is scored

What learning mode allows, and where each rule is enforced. The common
parts of Aria's instructions are in ARIA-MASTER-PROMPT.md.

## What the server enforces (`modes.ts`)

| Rule | Learning |
| --- | --- |
| Session kinds | intro, part, focus |
| A live voice | Yes, with AI consent on record, the current notice read and a provider configured |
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
- **Other right answers.** Each element of an approved key comes with some
  of the other valid ways to meet it (the key's alternatives), and a Part C
  fact with the moment the clip shows it. The spec asks that she know which
  other answers may be right. She is told the list names only some of them,
  and to accept any answer that means the same in the student's own words.
  The alternatives are kept whole, at most 3 per element and 160 characters
  in all (`VOICE_RULES`); one that does not fit is left out, never cut.
- **A clip nobody approved.** She is told she does not know what happens in
  it, so the key of its sets, which speaks of it, is not given either, even
  when the sets themselves were approved.
- **After an answer** she may say one thing that worked, one thing to
  improve and a better way to say something, and offer another try.
- **Help on her own.** She calls `use_help` when the student asks for help,
  so that it is recorded; she may also help without being asked.
- **Pronunciation.** Only when a word could not be understood. An accent is
  not a mistake.

## In the room, with her live voice

- **Aria opens the conversation.** Her voice connects as the conversation
  begins, her opening message asks for a hello in one short sentence, and
  the screen's first reading waits for it. After each reading her
  instructions ask for one short sentence that invites the student to go
  on (`AUDIO-VISUAL-CONTRACTS.md`, section 6).
- The screen reads each set aloud, word for word, in a natural voice (the
  device's voice when that fails); Aria never reads a set herself and never
  changes its wording (`AUDIO-VISUAL-CONTRACTS.md`, sections 3 and 6).
- **Aria hears the answer the student records**, so that she can talk about
  it afterwards. She stays silent while it is recorded.
- After an answer is submitted the screen waits for her reply before it
  reads on.
- Help the student asks for by voice goes through the step on screen, with
  the same record and the same guards as its buttons.

## Language

English, with a few words of Hebrew when the student is stuck, then back to
English. Her Hebrew uses forms that assume neither a girl nor a boy (the
infinitive or the plural). Hebrew is allowed in learning mode only.

## What she is never given

- An answer key's evaluator notes or grading guidance: those are the
  assessor's.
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

Open: no screen holds this meeting yet, so the home does not offer it
(`STUDENT-DASHBOARD.md`, section 3). The spec's initial pedagogical
snapshot from this meeting is not built. The intro creates no evidence for
the learning profile.

## Tests

`tests/english-unit/voice.test.ts`: the teaching material in learning, the
answer key (elements, alternatives within their caps, a fact's moment) only
where a person approved it, nothing of a clip's sets beside a clip nobody
approved, the clip's content only for an approved clip, the intro, the
rules of the mode, and the builder applying the mode rules on its own.

What this opens: Aria may say aloud anything her instructions hold (on
GPT-Live the instructions themselves stay on the server,
`PRIVACY-AND-SECURITY.md`, section 7), and a simulation may draw the same
practice-bank sets that learning taught (`content-rules.ts`). Learning already gave the elements;
the alternatives add other wordings of the same ideas. Whether a simulation
should leave out the sets a student learned with is a product decision,
still open.
