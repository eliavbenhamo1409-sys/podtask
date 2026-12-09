# Voice performance: the target, the measures, and what is measured so far

## The target

Aria's reply starts within 1.5 seconds of the end of the student's turn, at
the 50th and the 95th percentile (the spec, sections 07 and 22).

**Nothing is measured yet.** The live voice is built (GPT-Live,
`AUDIO-VISUAL-CONTRACTS.md`, section 6) and the room reports the measures
below. It talked with the provider for the first time on 2026-12-09, in
the development world, with recorded sentences for a microphone (the same
document, section 8, item 1); the room's measures were not read in those
runs, so the target is unverified. What their logs show, on one desktop
and one network, and not as a measure: in three sessions her first word
reached the room 2.4, 2.6 and 2.8 seconds after the press that begins the
session, and her sound about 0.4 seconds after the word; after a room note
her first word came 0.5 to 1.9 seconds later, mostly about one. How long
she takes to answer something the student said was not taken.

## The measures (`student.voice_metric`)

The room's browser takes them (`VoiceTimings` in
`lib/english-unit/client/live-voice-core.ts`). GPT-Live reports no turns,
so the browser finds speech from audio levels: Aria's from her voice as it
plays, the student's from her microphone, each with a threshold and a hold,
timed from where the level crossed rather than where the hold ran out.

| Metric | From | To |
| --- | --- | --- |
| `connect_ms` | The room starts a connection (before its WebRTC offer is made) | The data channel is open and the peer connected. It includes the offer, the server's check, the provider's session and the network. |
| `first_audio_ms` | Connected | Aria's first sound that the student can hear |
| `response_start_ms` | The end of the student's speech, where her microphone's level fell, while Aria could hear her | The first sound of Aria's reply. This is the 1.5 second measure. |
| `reconnects` | | How many times the voice was opened again after a drop (at most twice in a row), reported when it closes, only when there were any |

A reply is timed only when Aria starts within 10 seconds of the student's
silence; the student speaking again first, the screen reading aloud, a clip
or a recording cancels the wait, since nothing Aria says then answers her.
At most 60 replies are timed per connection, far under the server's 500
rows per session.

"Patient" turn-taking (`ARIA-MASTER-PROMPT.md`) waits through pauses before
it decides that a turn ended. That wait **is** in `response_start_ms`,
because the measure starts where her voice stopped, not at a provider's
end-of-turn event (Live has none). It is what the student perceives. When
she stops and Aria waits to be sure she has finished, that wait is in the
sample, so a long sample can be patience rather than slowness; the samples
are reviewed with that in mind. A pause after which she goes on is not a
sample.

The natural reading of fixed lines reports no timings: a clip that does not
arrive within 8 seconds hands the line to the device's voice
(`AUDIO-VISUAL-CONTRACTS.md`, section 3). Seen once in a log, on
2026-12-09, on one desktop and one network, and not a measure: six lines
the server had never read took 1.5 to 1.9 seconds each to arrive from the
speech service, and a line it had read before came from its memory in
under 10 milliseconds. Nor does the recorded voice of a
simulation, whose clips come from the unit's own database and are waited
for 4 seconds.

## What is stored

`eu_voice_metrics`: the session, the student, the metric, the value, the
time. Nothing else: no audio, no words.

- Values: milliseconds from 0 to 120,000; `reconnects` a whole number from
  0 to 100. The migration checks the same bounds (`VOICE_METRIC_RULES`).
- At most 500 rows per session (`too_many_metrics`).
- Only for a session that had a live voice (`no_live_voice` otherwise), and
  never in an exam.
- Deleted with her data (`student.data_delete`).

## Reading them

Percentiles over the last week, per metric and engine (run read-only):

```sql
select s.voice_engine,
       m.metric,
       count(*) as samples,
       percentile_cont(0.5) within group (order by m.value) as p50,
       percentile_cont(0.95) within group (order by m.value) as p95
from public.eu_voice_metrics m
join public.eu_sessions s on s.id = m.session_id
where m.at >= now() - interval '7 days'
  and m.metric in ('connect_ms', 'first_audio_ms', 'response_start_ms')
group by s.voice_engine, m.metric
order by s.voice_engine, m.metric;
```

The target is met when `response_start_ms` has p50 and p95 at or under
1500, over enough samples to mean something (a number to set with the
first pilot).

## What the design does for speed

- **Everything is loaded before she speaks.** The instructions are built
  once, at the grant, with all of the session's material: its sets, the
  clip's content where allowed, her project, the goal. Nothing is fetched in
  the middle of a turn.
- **A bounded text.** At most 40,000 characters, and most sessions far
  less.
- **One call.** The grant is checked, built and minted in one request, with
  the browser's offer: the server opens the provider's session and returns
  its answer, so no second round trip is needed.
- **The connection opens as the conversation begins**, before anything is
  presented, and the first step waits for her hello: up to 8 seconds for
  her to join and 4 more for her first word (`AUDIO-VISUAL-CONTRACTS.md`,
  section 6). The student meets `connect_ms` and `first_audio_ms` there,
  once per connection, as a pause before Aria presents the first set (or
  the screen reads it, when she did not come); the set is on screen from
  the first moment. A connection opened again in the
  same session is not greeted again: Aria says she is back.
- **A quick handover.** The reasoning model behind the voice runs at a low
  effort and is asked for short answers.
- **The exam does not wait on a model.** Its lines are played from
  recordings made in advance and kept by the unit, or read by the device;
  no provider is called while it runs.

## When she cannot come

How long a student waits when a voice that is wanted does not come, or
goes. Read from the logs of the walks of 2026-12-09 in which the
connection was cut or blocked from inside the page
(`AUDIO-VISUAL-CONTRACTS.md`, section 8, item 1): one desktop, each case
once or twice. These are not measures, and the page's stand-ins are not a
network.

| What happens | What the student waits |
| --- | --- |
| The voice never gets through, and each attempt runs to its 12 seconds | 8 seconds before the screen reads the first step. The voice is given up after about 42 seconds (three attempts, each a session the server opens with the provider and nobody uses); every later step is read at once |
| The voice never gets through, and each attempt fails at once | About 2.5 seconds before the screen reads the first step |
| The connection drops while Aria presents a step, and attempts run to their limit | About 28 seconds with the step in writing, then the screen reads it |
| The same, and attempts fail at once | About 2.5 seconds |
| The connection drops after she has presented the step | Nothing is read again; the next step is read by the screen at once |

The first row repeats at the start of every session on such a network,
until the student switches the conversation off (kept for the browser
tab), after which nothing waits. Which row a school's network gives was
not seen.

## Open

- What a network that blocks the voice does to these waits: whether its
  attempts fail at once or run to their limit decides between about 3
  seconds and 8 (and between 3 and 28 after a drop).
- A run with a real microphone and a person (the first conversations
  with the provider, on 2026-12-09, used recorded sentences), then
  measures on real devices and networks in the pilot, per engine.
- Decide the sample size behind a p95.
- Nothing reads these numbers yet: no dashboard, no alert.
- The speech model behind the natural reading and the recorded voice of a
  simulation is retired on 2027-01-06. The natural reading falls back to
  the device's voice; recorded lines keep playing, and new ones cannot be
  made in the same voice. What follows is the owner's choice
  (`AUDIO-VISUAL-CONTRACTS.md`, section 8, item 3).
- How long a recorded line takes to reach the room was never measured on
  a deployment. On the development server, in memory and with a stub's
  clips, the sentence of the equipment check began about 70 milliseconds
  after the press, and a step's first line about 20 milliseconds after
  the server's answer; that says nothing about a real database or network.
