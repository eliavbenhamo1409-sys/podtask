# The video library (Part C)

Part C of the exam is one clip and two sets of questions about it
(COBE-SPECIFICATION.md, section 5). This page describes how the unit keeps
its clips, how the three built-in clips were analysed, and the steps a clip
goes through, and who does each, before a student meets it in practice or in
a simulation.

Code: `supabase/functions/_shared/english-unit/content/part-c.ts` (the
built-in clips), `content/validate-video.ts` (the form checks),
`content/publish.ts`, `content-rules.ts` and `content-select.ts` (what may go
out, and where), `usecases/content.ts` (the content actions).
Tests: `tests/english-unit/content-clips.test.ts` (the built-in clips) and
`tests/english-unit/content.test.ts` (the content actions, including the way
from installation to a simulation), run in memory and on Postgres.

## 1. What a clip is

A clip is a row of `eu_videos` and two rows of `eu_question_sets` (set 1 and
set 2).

| Part of the row | What it holds |
| --- | --- |
| The video, by reference | The provider (`youtube`), the video id, the link, the channel, the playback range (`playback_start`, `playback_end`; no end means to the end of the video) |
| Rights | `embed_only`: a public video with embedding enabled, played only through the provider's own player. Embeddable is not licensed. |
| The analysis | A timeline of events (what is seen, and what is said as a short gist), a summary of what is seen and of what is said, the main idea, key facts, and words worth knowing with the moment each is heard |
| How the analysis was made | `analysis_meta`: the basis (`human`, `captions_and_frames` or `multimodal_model`), the model if any, when, and its limitations |
| The player check | `availability`: when a person last played it in the product's player, and whether it played |
| Review and publication | `review_status` (`ai_draft`, `in_review`, `approved`, `rejected`) and `publication_status` (`draft`, `published`, `disabled`) |

Never stored: the video, its audio, or a transcript. A transcript may be
stored only when the rights are `licensed` (`validate-video.ts`). The
analysis is in our own words; an event gives the gist of what is said at
that moment, never the narration itself.

All times (events, words, answer-key elements) are in seconds of the
provider's video, as its player shows them, and always inside the playback
range. The evaluator and Aria are given a clip's events, so an event the
student was never shown would let an answer be judged against it.

## 2. The built-in clips

| # | Key | Video | Played | Levels | CEFR |
| --- | --- | --- | --- | --- | --- |
| 1 | `water-changes-everything` | "Water Changes Everything", charity: water (2011), https://youtu.be/BCHhwxvQqxg | the whole video, 0:00-3:23 | 4 and 5 | B1 |
| 2 | `zebra-stripes` | "The surprising reason zebras have stripes", TED-Ed, lesson by Cella Wright (2024), https://youtu.be/QJB0nmEjbDY | 1:35-4:33 of 5:54 | 5 | B2 |
| 3 | `hearing-for-the-first-time` | "Hearing for the First Time", ABC News (2013), https://www.youtube.com/watch?v=YcvzsSyuMRk&t=8s | 0:08 to the end, 2:01 | 4 and 5 | B1 |

The product owner chose the three videos. Clip 3 is named as an example
audio-visual clip, with this link starting at 0:08, in the Ministry's 2021
guidelines (OFFICIAL-SOURCES.md, S6 p.7, superseded). None of the three is
official exam material, and the product does not present them as such.

Each clip has a fixed id that is its place in `part-c.ts` (clip n's sets are
2n-1 and 2n). A new clip is added at the end; a released clip is never
reordered or removed.

## 3. How the three analyses were made

- During development, with AI assistance (`analysis_meta.model`), from
  YouTube's own watch page: the English captions and frames sampled every
  five to seven seconds (`analysis_meta.basis: "captions_and_frames"`). The
  audio was not heard directly. Clip 2 has the publisher's own captions;
  clips 1 and 3 have YouTube's automatic captions.
- Nothing was downloaded, re-uploaded or kept: the captions were read in the
  page for the analysis, and no transcript is in the product or in this
  repository.
- A number heard only in automatic captions, neither shown on screen nor
  stated in the publisher's own description of the video, is left out of
  the facts and the answer key (in clip 3, for example, the boy's age at
  his first implant and how long the operation and the hospital stay took;
  his age today is in the description, so it is kept). A name heard only in
  automatic captions is not used.
- Each analysis lists its own limitations in `analysis_meta.limitations`:
  the first says that it was drafted with AI assistance and is checked by a
  person before approval.

The product's own analysis service is not built yet: a clip an editor adds
is analysed by a person in the content screens (`basis: "human"`).

## 4. How the questions were written

The form follows the exam (COBE-SPECIFICATION.md, section 5): set 1 asks for
basic understanding (describe or explain what happens, with examples); set 2
asks for understanding and interpretation (an inference, an opinion, a
prediction or a reaction), tied to the clip.

Every question is original. Before writing, the questions that others
published for these clips were read for their form only, and nothing was
copied:

- S6 p.7 has example questions for clip 3. None is used, and none is
  reworded.
- purenglish.org.il, a practice site of the Ministry's English counsellors
  for the Haredi district, uses clips 1 and 2 with questions of its own.
- REED, a teachers' site, has questions on clips of this kind: a retelling
  question first, then a higher-order one.

The answer key of each question lists elements. An element is either open
(personal: any reasoned position meets it) or something the clip
establishes, with the time range where it does. Each question of a set 1 has
at least one element from the clip; a set 2 has at least one. The
alternatives name only some of the valid ways to meet an element, and the
notes say what makes a full answer. The guidance every Part C set shares:
the clip is the reference, never outside knowledge; any accurate wording
counts; a detail that contradicts the clip may lower Topic Development, and
the official documents give no amount; both questions are answered in one
recording, in any order.

Help for practice and learning: simpler wording, ideas and useful language.
The ideas of a set 1 point to where to look or listen ("Watch the part
where...") and never state what the answer needs, because in practice the
help is shown on an answer that is scored.

Keywords (shown in a simulation, where the question is spoken) are made only
of the question's own words, in its order (`content/keywords.ts`).

## 5. From the code to a student

| Step | Who | Action | What it opens |
| --- | --- | --- | --- |
| 1. Install | An administrator | `content.install_builtin` | Nothing yet. The clips and their sets arrive as unreviewed drafts (`ai_draft`, `draft`), with no player check. |
| 2. Play | An editor | `content.video_playback`, after playing the clip in the content screen's player | Nothing yet; it records that the clip plays (`availability`). |
| 3. Publish | An editor | `content.publish` on the clip | The clip and its two sets go out together. Practice and learning open at once for the clip's levels. |
| 4. Review | A person | `content.review`, approving the clip and both sets, after the checklist below | Aria in learning is told what happens in the clip; in learning she may say what a good answer includes; the practice list marks the clip reviewed; a simulation may use it. |

Until step 4, Aria is told only the clip's title and is instructed never to
say or guess what is in it (`voice/instructions.ts`). A simulation needs two
Part A sets on different topics, one Part B set, and one clip approved
together with both of its sets (`content-select.ts`).

The installer refreshes a built-in row from the code only while nobody has
acted on it. Once a person played, published, reviewed or edited a row, it
stays as she left it; the content area shows it as outdated and an editor
decides.

What a student's screen never gets: the analysis, the answer key, the notes,
and the questions of a set she has not reached. The player gets the video id,
the link, the title, the channel and the range, nothing more.

## 6. The review checklist

`validate-video.ts` checks form. Whether the analysis is true, whether a
question is good, and whether the use is allowed are a person's to decide,
with the video playing in the product's player.

The clip:

- It is the video named (title, channel), public, embeddable, and it plays
  in the product's player through the whole range.
- The playback range is right for the exam (about three minutes, like the
  official segments). To confirm: clip 2's range, 1:35-4:33, is a proposal;
  clip 3 starts at 0:08 like the link in S6; clip 1 plays whole.
- Every event says what is seen at that time and what is said there, as a
  gist; the times are right within a few seconds; nothing a question relies
  on is missing.
- Every key fact is in the clip, shown or said clearly. Numbers are checked
  against the audio, not the captions.
- Every word is heard at the time given, and its meaning is right and simple.
- Nothing in the analysis comes from outside the clip.
- The level (CEFR, and 4 or 5 points) fits.

Each set:

- The questions are clear when heard, and set 1 can be answered from the
  clip alone.
- Every element the clip establishes is shown or said at its time; the
  alternatives are fair; the notes are right.
- The help of set 1 points to where to look or listen, and gives no answer.
- Nothing in the questions or the help touches politics, religion, the
  military or a sensitive personal detail. The validator checks the wording;
  a person checks the meaning.
- The keywords read well on their own.

## 7. The player

What the student's player has to do. The room does not show Part C clips
yet; this is the specification it is built to.

- The official YouTube embed only, from the start of the range to its end.
- The page sends a referrer with the embed request (the browser default,
  `strict-origin-when-cross-origin`). YouTube refuses an embed that comes
  with none (error 153); errors 101 and 150 mean the owner does not allow
  embedding.
- The student may watch the clip again as often as time allows, before she
  records (COBE-SPECIFICATION.md, section 8).
- Exam mode shows no transcript, no translation, no captions and no help,
  except accommodations approved under the protocol. YouTube's own player
  offers captions (clip 2 has Hebrew and Arabic tracks) and a caption key,
  and no embed setting removes only the caption button. So in exam mode the
  player hides YouTube's controls and keyboard (`controls=0`,
  `disablekb=1`), gives its own play and replay buttons through the IFrame
  API, and keeps captions off. This has to be checked in a browser when the
  player is built.
- A clip that does not play closes Part C as unavailable content, never as a
  zero (`student.clip_failed`).

## 8. What is still open

- Every built-in analysis is an AI draft. Until a person checks each event
  against the video, a published clip may be practised on, but Aria says
  nothing of what is in it and no simulation uses it.
- There are three built-in clips. A simulation takes a clip the student has
  not met, or else the one she met longest ago; when only one clip is
  approved, a clip she practised on comes back in her simulation.
- The analysis service (an action that drafts a clip's analysis with a
  multimodal model, for a person to review) is not built.
