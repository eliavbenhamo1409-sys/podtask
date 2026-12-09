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
| Question wording | On screen; said by Aria in conversation, or read aloud by the screen |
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
  so that it is recorded; she may also help without being asked. Easing a
  question in conversation is her teaching, and it is not recorded as
  help: nothing in learning is scored.
- **Pronunciation.** Only when a word could not be understood. An accent is
  not a mistake.

## In the room, with her live voice

- **Aria opens the conversation.** Her voice connects as the conversation
  begins, her opening message asks for a hello in one short sentence, and
  the step waits for it (`AUDIO-VISUAL-CONTRACTS.md`, section 6).
- **Aria leads it** (the owner's decision of 2026-12-09;
  `ARIA-MASTER-PROMPT.md`, "Aria leads"). She offers the two sets in her
  own words and asks which the student would like; the student may say it
  or press a set. She then says the lead-in in her own words and asks the
  first question only, talks about it with the student, and brings in the
  second the same way.
- **When the student is stuck** (a long silence, "I don't know", one-word
  answers) she makes the question easier, one small step at a time: the
  same question in simpler words; then from another direction (something
  concrete from the student's own life, a choice between two things, a
  yes-or-no question followed by "why?"); then a word the student is
  looking for, or a way to begin. A few words of Hebrew are allowed. She
  leads the student to their own answer: she never answers for them,
  never hands them a ready reason, and never hurries. (Against the
  provider on 2026-12-09 she first answered "I don't know" with a reason
  of her own; with this rule she asked about the student's own day
  instead.)
- **Then one recorded answer.** When both questions were talked about she
  invites the student to press the microphone and answer both in one
  recording, as in the exam. A student who would rather record straight
  away may. The recording is the answer; the conversation before it is
  not stored.
- **Part C.** She says the lead-in and what the two questions will ask
  before the clip, so the student knows what to look for, with nothing of
  what the video shows. She is silent while it plays, and talks about it
  only once it was watched.
- **After an answer** she says what worked, one thing to improve and a
  better way to say something, in two or three sentences; after the last
  answer of the session that comes before her goodbye.
- The screen shows the same sets in writing. It reads them aloud, word for
  word, in a natural voice (the device's voice when that fails) when the
  student asks to hear them again, and whenever no live voice is in the
  room, also when her voice goes for good before she has presented a
  step (after a clip that means its questions, which she asks only then)
  (`AUDIO-VISUAL-CONTRACTS.md`, sections 3 and 6).
- **Aria hears the answer the student records**, so that she can talk about
  it afterwards. She stays silent while it is recorded.
- After an answer is submitted the next step waits for her reply.
- Help the student asks for by voice, and a set the student chooses by
  voice, go through the step on screen, with the same record and the same
  guards as its buttons.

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
`tests/english-unit/voice-live.test.ts`: on GPT-Live, the rules of leading
a learning conversation, and that none of them is in practice's text.

Walked against the provider on 2026-12-09, in Parts A and C, with recorded
sentences for a microphone and nobody listening
(`AUDIO-VISUAL-CONTRACTS.md`, section 8, item 1).

What this opens: Aria may say aloud anything her instructions hold (on
GPT-Live the instructions themselves stay on the server,
`PRIVACY-AND-SECURITY.md`, section 7), and a simulation may draw the same
practice-bank sets that learning taught (`content-rules.ts`). Learning already gave the elements;
the alternatives add other wordings of the same ideas. Whether a simulation
should leave out the sets a student learned with is a product decision,
still open.
