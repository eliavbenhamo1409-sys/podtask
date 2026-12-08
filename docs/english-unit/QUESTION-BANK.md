# English Unit: the question bank

| | |
| --- | --- |
| Status | Built-in content only. All of it was drafted by an AI model and **no English teacher has reviewed any of it** (`ai_draft`). Parts A and B are published as practice material. Part C's three clips and six sets are unpublished drafts: no student meets them until an editor plays and publishes them. The confidential bank holds no built-in set. Nothing has been installed in a real database, because the migration is not applied (`DATABASE-CONTRACTS.md`, section 8). |
| Verified against | The code at commit 57f71f1. The content files have not changed since fa15799. Every number and table here was printed by `node tests/english-unit/bank-report.ts` on 2026-12-08. The bank's form is held by `tests/english-unit/content-bank.test.ts` (25 tests), `content-clips.test.ts` (5) and `content.test.ts` (15), all passing at 57f71f1. |
| Code described | `supabase/functions/_shared/english-unit/content/` (`part-a.ts`, `part-b.ts`, `part-c.ts`, `index.ts`, `install.ts`), `content-rules.ts`, `content-select.ts`, `sessions/form.ts`, `sessions/view.ts` |
| Exam rules | None are defined here. The structure of the exam is in `COBE-SPECIFICATION.md` and scoring is in `SCORING-RULES.md`. How a set is organised (domains, skills, levels, personal topics, review and versions) is in `QUESTION-TAXONOMY.md`. The clips are in `VIDEO-LIBRARY.md`. |
| Open items | Section 10 |

This file says what is in the bank: how many sets each part has, at which
level, about what, and which official topic each one serves. The wording of
the sets is in the content files and is not repeated here. The official
topic names are the ones in the Table of Specifications (S1 in
`OFFICIAL-SOURCES.md`).

## 1. What the bank is

The bank is the rows of `eu_question_sets`, and for Part C also the rows of
`eu_videos`. Each set has:

- a part: A (personal response), B (the project) or C (a clip);
- a bank: `practice` (learning, practice and simulations) or `confidential`
  (exam material, section 8);
- an origin: `builtin` (written in the code, section 9) or `authored`
  (written by a person on the content screens; a built-in set a person
  edits becomes `authored`). The schema also accepts `ai_generated`, but
  nothing in the code creates such a row yet;
- a review status and a publication status (`QUESTION-TAXONOMY.md`,
  section 9).

Everything below describes the built-in content as the code defines it. A
database holds what the installer put there and whatever people changed or
added since. The content library (`/englishunit/content`) shows the live
picture, including how many built-in rows are installed and how many differ
from the code.

## 2. The numbers

| | Part A | Part B | Part C |
| --- | --- | --- | --- |
| Sets | 61 | 14 | 6 (two for each of 3 clips) |
| Level 4 only | 21 | 0 | 0 |
| Level 5 only | 20 | 0 | 2 (one clip) |
| Both levels | 20 | 14 | 4 (two clips) |
| Sets a level 4 student can meet | 41 | 14 | 4 |
| Sets a level 5 student can meet | 40 | 14 | 6 |
| Personal topics (`sensitive`) | 4 | 0 | 0 |
| Bank | practice | practice | practice |
| Origin | builtin | builtin | builtin |
| Review | `ai_draft`, all 61 | `ai_draft`, all 14 | `ai_draft`, all 6 |
| Publication | `published` | `published` | `draft` |

Every set has an answer key made of open ideas, a support block for learning
and practice, and on-screen keywords (tests: "every set has an answer key
made of open ideas", "every set has a support that helps without repeating
the question or handing over an answer", "keywords are made only of each
question's own words, and every built-in set has them").

The skill tags, counted as the number of sets that carry each tag
(`QUESTION-TAXONOMY.md`, section 4):

| Part | Tags |
| --- | --- |
| A | explanation 47, examples 38, description 38, opinion 32, justification 25, comparison 14, future_planning 10, reflection 9 |
| B | description 14, examples 13, reflection 10, explanation 9, justification 3, comparison 2, future_planning 2, opinion 1 |
| C | explanation 4, comprehension 3, description 3, interpretation 3, opinion 3, justification 2, examples 2, reflection 1, future_planning 1 |

## 3. What a session may use, and how it picks

What each mode may use (`questionSetUsable` and `videoUsable` in
`content-rules.ts`):

| Content | Learning and practice | Simulation |
| --- | --- | --- |
| Part A and Part B sets of the practice bank | Published and not rejected, reviewed or not. The screens say it is practice material. | Published and not rejected. The result counts as a full simulation only when every set behind it was approved. |
| A Part C clip and its two sets | Published, not rejected, and the rights allow playback (`embed_only` or `licensed`). | The same, and approved by a person: the clip and both of its sets. |
| The confidential bank | Never. | Published and approved. |

How a session picks (`sessions/form.ts`):

- Sets the student has not met come first, then the ones she met longest
  ago, then key order (`rankSets`).
- In a simulation approved sets come before the rest, and that order holds
  inside each group (`approvedFirst`).
- Part A offers two sets on different topics and she picks one
  (`offerPartA`). In learning and practice she can ask for two other sets
  ("Show two other sets", `student.set_swap`) until she has recorded. A
  simulation's form is locked.
- Part B gives one set. Part C gives one clip with both of its sets,
  chosen when the session starts.

What the built-in content alone allows:

- Learning and practice of Parts A and B, at both levels.
- No Part C at any level: no clip is published (`no_published_clip`).
- No simulation at either level: no clip is approved (`no_approved_clip`,
  `simulationBlockers` in `content-select.ts`). Once a person approves a
  clip and both of its sets, a simulation can be built. Its total is still
  withheld (`partial_simulation`, reason `content_not_approved`, in
  `results.ts`) until people have also approved, at that level, two Part A
  sets on different topics and one Part B set (`fullSimulationBlockers`).

## 4. Part A

61 sets in 12 domains (`QUESTION-TAXONOMY.md`, section 3, has the domains,
their names in both languages and what each covers).

| Domain | Sets | At level 4 | At level 5 | Personal topics |
| --- | --- | --- | --- | --- |
| `school` | 4 | 2 | 3 | 0 |
| `friends` | 6 | 4 | 4 | 1 |
| `family` | 6 | 5 | 3 | 1 |
| `free-time` | 5 | 4 | 3 | 0 |
| `technology` | 5 | 3 | 4 | 0 |
| `community` | 4 | 3 | 3 | 0 |
| `future` | 4 | 2 | 3 | 0 |
| `health` | 4 | 3 | 2 | 1 |
| `places` | 4 | 3 | 3 | 0 |
| `culture` | 7 | 5 | 4 | 0 |
| `environment` | 5 | 3 | 4 | 0 |
| `growth` | 7 | 4 | 4 | 1 |

Every domain has at least two sets at each level that are not about a
personal topic, so a student who does not want a personal topic still has a
choice inside the domain (`BANK_COVERAGE`; test "the bank validates as a
whole: ids, keys, questions, coverage and alternatives"). The four personal
topics are marked in the list below. Their evaluator guidance says that an
answer in general terms is a full answer (`SENSITIVE_TOPIC_GUIDANCE`). The
live voice's instructions tell Aria that the student may choose another set
on the screen (`voice/instructions.ts`). The live voice runs only in
learning and practice, and only where its provider's key is set
(`AUDIO-VISUAL-CONTRACTS.md`, section 6).

The full list, in file order. The number is the set's place in
`part-a.ts` and the end of its fixed id (set 1 is
`e0a00000-0000-4000-a000-000000000001`; the numbers are hexadecimal in the
id, so set 10 ends in `00a`).

| No. | Key | Levels | Personal topic | Official topics it serves |
| --- | --- | --- | --- | --- |
| 1 | `a.school.homework-load` | 4, 5 |  | Education; School |
| 2 | `a.school.favorite-subject` | 4 |  | School |
| 3 | `a.school.learning-outside-class` | 5 |  | Education |
| 4 | `a.school.tests-and-grades` | 5 |  | Education; School |
| 5 | `a.friends.making-friends` | 4, 5 |  | Friendship |
| 6 | `a.friends.a-day-with-friends` | 4 |  | Free time activities; Friendship |
| 7 | `a.friends.what-makes-a-friend` | 5 |  | Friendship |
| 8 | `a.friends.disagreements` | 4, 5 | yes | Friendship |
| 9 | `a.friends.respect` | 5 |  | Respect |
| 10 | `a.friends.respect-at-school` | 4 |  | Respect |
| 11 | `a.family.helping-at-home` | 4, 5 |  | none listed |
| 12 | `a.family.food-and-cooking` | 4 |  | Food |
| 13 | `a.family.special-days` | 5 |  | Holidays and customs |
| 14 | `a.family.time-with-family` | 4 | yes | none listed |
| 15 | `a.family.food-choices` | 4, 5 |  | Food |
| 16 | `a.family.a-celebration` | 4 |  | Holidays and customs |
| 17 | `a.free-time.weekends` | 4, 5 |  | Free time activities; Hobbies and habits / routines |
| 18 | `a.free-time.something-for-fun` | 4 |  | Free time activities; Hobbies and habits / routines |
| 19 | `a.free-time.learning-a-new-skill` | 5 |  | Free time activities |
| 20 | `a.free-time.games` | 4 |  | Games |
| 21 | `a.free-time.games-and-learning` | 4, 5 |  | Games |
| 22 | `a.technology.your-phone` | 4, 5 |  | Technology |
| 23 | `a.technology.apps-and-websites` | 4 |  | Technology |
| 24 | `a.technology.social-media` | 5 |  | Technology |
| 25 | `a.technology.technology-and-studying` | 5 |  | Education; Technology |
| 26 | `a.technology.advertising` | 4, 5 |  | Advertising |
| 27 | `a.community.helping-others` | 4, 5 |  | Reflection on Personal Experiences; Volunteering |
| 28 | `a.community.a-meeting-place` | 4 |  | Hometown |
| 29 | `a.community.improving-your-area` | 5 |  | Hometown; Suggesting Individual/ Community Change |
| 30 | `a.community.groups-and-clubs` | 4, 5 |  | Volunteering |
| 31 | `a.future.a-future-goal` | 4, 5 |  | Future plans |
| 32 | `a.future.a-job-i-would-like` | 4 |  | Professional Ambitions |
| 33 | `a.future.choosing-a-career` | 5 |  | Professional Ambitions |
| 34 | `a.future.teenagers-and-work` | 5 |  | Professional Ambitions |
| 35 | `a.health.sport-in-your-week` | 4, 5 |  | Health; Sports |
| 36 | `a.health.playing-or-watching` | 4 |  | Sports |
| 37 | `a.health.team-or-individual` | 5 |  | Sports |
| 38 | `a.health.healthy-habits` | 4 | yes | Health; Hobbies and habits / routines |
| 39 | `a.places.a-place-to-visit` | 4, 5 |  | Hometown; Vacations |
| 40 | `a.places.a-trip-i-remember` | 4 |  | Reflection on Personal Experiences; Vacations |
| 41 | `a.places.city-or-small-town` | 5 |  | Future plans |
| 42 | `a.places.getting-around` | 4, 5 |  | Transportation |
| 43 | `a.culture.music` | 4, 5 |  | Music |
| 44 | `a.culture.something-to-watch-or-read` | 4 |  | Favorite Books and Movies |
| 45 | `a.culture.famous-people` | 5 |  | Fame and celebrities |
| 46 | `a.culture.languages` | 4 |  | Languages |
| 47 | `a.culture.books-and-movies` | 5 |  | Favorite Books and Movies |
| 48 | `a.culture.learning-languages` | 4, 5 |  | Languages |
| 49 | `a.culture.a-famous-person` | 4 |  | Fame and celebrities |
| 50 | `a.environment.time-in-nature` | 4, 5 |  | none listed |
| 51 | `a.environment.pets` | 4 |  | Animals |
| 52 | `a.environment.everyday-choices` | 5 |  | Suggesting Individual/ Community Change |
| 53 | `a.environment.less-waste` | 4, 5 |  | Suggesting Individual/ Community Change |
| 54 | `a.environment.animals-and-people` | 5 |  | Animals |
| 55 | `a.growth.your-strengths` | 4, 5 |  | Personal Strengths and Weaknesses |
| 56 | `a.growth.daily-routine` | 4 |  | Hobbies and habits / routines |
| 57 | `a.growth.role-models` | 5 |  | Role models |
| 58 | `a.growth.hard-at-first` | 5 | yes | Reflection on Personal Experiences |
| 59 | `a.growth.a-special-object` | 4 |  | Personal Belongings |
| 60 | `a.growth.things-we-own` | 5 |  | Personal Belongings |
| 61 | `a.growth.someone-i-learn-from` | 4 |  | Role models |

## 5. Part B

14 sets in 7 domains, two in each, all at both levels: the official
simulation asks the same Part B prompts at four and at five points (S4).

| Domain | Sets |
| --- | --- |
| `choice` | 2 |
| `process` | 2 |
| `findings` | 2 |
| `challenges` | 2 |
| `learning` | 2 |
| `reflection` | 2 |
| `next` | 2 |

The first prompt of every set asks for the project in brief and one more
thing, in one of three wordings: what the student wanted to find out, why
they chose the topic, or what they hoped to learn (`PART_B_OPENERS`). The
second prompt turns to the side of the work that names the domain. That is
why "Topic and reason for choice" and "What they wanted to learn" are each
served by many sets in section 6.

| No. | Key | Levels | Official topics it serves |
| --- | --- | --- | --- |
| 1 | `b.choice.personal-connection` | 4, 5 | Topic and reason for choice; What they wanted to learn |
| 2 | `b.choice.choose-again` | 4, 5 | What they wanted to learn; Redoing it if opportunity arose |
| 3 | `b.process.finding-information` | 4, 5 | Topic and reason for choice; Reflections on: Finding information on the topic |
| 4 | `b.process.writing-it-up` | 4, 5 | What they wanted to learn; Reflections on: Writing up their project |
| 5 | `b.findings.most-important` | 4, 5 | What they wanted to learn; What was learned; Interesting facts learned |
| 6 | `b.findings.surprise` | 4, 5 | Topic and reason for choice; Surprising information |
| 7 | `b.challenges.hardest-part` | 4, 5 | What they wanted to learn; Reflections on: Challenges of the work |
| 8 | `b.challenges.alone-or-together` | 4, 5 | What they wanted to learn; Reflections on: Teamwork vs. individual work |
| 9 | `b.learning.skills` | 4, 5 | Topic and reason for choice; Learning skills improved; Reflections on: Learning and language skills |
| 10 | `b.learning.before-and-after` | 4, 5 | What they wanted to learn; What was learned |
| 11 | `b.reflection.proud-of` | 4, 5 | Topic and reason for choice; Reflections on: Personal achievement and feeling |
| 12 | `b.reflection.influence` | 4, 5 | What they wanted to learn; How the project influenced them |
| 13 | `b.next.useful-later` | 4, 5 | What they wanted to learn; Future use of information |
| 14 | `b.next.one-more-month` | 4, 5 | Topic and reason for choice; Redoing it if opportunity arose |

## 6. The official topics and the sets that serve them

Which set serves which official topic is recorded next to the sets, in
`PART_A_SETS_BY_OFFICIAL_TOPIC` (`part-a.ts`) and
`PART_B_SETS_BY_OFFICIAL_TOPIC` (`part-b.ts`). It is this product's reading
of its own sets, not an official mapping. A set may serve two topics. The
tables are printed from those two maps.

### Part A: 29 possible topics (S1 p.4)

Every topic has at least one set at each level (test "every official
possible topic of Part A has a set at each level").

| Official topic (S1 p.4) | Sets | At level 4 | At level 5 |
| --- | --- | --- | --- |
| Advertising | `a.technology.advertising` | 1 | 1 |
| Animals | `a.environment.pets`, `a.environment.animals-and-people` | 1 | 1 |
| Education | `a.school.homework-load`, `a.school.learning-outside-class`, `a.school.tests-and-grades`, `a.technology.technology-and-studying` | 1 | 4 |
| Fame and celebrities | `a.culture.famous-people`, `a.culture.a-famous-person` | 1 | 1 |
| Favorite Books and Movies | `a.culture.something-to-watch-or-read`, `a.culture.books-and-movies` | 1 | 1 |
| Food | `a.family.food-and-cooking`, `a.family.food-choices` | 2 | 1 |
| Free time activities | `a.free-time.weekends`, `a.free-time.something-for-fun`, `a.free-time.learning-a-new-skill`, `a.friends.a-day-with-friends` | 3 | 2 |
| Friendship | `a.friends.making-friends`, `a.friends.a-day-with-friends`, `a.friends.what-makes-a-friend`, `a.friends.disagreements` | 3 | 3 |
| Future plans | `a.future.a-future-goal`, `a.places.city-or-small-town` | 1 | 2 |
| Games | `a.free-time.games`, `a.free-time.games-and-learning` | 2 | 1 |
| Health | `a.health.healthy-habits`, `a.health.sport-in-your-week` | 2 | 1 |
| Hobbies and habits / routines | `a.free-time.weekends`, `a.free-time.something-for-fun`, `a.growth.daily-routine`, `a.health.healthy-habits` | 4 | 1 |
| Holidays and customs | `a.family.special-days`, `a.family.a-celebration` | 1 | 1 |
| Hometown | `a.community.a-meeting-place`, `a.community.improving-your-area`, `a.places.a-place-to-visit` | 2 | 2 |
| Languages | `a.culture.languages`, `a.culture.learning-languages` | 2 | 1 |
| Music | `a.culture.music` | 1 | 1 |
| Personal Belongings | `a.growth.a-special-object`, `a.growth.things-we-own` | 1 | 1 |
| Personal Strengths and Weaknesses | `a.growth.your-strengths` | 1 | 1 |
| Professional Ambitions | `a.future.a-job-i-would-like`, `a.future.choosing-a-career`, `a.future.teenagers-and-work` | 1 | 2 |
| Reflection on Personal Experiences | `a.growth.hard-at-first`, `a.community.helping-others`, `a.places.a-trip-i-remember` | 2 | 2 |
| Respect | `a.friends.respect`, `a.friends.respect-at-school` | 1 | 1 |
| Role models | `a.growth.role-models`, `a.growth.someone-i-learn-from` | 1 | 1 |
| School | `a.school.homework-load`, `a.school.favorite-subject`, `a.school.tests-and-grades` | 2 | 2 |
| Sports | `a.health.sport-in-your-week`, `a.health.playing-or-watching`, `a.health.team-or-individual` | 2 | 2 |
| Suggesting Individual/ Community Change | `a.community.improving-your-area`, `a.environment.everyday-choices`, `a.environment.less-waste` | 1 | 3 |
| Technology | `a.technology.your-phone`, `a.technology.apps-and-websites`, `a.technology.social-media`, `a.technology.technology-and-studying` | 2 | 3 |
| Transportation | `a.places.getting-around` | 1 | 1 |
| Vacations | `a.places.a-trip-i-remember`, `a.places.a-place-to-visit` | 2 | 1 |
| Volunteering | `a.community.helping-others`, `a.community.groups-and-clubs` | 2 | 2 |

Three Part A sets are about subjects the list does not name. The list is of
possible topics, and the official simulation itself asks about subjects
outside it (S4: fashion, humor, colors):

- `a.family.helping-at-home` (levels 4, 5)
- `a.family.time-with-family` (levels 4)
- `a.environment.time-in-nature` (levels 4, 5)

### Part B: 17 possible topics (S1 p.5)

The first two rows are asked by the first prompt of a set, the others by the
second. The two topics about a literary text have no set on purpose: they
fit only a bridging project built on a literary text, and a built-in set has
to work for any project (`PART_B_TOPICS_NOT_IN_GENERIC_BANK`; test "every
official possible topic of Part B is asked, except the two about a literary
text").

| Official topic (S1 p.5) | Sets |
| --- | --- |
| Topic and reason for choice | `b.choice.personal-connection`, `b.process.finding-information`, `b.findings.surprise`, `b.learning.skills`, `b.reflection.proud-of`, `b.next.one-more-month` |
| What was learned | `b.findings.most-important`, `b.learning.before-and-after` |
| What they wanted to learn | `b.choice.personal-connection`, `b.choice.choose-again`, `b.process.writing-it-up`, `b.findings.most-important`, `b.challenges.hardest-part`, `b.challenges.alone-or-together`, `b.learning.before-and-after`, `b.reflection.influence`, `b.next.useful-later` |
| Learning skills improved | `b.learning.skills` |
| Interesting facts learned | `b.findings.most-important` |
| Surprising information | `b.findings.surprise` |
| Future use of information | `b.next.useful-later` |
| Redoing it if opportunity arose | `b.choice.choose-again`, `b.next.one-more-month` |
| Topic related to literary piece | none |
| How the project influenced them | `b.reflection.influence` |
| How the project helped them understand the literary text better | none |
| Reflections on: Challenges of the work | `b.challenges.hardest-part` |
| Reflections on: Teamwork vs. individual work | `b.challenges.alone-or-together` |
| Reflections on: Finding information on the topic | `b.process.finding-information` |
| Reflections on: Writing up their project | `b.process.writing-it-up` |
| Reflections on: Learning and language skills | `b.learning.skills` |
| Reflections on: Personal achievement and feeling | `b.reflection.proud-of` |

## 7. Part C

Three clips, each with two sets: set 1 asks about what the clip shows and
says, set 2 asks what the student thinks. Everything about the clips (the
videos, who chose them, the part that is played, how the analyses and the
questions were made, the player, and the steps from the code to a student)
is in `VIDEO-LIBRARY.md`, sections 2 to 7.

| No. | Clip key | Levels | Rights | Publication | Review | Its sets |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `water-changes-everything` | 4, 5 | embed_only | draft | ai_draft | `c.water-changes-everything.set-1` (draft, ai_draft); `c.water-changes-everything.set-2` (draft, ai_draft) |
| 2 | `zebra-stripes` | 5 | embed_only | draft | ai_draft | `c.zebra-stripes.set-1` (draft, ai_draft); `c.zebra-stripes.set-2` (draft, ai_draft) |
| 3 | `hearing-for-the-first-time` | 4, 5 | embed_only | draft | ai_draft | `c.hearing-for-the-first-time.set-1` (draft, ai_draft); `c.hearing-for-the-first-time.set-2` (draft, ai_draft) |

All three are drafts. A clip reaches practice only after an editor has
played it in the content screen's player and published it, and a
simulation only after a person has also approved it with both of its sets
(`VIDEO-LIBRARY.md`, section 5; test "nothing of a built-in clip ships
checked or published: a person plays it first, and approves it before a
simulation").

## 8. The confidential bank

The bank for exam material that students must not see beforehand. It holds
no built-in set. Rows enter it only through the content screens, and the
code keeps it apart:

- Learning and practice never use it (`questionSetUsable`; test "the
  confidential bank never reaches practice").
- A row in it cannot be published before a person approves it (test "a
  confidential set goes out only once a person approved it, and never
  reaches practice").
- Outside a simulation its questions never leave the server
  (`mayShowPrompt` in `sessions/view.ts`). A set moved into it after a
  practice session was built shows no text in that session's results. The
  teacher still sees the set her student answered (test "a teacher sees the
  set her student answered even after it moved to the confidential bank").
- The live voice, which runs only in learning and practice, is refused for
  a session that has one of its sets behind it, and the provider is not
  called (test "exam material never reaches Aria").
- A practice set for a confidential clip is refused, because it would show
  which clip the bank holds (`practice_set_for_confidential_clip` in
  `validate-video.ts`).
- One path takes its wording out of the unit. When an administrator
  records a simulation's lines, the lead-in and questions of every
  approved set a simulation may use, this bank's included, are sent to
  the reading provider once, as text to be spoken (`voice/recorded.ts`;
  `PRIVACY-AND-SECURITY.md`, section 6). No student sees or hears
  anything through it before her simulation. Whether a bank that is meant
  to stay unseen may be sent to a provider is the owner's decision before
  anything is recorded.

These paths are tested with test rows only. No real exam material has been
entered, and who would write it and under what agreement is an open
question (section 10).

## 9. Installing the bank

`content.install_builtin` (role `eu_admin` only) writes the built-in clips
and sets into the database (`content/install.ts`):

- Each built-in row has a fixed id, so the same content is never installed
  twice. Running it again changes nothing (test in `content.test.ts`).
- A row that exists is refreshed from the code only while nobody has acted
  on it: still an unreviewed draft, with no reviewer, and not changed since
  it was installed. A row a person played, published, reviewed or edited
  stays as she left it, and the content library counts it as outdated.
- A set the code retires is taken out of use (`disabled`). The installer
  changes nothing else about publication.

The local development world installs the bank when it starts
(`lib/english-unit/server/dev-world.ts`). The installer has never run
against a real database, and it must not run against the production one
before the migration is approved and applied.

## 10. Open items

1. No English teacher has reviewed any built-in set or clip. Until people
   approve content, Part C stays closed, and no simulation can be built or
   given a total (section 3). The review checklist is in
   `VIDEO-LIBRARY.md`, section 6. How a set is reviewed is in
   `QUESTION-TAXONOMY.md`, section 9.
2. The level of each set (four points, five points or both) is this
   product's judgement, following `LEVEL_PROFILE` in `taxonomy.ts`. No
   teacher has checked it.
3. The topic maps in section 6 are this product's reading of its own sets.
4. The two Part B topics about a literary text have no set.
5. The confidential bank is empty. Whether the unit should hold exam
   material at all, who would write it, and on what terms is for the
   Ministry and the schools to decide.
6. The server can give another Part B set in learning and practice
   (`swapSlot`), but no screen offers it. Only Part A has the "Show two
   other sets" button.
7. The numbers here are the code's. Once people edit content in a
   database, the content library is the source for that database, and this
   file describes only what is installed.
