# English Unit: the neural interface (Aria's mind)

| | |
| --- | --- |
| Status | Built for the states the room really has, and unit-tested (`tests/english-unit/aria-state.test.ts`, 7 tests). Checked by hand in the browser on 2026-12-08 for idle, processing, completed and "no speaking without sound". Not done: the mind does not follow the microphone's level, and there is no live voice whose audio could drive it (section 5). |
| Verified against | The code at commit 57f71f1, by reading it and by the tests above |
| Code described | `components/podtask/neural-mind.tsx` (the existing Podtask component, reused unchanged), `components/english-unit/aria/aria-stage.tsx` (the unit's frame around it), `components/english-unit/aria/aria-state.ts` (the state, a pure function), `components/english-unit/room/room.tsx` (where it is driven), `lib/english-unit/client/speech.ts` (the reading voice), `lib/english-unit/client/recorder.ts` (the microphone) |
| Open items | Section 5 |

## 1. What it is

The unit uses Podtask's own neural mind, the brand component of the main
product (`DESIGN.md`, section 6): a slowly turning sphere of about 530
connected nodes, drawn on a canvas, with four drawings of its own (idle,
listening, thinking, speaking). The unit did not change it. It wraps it in
`AriaStage`, which adds a still ring under the canvas (so nothing moves when
the canvas arrives), a dimmer canvas when the connection is gone, and the
yellow check badge when a session is over.

It appears in two places: the centre of the conversation room (smaller, under
the clip, in Part C), and the home page's welcome card, where it is always
idle.

## 2. The six states, and what drives each

The room computes one state from what is really happening
(`ariaStateOf` in `aria-state.ts`, called by `room.tsx`). The first that
applies wins:

| State | When | Driven by | The mind draws | The room's status line says |
| --- | --- | --- | --- | --- |
| completed | The session is over | the session's step | idle, dimmed, with the yellow check | the session ended |
| reconnecting | The browser says it is offline | the browser's `online` and `offline` events | idle, dimmed | offline |
| speaking | The reading voice is speaking | the speech engine's own `start` and `end` events (`Speaker`) | speaking (the sphere breathes on its own; there is no audio level to follow) | Aria is speaking |
| listening | The microphone is recording | the answer step's recorder | listening (sparks flow inward) | listening |
| processing | An answer is being saved, or a request to the server is running | the answer step, the room's one running request | thinking (nodes fire) | saving, or working |
| idle | Nothing of the above | | idle (the slow turn, a slow pulse) | what to do next |

What the rules of the specification ask, and how they hold:

- **No "processing" when nothing is processed.** Processing comes only from
  a save in progress or a request that is running. A test walks every
  combination of the inputs (`aria-state.test.ts`, "acceptance 22").
- **No speaking animation without sound.** `speaking` turns true only when
  the device's speech engine reports that the sound started, and false when
  it ends, on a stop, on an error, or when no sound starts within three
  seconds (the browser waiting for a touch, or no voice). Between two lines
  of one reading it stays true through the engine's pause. Tests: the five
  reading-voice tests in `aria-state.test.ts`. In the test browser of
  2026-12-08, which produced no sound, Aria never showed as speaking.
- **No heavy effects or endless motion.** The mind never cycles through
  states by itself (its `ambient` mode is not used in the unit). In idle the
  sphere still turns slowly with a slow pulse.
- **Exam mode shows technical state only.** Nothing about an answer is an
  input to the state, so the mind cannot signal how an answer went. The
  reading voice in an exam reads fixed lines only.
- **Reduced motion and weak devices.** With `prefers-reduced-motion` the mind
  draws one still frame. The canvas is loaded after the page (a separate
  bundle, not rendered on the server), its pixel ratio is capped at 1.5, and
  it stops drawing when it is off screen or the tab is hidden.
- **It must not hurt the audio.** The recorder captures on the audio thread
  (an AudioWorklet), so the canvas's work on the main thread costs no
  sample. The microphone's level bar next to the mind is drawn outside
  React. No measurement on a weak device has been made.

## 3. Words, not only motion

The mind is decorative (`aria-hidden`). Everything it shows is also said in
words: the room's status line (a live region) names the state, so a screen
reader user and a user who never looks at the mind get the same
information. Colour or motion alone never carries meaning.

## 4. Where it is not used

The specification also allows a small use of the mind in the area of Aria's
personal feedback. The progress page does not use it: it shows no feedback
of Aria's yet (no feedback writer is connected, `IMPLEMENTATION-STATUS.md`).

## 5. Open items

1. **The microphone's level.** The specification asks the mind to respond
   gently to the student's voice. Today the mind only switches to its
   listening drawing; the level bar beside it follows the voice. The mind
   accepts a `level`; passing the recorder's level is the change, measured
   first on a weak device for its cost.
2. **A live voice.** When a voice provider is connected, `speaking` has to
   come from its audio output events, the way it comes from the speech
   engine's events now, and its level can drive the speaking drawing.
3. **Pointer interaction.** The mind's default `interactive` behaviour is on
   in the unit: it tilts towards the pointer and fires a node on a click.
   This motion is not a system state; consider turning it off in the room,
   at least in exam mode.
4. **"Reconnecting" means offline.** A request that is being retried while
   the browser is online shows as processing, not reconnecting.
5. No end-to-end test drives the room in a browser with a microphone
   (`ACCEPTANCE-TESTS.md`, scenario 22).
