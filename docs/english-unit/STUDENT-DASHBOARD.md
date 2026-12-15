# English Unit: the student's area

| | |
| --- | --- |
| Status | Built: the home, a practice page for each part, the room, results, the simulation page, the project page, the progress page, settings and the guardian's page. Checked by hand in a desktop browser on the local development world (`EU_DEV_GATEWAY=memory`), in Hebrew and English, at full width and at 375 px, on 2026-12-08; the bar and the home, reorganised the same day (sections 1 and 3), were checked again at 1440, 1280, 1081, 1080, 768, 375 and 360 px. **Not deployed.** In a production build every student page says the unit is not connected yet, until the `eu` function and the migration exist (`IMPLEMENTATION-STATUS.md`). The live voice in the room is built and has not been run against its provider, so its panel was never seen with a real voice (`AUDIO-VISUAL-CONTRACTS.md`, section 6). Not built: the screen for a first meeting with Aria (section 9). |
| Verified against | The code at commit 57f71f1 (the student screens last changed in fa15799), with the bar and the home as the commit that changed this row left them; the hand checks recorded for steps 8 to 10 and for that reorganisation, on 2026-12-08 |
| Code described | `app/[locale]/englishunit/(student)/`, `(room)/` and `(public)/`; `components/english-unit/student/`, `shell/student-shell.tsx`, `room/`, `legal/`; the views in `supabase/functions/_shared/english-unit/views/cards.ts`, `usecases/student-account.ts` and `usecases/student-sessions.ts` |
| Open items | Section 10 |

The student's area is deliberately narrow: a few pages, one thing to do on
each, and nothing on the home screen that the next action does not need.
Every page shows what the server says (`student.*` actions). Nothing is
computed or made up on the screen. Hebrew copy addresses the student in the
feminine, as the rest of PodTask does.

## 1. The frame

Every student page has the same bar (`shell/student-shell.tsx`), in three
places that never mix:

- **The brand**: the PodTask mark with "English Unit", a link home.
- **The sections**: four tabs, each the only way into its section.
  **Practice** is the home and the three parts' practice pages; then
  **Simulation**, **My Project** and **My Progress**. The current section is
  underlined in teal and marked as the current page; on a part's practice
  page the current section is Practice.
- **Her account and the interface language**: one control with her initial,
  her name and her level ("4 points" or "5 points") that leads to her
  settings. Its accessible name says all three ("Lior Cohen, 5 points.
  Settings"). Before she has chosen a level it shows her name only and is
  not a link. Then the language switch (Hebrew and English).

**A teacher who practises.** A teacher's account also holds the student
role, so one username and password can teach or practise. The unit's
address (`/englishunit`) opens the area she chose: the login page's tab
records it at every sign-in (the lecturer tab, her teacher's area; the
student tab, practice), and the link to the other area records the area it
leads to: "Teacher area" in this bar, before the language switch, and
"Practice area" in hers. With nothing recorded the address opens her
teacher's area, as it did before 2026-12-16. The choice is kept in the
browser only (`lib/english-unit/area-choice.ts`, localStorage key
`pt_eu_area`; the login page clears it when it opens) and grants nothing:
the `eu` function still decides by role. Until the browser's choice is read
after hydration a teacher sees the home's skeleton, never a flash of the
wrong area. A student's bar has no such link; an editor who is not a
teacher gets one to the content library. On a phone, a bar with both her
level and that link, or a teacher's bar with links to practice and to the
content library, takes a third row.

Below 1080 px the tabs take a row of their own under the brand and the
account, shared evenly. On a phone the account shows her initial and her
level, and the language switch its globe; both keep their full accessible
names. The bar never waits for data: her name and level fill in when the
server answers, and the page below has its own skeleton.

The tab pages have no link back home: the bar is the way between sections.
A part's practice page keeps one link, "Back to practice", because it sits
inside that section; a results page keeps one link back to the section its
session belongs to ("Back to the simulation" after a simulation, "Back to
practice" otherwise). Under every page a footer
says that this is a practice environment, not the official Bagrut exam, and
that its scores are estimates only. A skip link leads to the page's content.

**A departure from the specification.** Its bar (section 06) names
Overview, My Project and My Progress, and its home adds two more actions
under the part cards: the simulation and the project. On 2026-12-08 the
owner asked for fewer buttons and for clear sections that do not mix. Each
section now has one way in: the first tab is called Practice, Simulation is
a tab, and the home no longer repeats the Simulation and My Project tabs
(section 3).

## 2. Routes

| Route | Page | Main action behind it |
| --- | --- | --- |
| `/englishunit` | Home (section 3) | `student.home`, `student.onboard`, `student.session_start` |
| `/englishunit/practice/a`, `/b`, `/c` | One part's practice page (section 4) | `student.practice_view` |
| `/englishunit/session/<id>` | The room | `student.session_view` and the step actions (`ARIA-LEARNING-MODE.md`, `ARIA-PRACTICE-MODE.md`, `ARIA-EXAM-MODE.md`) |
| `/englishunit/results/<id>` | A session's results (section 5) | `student.results_view`, `student.evaluate`, `student.review_request` |
| `/englishunit/simulation` | The full simulation (section 6) | `student.simulation_view` |
| `/englishunit/project` | My project (section 7) | `student.project_*` |
| `/englishunit/progress` | My progress (section 8) | `student.progress_view` |
| `/englishunit/settings` | Settings (section 9) | `student.settings_*`, consent and deletion actions |
| `/englishunit/guardian#<token>` | A guardian's decision (public, no account) | `guardian.view`, `guardian.decide` |

Every route has a loading skeleton (`loading.tsx`), so a click changes the
page at once and the content fills in.

## 3. The home

**Aria in the centre.** A navy panel holds Aria (the neural component,
`NEURAL-INTERFACE.md`), a short greeting with her first name, one sentence
about what comes next, an estimate of how long it takes, and **one** button.

The server decides the next step (`NextStepView`, `views/cards.ts`). In
order:

| Next step | The sentence | The button |
| --- | --- | --- |
| Onboarding | Two short choices, and we start | A form: her grade, her level (4 or 5), and a class code if she has one. A wrong code never blocks her. |
| Read the notice | One minute on what is recorded and who can listen | Read and continue (the notice in a dialog) |
| Resume | She stopped in the middle of a part, or a simulation is open and its clock is running | Continue where I stopped |
| Meet Aria | Not offered yet. The room has no screen for a first meeting, so the server leaves this step out (`FIRST_MEETING_SCREEN` in `views/cards.ts`): with or without a live voice, the next step is the next practice. The rule for the day it has a screen (once, and only when Aria can speak for her) is written and tested. | |
| Practice | Today's part, or the goal of the next practice when there is evidence for one ("Our goal today: …") | Start with Aria |

The estimate is a product estimate (`SESSION_MINUTES`): Part A 4 minutes,
Part B 5, Part C 8, a simulation 30.

**The three parts.** Under the panel, under the heading "The parts of the
exam", three cards: Part A, Personal Response; Part B, My Project; Part C,
Listening & Speaking. Each has the part's name, its points, one short line
about it, how many times she has answered in it (or that she has not
practised it yet), a level in words only when there is enough evidence
(section 8), and the way in. The way in is one link that covers the whole
card: its visible words are "Practise" with an arrow (a spinner while the
page is on its way), its accessible name says which part ("Practise Part
A"), and the focus ring goes around the whole card. A part that cannot be
practised is not a link and says why instead, from the server's real
reason. Part C shows its real availability: today no clip is published, so
it says so (`QUESTION-BANK.md`, section 3). The view also carries her
sessions and when she last practised; the card does not show them.

**Nothing from another section.** The simulation and the project have their
own tabs, so the home does not repeat them (section 1). The chip with the
part's name appears in the panel only when the sentence is a goal; the
sentence names the part otherwise. No graphs, tables, analyses or
recommendations on the home.

## 4. A part's practice page

What the part is in the exam (from the exam's structure), how she wants to
practise it, and one button (`student/practice.tsx`):

- **Learning** (free help, never scored) or **practice** (a practice score
  by the exam's rubric; help is allowed and noted next to the answer). Each
  says if it is not available and why.
- Part A: the life domains she can choose from, with how many sets each has
  at her level. Part B: whether she has described her project, with a link
  to it. Part C: the clips of the practice library at her level, which she
  practised, and which a person reviewed.
- A session of this part that she left open, to continue.

The room itself (Aria, the steps, the recorder, the clip player, help, the
clock) is described in `AUDIO-VISUAL-CONTRACTS.md`, `NEURAL-INTERFACE.md`
and the three mode documents.

## 5. Results

In the order a student reads them (`student/results.tsx`):

1. The main result and what kind it is (`results.ts`): a practice score; a
   simulation assessment (a full simulation); a partial assessment (a
   simulation whose total is withheld, with the reasons); or no score for
   this session (a simulation in which Part C was not answered). A learning
   session is never scored, and the page says so.
2. Its standing: an assessment of this session only, by the exam's rubric;
   a preliminary assessment before a teacher checked it; or checked by a
   teacher. Each says it is not a Bagrut grade.
3. Each answer: the set as she saw it, its result, what she said (when there
   is a transcript), the help she used, written feedback when there is
   some, and her teacher's decision when there is one. An answer whose
   assessment has not run yet is assessed now, without holding the page.
4. The four criteria, each with what it means.
5. A request for a second look at an assessed answer, once, with her reason.
6. One action: practise the next thing with Aria.

No graphs, no red, nothing about the person.

## 6. The simulation

The exam as it is: three parts in one sitting against the exam's clock,
with no help and no score until the end (`COBE-SPECIFICATION.md`). The page
says whether one can be built at her level now and why not, whether it
would count as a full simulation, her time with any extra time her teacher
set, the one she left open, and the ones she took with their results. With
the built-in content alone no simulation can be built (`QUESTION-BANK.md`,
section 3).

## 7. My project

For Part B, and optional: Part B is practised with it or without it
(`student/project.tsx`).

- What she writes in her own words: the title and nine details (the topic,
  why she chose it, the research question, goals, key information,
  conclusions, sources, the process and the challenges). Part B is ready
  to practise on her project when its topic is known and at least one more
  thing about it is (`projectReady`).
- Her document, where one can be read, what was found in it (each finding
  with the passage it rests on), and her corrections. Her words and the
  document's findings are kept apart, on the screen and in the engine
  (`PROJECT-INTELLIGENCE.md`).
- **Upload is closed in every build today.** A document is offered for
  upload only when she has read the notice, has AI consent, and a reading
  service is connected, and none is connected (`IMPLEMENTATION-STATUS.md`).
  She describes her project by hand.
- Delete the project, behind a confirmation. Her teacher sees nothing of
  her project.

## 8. My progress

The one page with the deeper picture (`student/progress.tsx`): the goal of
her next practice, where she stands in each part and skill by skill, and the
sessions she did with their results (the latest 12).

**No numbers before there is evidence.** A level is a word (building,
steady or strong) that the server gives only when enough stands behind it
(`EVIDENCE_RULES` in `memory/profile.ts`): a skill needs evidence from at
least 3 sessions with enough weight, and a part needs at least 2 of its
skills estimated. Until then the page says there is not enough yet. There
are no bars, percentages, averages or trends, and a level is never shown by
colour alone. A score is never shown without saying whether it is the
system's draft or was checked by a teacher, and a session without one says
why. Evidence fades over time (half its weight after 45 days), and a
question she met before counts half. These are product settings, not
validated (`CALIBRATION-PROTOCOL.md`).

## 9. Settings and the guardian's page

**Settings** (`student/settings.tsx`), one page: her details (level, grade,
the languages of the interface and of written feedback, and, to read, the
accommodations her teacher set), her class (join with a code, leave), what
she agreed to (the notice, the use of AI, a link for a parent), and her data
(delete the recordings, or everything). A change that cannot be undone says
what it will do first, and every change says what it did, in a status line
that a screen reader announces. Consent and deletion are described in
`PRIVACY-AND-SECURITY.md`.

**The guardian's page** (`legal/guardian.tsx`) has no account and no tabs.
It shows the student's first name, what the approval allows, the full notice
she reads, and the form (name, relation, approve or not) with a
confirmation. It explains when a link is not valid or was already used.

**Not built.** The screen for a first meeting with Aria (the engine has
the `intro` session kind and its prompts, and the home does not offer the
meeting until a screen can hold it). The live voice in the room is
built: in learning and practice, for a student with AI consent who read the
current notice, where the provider's key is set. Without it the room runs
with the device's voice and written support, as before.

## 10. Open items

1. A first run of the live voice against its provider, with a real
   microphone; the first-meeting screen (section 9).
2. Her list of simulations shows a score with no standing next to it; the
   results page has it. To fix before any release.
3. Every unit page has the same browser title ("English Unit · Podtask").
   Each page needs its own (WCAG 2.4.2).
4. The server can give another Part B set in learning and practice, but no
   screen offers it (`QUESTION-BANK.md`, section 10).
5. The history shows the latest 12 sessions without saying that older ones
   are not shown.
6. A teacher or an editor who opens the student's area is asked to choose a
   level, like a new student. Whether staff need a way to try it is open.
7. Speed was measured only on the development server, where a click took
   about a second to switch. It has to be measured on a production build.
8. Not seen in the browser: the progress skeleton on a slow network, and a
   few states that only a connected service produces (a document being
   read, a reading that failed).
9. Phones: checked at 375 px in a desktop browser only. The recorder and the
   clip player were not tried on a real phone.
