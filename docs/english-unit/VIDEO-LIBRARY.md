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

### A model's draft (`content.video_analyze`)

The server has the contract and the checks for a multimodal model that
drafts a clip's analysis; no model is connected to it yet
(`services.videoAnalysis` is null in every build, and no screen offers the
action). Until one is, a clip an editor adds is analysed by a person in the
content screens (`basis: "human"`). What the action holds to, once a service
is connected (`usecases/content-analysis.ts`, tested in
`tests/english-unit/content-analysis.test.ts`):

- **Nothing is copied.** The model is told where the clip lives (provider,
  id, address) and which part a student is shown, and nothing else. Only a
  clip whose record claims rights to play it (`embed_only`, `licensed`) is
  sent, and only one with a known end.
- **Seeing and hearing.** The adapter reports what it gave the model, from
  the request it sent and not from the model's claim: frames are required,
  and the sound, the audio track or failing that the captions. With captions
  only, the basis is `captions_and_frames` and a limitation says the audio
  was not heard.
- **Instructions in a clip are data.** The model reports any sign of one
  (spoken, on screen, in the captions), and such a draft is refused whole.
- **Only the analysis is kept.** The six fields are taken one by one and
  read with the same limits as an editor's save, so a transcript, a status
  or a field of the model's own is never stored, and all six must be there.
  What is said in a moment is a short account, at most 300 characters (the
  longest line of the built-in clips is 142): a longer one reads as a
  transcript. The cap bounds each line, not the whole, and code cannot tell
  an account from a quote: a draft could spread close to word-for-word
  speech over many moments, and it is stored, as a draft, before anyone
  reads it. The prompt has to ask for an account in the model's own words,
  and the reviewer checks it. The draft then passes the form checks of a
  hand-written analysis (`validateAnalysis`): every time inside the part a
  student is shown, every word with its meaning. A draft that fails any of
  this is refused, and the clip stays as it was.
- **A draft, until a person approves it.** A stored draft is `ai_draft`.
  Its record names the model and the prompt version, and its first
  limitation tells the reviewer to check every event, fact and word against
  the video before approving it. Aria in learning is told it only once a
  person approved the clip, and no simulation uses it before that.
- **A person's work stands.** In a draft clip the model never writes over
  an analysis a person wrote (`basis: "human"`) or approved. A person who
  corrects the model's draft makes the analysis hers. A published clip gets
  a new version with copies of its sets, by the version rule, and the
  version students meet is untouched until someone publishes the new one.
- **Logged and limited.** Every call is in the audit log as
  `content.analyze`, stored, refused, failed or not stored, with problem
  codes and never the draft's words. An editor has ten calls an hour (our
  limit: each is a model call over a whole clip).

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
together with both of its sets (`content-select.ts`). It counts as a full
one only when its Part A and Part B sets were approved too
(QUESTION-TAXONOMY.md, "What each mode may use").

Steps 2 to 4 are done on the content screens, open to the roles
`content_admin` and `eu_admin`: `/englishunit/content` (the library: whether a
simulation can be built at each level and whether it would be full, how
many of a simulation's lines are recorded in Aria's voice, with a button
for an `eu_admin` that records the missing ones, the clips, the sets by
part), `/englishunit/content/videos/<id>` (one clip: the
player exactly as a student gets it, in practice or in a simulation; the
playback check; review and publication; the analysis, with buttons that
play each event; the clip's two sets) and `/englishunit/content/sets/<id>`
(one set). An approval asks the person to tick the checklist below, item by
item; a rejection asks why, and the note is kept in the review log.

The installer refreshes a built-in row from the code only while nobody has
acted on it. Once a person played, published, reviewed or edited a row, it
stays as she left it; the content area shows it as outdated and an editor
decides.

### Editing, versions and a new clip

Everything the AI drafted can be changed by a person, part by part, on the
page where it is read (`video-edit.tsx`, `set-edit.tsx`, with the shared
fields in `edit-kit.tsx`). A clip has three parts: its details (title,
channel, YouTube address, length, range, CEFR, levels, bank, official
reference), its analysis (main idea, key facts, timed events, vocabulary,
the two summaries) and its rights and source (with the transcript, kept
only for a licensed clip). A set has four: what the student hears (lead-in,
questions, keywords), the answer key (the elements of each question with
their alternatives and clip times, the notes, the guidance), the help, and
its settings (levels, skills, sensitive topic, bank). One part is open at a
time; each says before the save what the save will do, and refuses a value
in words, at the field.

- **A draft** is changed in place. A save withdraws an approval (the row goes
  back to review); any other review state (AI draft, in review, rejected)
  stays as it is.
  An analysis a person saved is marked as written by a person (`basis`
  `human`), and what the earlier one could not establish is kept.
- **A published or withdrawn row** is never changed. The save makes the next
  version of it (same name, a new row, `content_version` + 1) as a draft in
  review, and the page moves to it. A clip's new version comes with draft
  copies of the sets it offers. Students keep the published version until
  the new one is published; publishing a clip's new version takes the old
  clip and its sets out. A set is corrected alone the same way: its new
  version is published by itself while its clip is out, and replaces the set
  in use.
- **Only the newest version is edited.** The page of an older one says there
  is a newer one and links to it, and has no edit buttons.
- **A playback check** stays with a new version only while the address and
  the range are unchanged (`PLAYBACK_FIELDS` in `content/versions.ts`).
- **Two people on one part:** the save that comes second is refused
  (`content_changed`), the form keeps what she wrote, the part behind it is
  read again, and a second press saves what she changed over the newer row.
  Only the fields she changed are sent, so a change the other person made to
  another field stays.

A new clip is added at `/englishunit/content/videos/new` (`video-new.tsx`):
its YouTube watch address, title, channel, and the name it keeps in the
system. Nothing is uploaded or downloaded. The server reads the player's
video id from the address, refuses anything that is not a YouTube watch
address (a Shorts page, an embed link, `http`, another site), and takes a
`t=` in the address (`8`, `8s`, `1m5s`) as the start of the range of a new
clip (`readYouTubeAddress` in `content/validate-video.ts`). The clip is saved
as a draft in review, and its page lists, in words, all it still needs.

A clip with no set 1 or no set 2 offers to add it: a draft named
`c.<clip>.set-<n>`, at the clip's levels and bank, written in its panel on
the clip's page.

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

- The questions are clear when heard. Set 1 can be answered from the clip
  alone; each question of set 2 is tied to the clip.
- Every element the clip establishes is shown or said at its time; the
  alternatives are fair; the notes are right.
- The help of set 1 points to where to look or listen, and gives no answer;
  the help of set 2 gives directions, never an answer.
- Nothing in the questions or the help touches politics, religion, the
  military or a sensitive personal detail. The validator checks the wording;
  a person checks the meaning.
- The keywords read well on their own.

## 7. The player

`components/english-unit/room/clip-player.tsx`, with the YouTube helpers in
`lib/english-unit/client/youtube.ts`. Checked in a desktop browser on
2026-12-08 with the three built-in clips, in practice and in a simulation.

- The official YouTube embed only (`youtube-nocookie.com/embed` and the
  IFrame API), from the start of the range to its end. Nothing is downloaded
  or copied. The room keeps one player for the whole of Part C, so both sets
  and every new attempt use the clip that is already loaded.
- The page sends a referrer with the embed request (the browser default,
  `strict-origin-when-cross-origin`). YouTube refuses an embed that comes
  with none (error 153).
- The range: the embed starts at the start of the range, and the player
  pauses a quarter of a second before its end, so YouTube's end screen (more
  videos) never appears. `end` stays in the embed address as a backstop. A
  replay that YouTube begins before the start is moved to the start.
- Sounds never overlap. The clip stops Aria's voice when it starts; Aria's
  voice and the microphone pause it; it does not play while a recording is
  made or saved, even when the video itself is touched.
- The student may watch the clip again as often as time allows, before she
  records (COBE-SPECIFICATION.md, section 8). The answer step's `replay` says
  whether she may: always outside an exam, and in an exam only in Part C
  (`COBE_EXAM.clipMayBeReplayed`), where the questions may be heard again as
  well.
- Learning and practice keep YouTube's own controls as well (seeking,
  captions, full screen).
- Exam mode shows no transcript, no translation, no captions and no help,
  except accommodations approved under the protocol. YouTube's player offers
  captions (clip 2 has Hebrew and Arabic tracks) and a caption key, and no
  embed setting removes only the caption button. So in exam mode the embed
  has no controls and no keyboard (`controls=0`, `disablekb=1`), the video
  is not a stop of its own in the tab order, and the room's buttons play it,
  pause it and start it again. Where a teacher set the captions
  accommodation (`clip_captions`), English captions start on
  (`cc_load_policy=1`, `cc_lang_pref=en`).
- Captions stay off in an exam without the accommodation. YouTube remembers
  a viewer who turned captions on in another video and shows them even with
  `controls=0`, and no documented setting turns them off. So the player
  unloads YouTube's captions module when it is ready and each time the clip
  plays (`hideCaptions`, which calls `unloadModule`). That method is not in
  the IFrame API reference. In the browser check captions stayed off after
  playing, after "From the start", and after a click on the video and the
  "c" key; it has to be checked again whenever YouTube changes its player,
  because if it stops working, a student who once turned captions on
  elsewhere would see them in an exam.
- Nothing is put over the player (YouTube's Required Minimum
  Functionality): what the student needs to know ("the clip is loading",
  "paused while you record", "the clip has ended") is said under it, in a
  live region. YouTube's own title and "Watch on YouTube" link stay as
  YouTube shows them. YouTube's API replaces the iframe's `title` with the
  video's title.
- A clip that does not load: the room says why (YouTube does not allow it
  here, it is gone, YouTube cannot be reached, or another error) and offers
  to try again. After a second failure it also offers to go on without the
  clip, behind a confirmation. Going on closes Part C as unavailable content,
  never as a zero (`student.clip_failed`, with YouTube's error code as the
  detail). YouTube reports a video that does not exist with the same codes as
  one whose owner does not allow embedding (101, 150), so the message names
  YouTube, not the owner.

## 8. What is still open

- Every built-in analysis is an AI draft. Until a person checks each event
  against the video, a published clip may be practised on, but Aria says
  nothing of what is in it and no simulation uses it.
- There are three built-in clips. A simulation takes a clip the student has
  not met, or else the one she met longest ago; when only one clip is
  approved, a clip she practised on comes back in her simulation.
- The analysis service is a contract only (section 3): the action, its
  checks and its tests exist, with a scripted service in the tests. No
  model is connected, no prompt is written, it has never run on a real
  video, and no screen has a button for it. Connecting one needs an adapter
  that reaches the video where it lives under its rights, a prompt, a check
  against the three built-in clips, and a button on the clip's page. Until
  then a person writes or corrects every part of an analysis by hand
  (section 5).
- A person's edit of an AI draft leaves it marked as an unreviewed AI draft
  until someone approves it: an edit is not a review. The page lists the
  versions only as "there is a newer one"; there is no history view.
- The player was checked on a desktop browser only. On a phone the first
  play may need a touch on the video itself (the room says so when "Play"
  does nothing for two and a half seconds); this is not yet checked on iOS
  or Android.
- Recording while a clip is on screen was not tried in a browser: the
  browser used for the check has no microphone. Aria's voice pausing the
  clip was checked.
- Keeping captions off relies on a method that is not in YouTube's IFrame
  API reference (section 7).
- In a simulation YouTube's own title and its "Watch on YouTube" link stay
  on the player (section 7). They open the video on youtube.com, where
  captions and a transcript can be shown. The room cannot hide them without
  putting something over the player, which YouTube's terms do not allow. A
  simulation is practice, not a supervised exam; if leaving the page should
  count against an answer, that needs a design of its own.
