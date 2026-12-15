# English Unit: question taxonomy for Parts A and B

| | |
| --- | --- |
| Status | A product design, implemented and tested on 2026-12-07. No English teacher and no inspector has reviewed it yet. The official facts it rests on (section 1) were checked against the page each one cites on the same day. |
| Verified against | S1 p.3-5 and p.7-9 (Table of Specifications, Winter - Summer 2027), S4 p.2 and p.4-9 (Simulation, Winter 2026), S7 p.1-2 (Extended Guidelines) |
| Code described | `supabase/functions/_shared/english-unit/content/taxonomy.ts` and `content/validate-sets.ts` as they stood on 2026-12-07 |
| Test | `tests/english-unit/content-bank.test.ts` |
| Open items | Section 10 |

This file explains how practice questions for Part A (personal response) and
Part B (the project) are organised: what a set is, the topic domains, the
skill tags, what the two levels look like, how sensitive topics are handled,
and how a set is written, reviewed and versioned. The sets themselves are
listed in `QUESTION-BANK.md`. Part C questions belong to a video and are
described with the videos (`VIDEO-LIBRARY.md`).

Source ids are explained in `OFFICIAL-SOURCES.md`. Page numbers are PDF
pages. The official text is paraphrased, and no official question is
reproduced here.

## 1. What is official and what is ours

Official facts the taxonomy rests on:

| Fact | Source | In code |
| --- | --- | --- |
| In each part the student is asked a set of two questions (prompts). | S1 p.3 | `EuQuestionSetRow.questions` is a pair; `a_set_has_exactly_two_questions` |
| Part A: the student hears two sets on two different topics, chooses one, and answers all of its questions in one recording. | S1 p.4; S4 p.2 | A set has one `topic`; `simulationBlockers` in `content-select.ts` requires two usable sets with different topics |
| Part A lists 29 possible topics. | S1 p.4 | `OFFICIAL_PART_A_TOPICS` |
| Part B: one set of questions about the student's own project, answered in depth in one recording, with at least one minute of speaking. | S1 p.5 | Part B sets. The length rule (S1 p.9) is applied by the scoring code, not by anything in the bank. |
| Part B lists 17 possible topics, two of them about a literary text. | S1 p.5 | `OFFICIAL_PART_B_TOPICS`, `PART_B_TOPICS_NOT_IN_GENERIC_BANK` |
| The examiner names the topic in a lead-in line and then asks the two questions. | S4 p.4-9 | `intro`, then `questions` |
| In Part B the first prompt asks for the project in brief and for what the student hoped to learn. The second turns to one side of the work and asks for examples from the project. | S4 p.4-9; S7 p.2 | `PART_B_OPENERS` and the second prompt of each Part B set |
| The official simulation uses the same Part B prompt at four and at five points. | S4 p.4 and p.7, p.5 and p.8, p.6 and p.9 | Every Part B set has `levels: [4, 5]` |
| The answer is one continuous response to all the questions of the set, never a bare yes or no. A positive and a negative answer are equally acceptable when they are supported. | S7 p.1 | The evaluator guidance of every set (`PART_A_GUIDANCE`, `PART_B_GUIDANCE`) |
| A set of which only one question was answered loses half of Topic Development. | S1 p.9 | Applied by the scoring code. The answer key only says what each question asks for. |

Everything else in this file is a product decision: the domains, the skill
tags, the level emphasis, the coverage numbers, the `sensitive` flag and its
rules, the excluded topics, and the form of the answer key and of the
support. None of them is an exam rule and none of them changes a score.

The list of possible topics is not a closed list. The official simulation
asks about subjects that are not on it (S4 p.4, p.6 and p.8: fashion, humor,
colors). The bank covers every listed topic and also has a few sets about
subjects the list does not name (`QUESTION-BANK.md` section 6).

## 2. What a set is

A set is one row of `eu_question_sets` (`EuQuestionSetRow` in `tables.ts`).
For Parts A and B:

| Field | Content | Rule |
| --- | --- | --- |
| `key` | `a.school.homework-load`: part, domain id, a short name | Lower case. The middle segment equals `topic`. |
| `part` | A or B | |
| `levels` | `[4]`, `[5]` or `[4, 5]` | Section 5 |
| `topic` | A domain id | Section 3 |
| `skills` | Some of the eight tags | Section 4 |
| `intro` | The examiner's lead-in line | Part A: it names the topic. Part B: the same line in every set (`PART_B_INTRO`). |
| `questions` | Exactly two prompts | Each is a question or an instruction ("Describe ..."). In Part A no question appears in two sets. |
| `answer_key` | What a full answer includes, for the evaluator | Section 7 |
| `support` | Help for learning and practice | Section 8 |
| `sensitive` | The topic can be personal | Section 6 |
| `bank`, `origin`, `review_status`, `publication_status`, `content_version` | Where the set stands | Section 9 |
| `set_no`, `video_id` | Always null | They belong to Part C. |

One question slot may hold two short questions that belong together ("How
did you get it, and why do you keep it?"). The official items do the same.
It still counts as one question of the set, and the evaluator's note for
that question says so.

## 3. Domains

A domain is an area of a teenager's life (Part A) or one side of a project
(Part B). A set belongs to exactly one domain: the domain id is the set's
`topic`. Domains are how a student chooses what to practise, how the bank is
kept balanced, and how two Part A sets are kept on different topics. The
names shown to students come from `TOPIC_DOMAINS` (`getDomain(part, id).name`,
English and Hebrew).

### Part A: 12 domains

| Id | English name | Hebrew name | What it covers | Official topics whose home is here (S1 p.4) |
| --- | --- | --- | --- | --- |
| `school` | School and learning | בית הספר ולמידה | Lessons, homework, tests, and learning that happens outside the classroom. | Education; School |
| `friends` | Friends and social life | חברים וחיי חברה | Making friends, time together, what a good friend is, getting along, respect. | Friendship; Respect |
| `family` | Family and home | משפחה ובית | Life at home: helping out, food, celebrations and special days, time together. | Food; Holidays and customs |
| `free-time` | Free time and hobbies | פנאי ותחביבים | Weekends, things done for fun, games, learning a new skill. | Free time activities; Games; Hobbies and habits / routines |
| `technology` | Technology and media | טכנולוגיה ומדיה | Phones, apps, social media, advertising, and technology as a tool for studying. | Technology; Advertising |
| `community` | Community and volunteering | קהילה והתנדבות | Helping others, the place where one lives, groups for young people, changing something for the better. | Volunteering; Suggesting Individual/ Community Change; Hometown |
| `future` | Future plans and work | תוכניות לעתיד ועבודה | Goals for the future, jobs, choosing a career, teenagers who work. | Future plans; Professional Ambitions |
| `health` | Health and sport | בריאות וספורט | Sport and exercise, playing and watching, healthy habits. | Health; Sports |
| `places` | Places and travel | מקומות וטיולים | Places worth visiting, trips, where people live, getting around. | Vacations; Transportation |
| `culture` | Culture: music, films, books and languages | תרבות: מוזיקה, סרטים, ספרים ושפות | Music, things to watch and read, famous people, languages. | Music; Favorite Books and Movies; Fame and celebrities; Languages |
| `environment` | The environment and animals | סביבה ובעלי חיים | Nature, pets and other animals, everyday choices that affect the environment, waste. | Animals |
| `growth` | Personal growth and habits | התפתחות אישית והרגלים | Strengths, routines, role models, getting through something hard, the things people own. | Personal Strengths and Weaknesses; Reflection on Personal Experiences; Role models; Personal Belongings |

Each of the 29 official topics has one home domain. A test checks that the
list is complete and that no topic is claimed twice. The home is only for
organising: a set in one domain can serve an official topic whose home is
another (`a.environment.less-waste` serves "Suggesting Individual/ Community
Change", whose home is `community`). Which sets serve which official topic
is recorded set by set in `PART_A_SETS_BY_OFFICIAL_TOPIC` and listed in
`QUESTION-BANK.md` section 6.

### Part B: 7 domains

The domain of a Part B set is the side of the project its second prompt
turns to.

| Id | English name | Hebrew name | What it covers | Official topics whose home is here (S1 p.5) |
| --- | --- | --- | --- | --- |
| `choice` | The topic and why it was chosen | הנושא והבחירה בו | What drew the student to the topic, and whether they would choose it again. | Topic and reason for choice; What they wanted to learn; Redoing it if opportunity arose |
| `process` | The process and the sources | תהליך העבודה והמקורות | How information was found and how the project was planned and written. | Reflections on: Finding information on the topic; Reflections on: Writing up their project |
| `findings` | Findings and conclusions | הממצאים והמסקנות | The most important thing found out, and what was surprising. | Interesting facts learned; Surprising information |
| `challenges` | Difficulties and how they were handled | קשיים והתמודדות | The hardest part of the work, and working alone or with others. | Reflections on: Challenges of the work; Reflections on: Teamwork vs. individual work |
| `learning` | What was learned | מה נלמד בעבודה | Skills that improved, and how the understanding of the topic changed. | What was learned; Learning skills improved; Reflections on: Learning and language skills |
| `reflection` | Opinion and reflection | מבט אישי על העבודה | What the student is proud of, and how the project influenced them. | How the project influenced them; Reflections on: Personal achievement and feeling |
| `next` | Recommendations and what comes next | המלצות והמשך | Where the learning could be useful later, and what the student would add with more time. | Future use of information |

Two official Part B topics have no domain: "Topic related to literary piece"
and "How the project helped them understand the literary text better". They
fit only a bridging project built on a literary text, and a built-in set has
to work for any project (`PART_B_TOPICS_NOT_IN_GENERIC_BANK`).

### The coverage rule

`BANK_COVERAGE`: every Part A domain needs at least two non-sensitive sets at
each level, because the exam offers a choice of two sets and practice inside
one domain should be able to do the same. Every Part B domain needs at least
one. `validateBank` reports `thin_coverage:<part>:<domain>:<level>:<have>/<need>`
when a bank falls short. Only sets that practice may actually use are
counted (`questionSetUsable(set, "practice")`): a draft, a disabled set and a
rejected set do not fill a domain.

## 4. Skills

A skill tag says what a question asks the student to do. Tags describe the
questions. They are not scores and they are not the criteria of the rubric.
They let practice be chosen by need ("questions that ask me to justify") and
let the bank be checked for balance.

| Tag | English | Hebrew | The question asks the student to |
| --- | --- | --- | --- |
| `description` | Description | תיאור | Say what something is like, what happened, or what someone does. |
| `explanation` | Explanation | הסבר | Say why or how. |
| `opinion` | Opinion | הבעת דעה | Take a position. |
| `justification` | Justification | נימוק | Support a position with reasons that weigh the question. |
| `comparison` | Comparison | השוואה | Set two things side by side and say how they differ. |
| `reflection` | Reflection | רפלקציה | Look back at an experience and say what it meant or taught. |
| `examples` | Examples | דוגמאות | Give one or more specific instances. |
| `future_planning` | Future planning | תכנון לעתיד | Talk about plans, intentions and what could be. |

The names and the one-line meanings are `SKILL_GUIDE`.

Rules:

- A set carries the tags of both of its questions, between two and five tags.
- `examples` is given exactly when the wording of a question asks for an
  example ("Give an example", "Give two examples"). A hint inside a question
  ("..., for example a school trip") is not a request. A test holds this in
  both directions.
- `opinion` and `justification` are different. A question that asks what the
  student thinks carries `opinion`. One that asks the student to weigh, to
  choose between alternatives or to defend a choice also carries
  `justification`.
- `comprehension` and `interpretation` are Part C tags. `validateQuestionSet`
  refuses them on a Part A or Part B set (`skill_not_for_part`).

## 5. Levels

Four points is level B1 and five points is level B2 (S1 p.3, p.4).
`LEVEL_PROFILE[level].cefr` is checked against the rubric registry.

The official documents say little about how the questions themselves differ
between the levels. The objectives of Part A are printed for B1 and B2
together (S1 p.4); the B2 lines add range, detail and the support of ideas.
In the official simulation the Part A sets differ between the levels but are
of similar kinds, and the Part B prompts are identical (S4 p.4-9). The
difference between the levels is carried mainly by the rubric (S1 p.7 for
four points, p.8 for five), which is applied to the answer.

The level emphasis of the bank is therefore our choice, made so that
practice at each level exercises what its rubric rewards:

| Level | CEFR | Sets lean on | What the items look like | An example from the bank |
| --- | --- | --- | --- | --- |
| 4 points | B1 | description, explanation, examples, a simple opinion | Concrete and familiar: the student's own day, places, people and likes. | `a.school.favorite-subject`: which subject the student enjoys and why, then one lesson they remember |
| 5 points | B2 | justification, comparison, reflection, future planning | Still about familiar life, with more to weigh: two sides of an issue, a comparison, a reason for a choice, a look back at an experience, a hypothetical. | `a.school.tests-and-grades`: whether grades show what a student knows, then one change to the way students are assessed |

A set written for both levels can be answered fully by a B1 speaker and
leaves room for a B2 speaker to go further (`a.school.homework-load`: whether
homework helps learning, then what afternoons would look like without it).

The level of a set is never a cap. The rubric of the student's level judges
the answer, not the wording of the question.

What the test holds: a set for four points only carries at least one of
description, explanation and examples; a set for five points only carries at
least one of justification, comparison, reflection and future planning; and
each of the three groups (four only, five only, both) is about a third of
Part A, between 25% and 45%.

Part B sets are all `[4, 5]`, as in the official simulation.

## 6. Sensitive topics and content safety

Students are 15 to 18 years old and come from every sector of the school
system. The rules:

1. No question asks for a detail about family circumstances, money, health
   or the body, religion or belief, romantic relationships, or a painful
   personal experience.
2. No set is about politics, about religion as a subject of debate, or about
   military and security matters.
3. A question about a personal area is worded so that it can be answered in
   general terms ("What do friends your age usually disagree about?" rather
   than a question about the student's own arguments).
4. A set whose natural answers may still touch a personal area is marked
   `sensitive`. In practice the student may ask for a different set, and the
   evaluator is told that an answer in general terms is a full answer
   (`SENSITIVE_TOPIC_GUIDANCE`).
5. A sensitive set is never the only option. Sensitive sets do not count
   towards the coverage rule, so every domain keeps two non-sensitive sets
   at each level without them, and `validateBank` reports
   `sensitive_without_alternative:<key>:<level>` otherwise.
   `nonSensitiveAlternatives(rows, set, level)` returns what can be offered
   instead, the same domain first.
6. Nothing personal is graded. The evaluator guidance of every set says that
   the opinion, the taste and the experience themselves are not judged, only
   how the answer is developed and supported.

Two wording decisions follow from these rules:

- The set about plans (`a.future.a-future-goal`) asks for one goal and for a
  step towards it. It does not ask what the student will do in the years
  right after school, because that question has a different default answer
  in different communities.
- The four-point set about languages (`a.culture.languages`) asks where the
  student uses or hears English outside school and which language they
  would like to learn. It does not ask which languages are spoken at home.

`validateQuestionSet` backs rules 1 and 2 with text patterns:

| Problem code | Checked on | Catches wording such as |
| --- | --- | --- |
| `asks_for_sensitive_disclosure:<kind>`, where kind is `family_circumstances`, `money`, `health`, `religion`, `relationships` or `personal_difficulty` | The lead-in, the two questions and their simpler versions | "how much money ...", "your parents' divorce", "your weight", "your religion", "girlfriend", "have you ever been bullied" |
| `excluded_topic:<kind>`, where kind is `politics`, `religion` or `military_and_security` | Everything a student sees: the lead-in, the questions and the whole support | "election", "government", "pray", "army", "war" |

The patterns catch obvious wording and nothing more. A clean result is not a
review: whether a set is appropriate is decided by a person (section 9). The
patterns run on Part C sets too. A set about a clip that happens to use one
of these words is reported, and a person decides.

## 7. The answer key

The answer key (`AnswerKey` in `tables.ts`) holds, for each of the two
questions, a list of expected elements and a note, and for the whole set a
few lines of guidance.

- An element is an idea, never a sentence to repeat: "Takes a position on
  whether homework helps learning".
- Each element lists alternatives, other ways the same idea is validly met:
  "Says it depends on the subject or on the kind of homework".
- In Parts A and B every element is `open`. A personal question has no
  correct content, and any reasoned way of meeting the idea counts.
  `validateQuestionSet` refuses a closed element and a `video_time` on a
  Part A or Part B set. In Part C elements can be closed, because the clip
  establishes facts.
- The note says what the evaluator should keep in mind for that question,
  for example that two things are asked in it, or that a general answer is
  complete.
- The guidance is in our words. Every Part A set carries the four lines of
  `PART_A_GUIDANCE` and every Part B set the six lines of `PART_B_GUIDANCE`.
  A sensitive set adds one line, and a few sets add their own.

What the key is for: it tells the evaluator what each question asks, so that
"addressed both questions" and "developed the answer" are judged against the
same reading of the set every time. It adds no scoring rule. The rubric and
the deductions come from S1 only and live in the scoring code.

Part B has one more principle: nothing in an answer is checked against the
project document. A detail that is missing, forgotten or told differently is
never an error, and a built-in set never states anything about a student's
project.

Who sees it: the evaluator. It is never shown to a student and never sent to
a voice model in exam mode.

## 8. The support

The support (`QuestionSupport` in `tables.ts`) is help written in advance,
used in learning and practice when the student asks for it:

- `simpler`: each of the two questions again in easier English, with the
  same meaning. It is a rewrite, not the question with one word changed (the
  test requires fewer than 80% shared words), and it is still a question.
- `ideas`: directions an answer could take, written as noun phrases. An idea
  that starts with "I", "My", "We" or "Our" is refused
  (`support_idea_reads_like_an_answer`): a ready sentence is an answer to
  memorise.
- `language`: sentence openers ("One reason is that…") and a few useful
  words.

The support is content like the questions: written, reviewed and versioned,
so help does not depend on what a voice model happens to say. It is never
shown, spoken or sent to any model in exam mode.

## 9. Writing, review and versions

**Writing.** The author of a built-in set writes a `SetDraft` in
`content/part-a.ts` or `content/part-b.ts`: the key, the levels, the skills,
the lead-in, the two questions, the expected elements, the notes and the
support. `defineBuiltinSets` adds what is the same for every built-in set.
Items are written in English only, in American spelling.

**Review.** Two separate acts stand behind a set (`content-rules.ts`):

- Publishing puts it in front of students. Built-in sets are `published`.
- Review is a person with pedagogical authority standing behind it. The
  states are `ai_draft`, `in_review`, `approved` and `rejected`. Every
  built-in set starts as `ai_draft`, and the code never marks one approved.
  Approval is recorded in the database and always names the reviewer and
  the time (`approved_without_reviewer` otherwise).

**What each mode may use** (`questionSetUsable`):

- Learning and practice use published sets of the practice bank that were
  not rejected, reviewed or not. The screens say that it is practice
  material.
- A simulation may use Part A and Part B sets once they are published, but
  its result counts as a full simulation only when every piece of content
  behind it was approved. So it takes approved sets first, and novelty only
  within each group (`sessions/form.ts`); the content library says for each
  level whether a simulation built now would be full
  (`fullSimulationBlockers`).

**Ids, keys and versions.**

- A built-in set has a fixed id: the prefix of its part and its number in
  file order as twelve hex digits (`builtinSetId`). Part A set 1 is
  `e0a00000-0000-4000-a000-000000000001`; Part B uses the prefix
  `e0b00000-0000-4000-a000-`. Ids are never random, so the code and a
  database agree on which row is which.
- Because ids follow file order, a released file only grows at the end. A
  new set goes last (`ADDED_LATER` in Part A) with an `added` date. No set
  is moved or deleted.
- A released set is not reworded in place, because answers and results
  point at the wording the student saw. The old draft is marked `retired`
  (its row becomes `disabled`) and the new wording is added at the end with
  the same key and the next `version`. It starts as an AI draft again.
  `validateBank` reports `two_published_versions:<key>` when both are
  offered.
- The test pins the order of the keys, so a move or a deletion fails.
- A person who edits a set in the content screens follows the same rule: a
  draft is changed in place, while a published or withdrawn set is never
  changed, and the save makes its next version as a draft in review, which
  replaces the set in use only when it is published (VIDEO-LIBRARY.md,
  section 5, "Editing, versions and a new clip").

Until the first release the two files may still be edited freely. The order
pinned in the test is then updated together with the file.

## 10. Open items

1. No person has reviewed the taxonomy or the sets. The domains, the Hebrew
   names, the level emphasis and the safety rules need an English teacher's
   reading before the unit is shown to a school.
2. The level emphasis is a design choice. It should be checked against real
   answers once there are any: whether the five-point sets draw B2 language,
   and whether four-point students can answer the sets marked for both
   levels.
3. The two official Part B topics about a literary text have no sets
   (section 3).
4. The safety patterns are textual (section 6).
5. Versioning after release (section 9) is implemented and tested on sample
   drafts. No real set has gone through it yet.
