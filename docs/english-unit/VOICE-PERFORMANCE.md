# Voice performance: the target, the measures, and what is measured so far

## The target

Aria's reply starts within 1.5 seconds of the end of the student's turn, at
the 50th and the 95th percentile (the spec, sections 07 and 22).

**Nothing is measured yet.** No provider adapter and no session screen with
a live voice exist, so the target is unverified. The measures below are the
contract the client will report against.

## The measures (`student.voice_metric`)

| Metric | From | To |
| --- | --- | --- |
| `connect_ms` | The screen asks for a grant | The provider session is connected |
| `first_audio_ms` | Connected | Aria's first audio is heard |
| `response_start_ms` | The end of the student's turn, as the provider reports it | The first audio of Aria's reply. This is the 1.5 second measure. |
| `reconnects` | | The reconnections of the session so far, reported when it ends |

"Patient" turn-taking (ARIA-MASTER-PROMPT.md) waits through pauses before
it decides that a turn ended. That wait is not in `response_start_ms`,
which starts at the provider's end-of-turn event. What the student
perceives is the wait plus the response start. Both are reported when the
target is reviewed.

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
- **One call.** The grant is checked, built and minted in one request; the
  screen can ask for it while she reads the first step.
- **The exam does not wait on a model.** Its lines are read by the device.

## Open

- Measure on real devices and networks in the pilot, per engine.
- Decide the sample size behind a p95.
- Nothing reads these numbers yet: no dashboard, no alert.
