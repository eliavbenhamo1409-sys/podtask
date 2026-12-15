# English Unit: product vision

| | |
| --- | --- |
| Status | A statement of intent, in this project's own words, from the product owner's specification (December 2026, kept outside the repository). It says where the unit is going, not what is built. What is built, and what is not, is in `IMPLEMENTATION-STATUS.md`. |
| Verified against | The owner's specification, read on 2026-12-08 |
| Code described | None |
| Open items | Section 4 |

## 1. What the unit is

English Unit is a learning and assessment environment for the English oral
Bagrut (the COBE) of Israeli high school students, built inside PodTask at
`/englishunit`. It is not a chatbot, a vocabulary app or another learning
management system. It is a place where a student prepares for the oral
exam by talking, with Aria, PodTask's AI host, at the centre of the
experience, and where her teacher sees what she can do.

In the long run the owner sees it as a serious candidate to replace the
way the oral exam is run today. That would happen only with the Ministry of
Education's approval. Until such approval exists, nothing in the product
presents it as the official exam or as an approved substitute
(`PRIVACY-AND-SECURITY.md`, section 12).

## 2. Three values, none traded for another

| Value | What it asks | Where it is held |
| --- | --- | --- |
| Pedagogical accuracy | The exam's structure, rubrics and rules come from the Ministry's documents, each traced to its page; nothing is invented. | `OFFICIAL-SOURCES.md`, `SOURCE-TRACEABILITY.md`, `COBE-SPECIFICATION.md`, `RUBRICS-B1-B2.md`, `SCORING-RULES.md` |
| An exceptional experience | A student knows what to do within seconds, speaks without fear, and is never lost in menus. | `STUDENT-DASHBOARD.md`, `DESIGN-SYSTEM.md`, `NEURAL-INTERFACE.md`, `VOICE-PERFORMANCE.md`, the three `ARIA-*-MODE.md` documents |
| Reliable and fair assessment | Scores rest on evidence, follow the official rubric, treat every accent and background alike, and a person can always check and change them. | `EVALUATION-ARCHITECTURE.md`, `CALIBRATION-PROTOCOL.md`, `PILOT-AND-VALIDATION.md`, `TEACHER-DASHBOARD.md` |

## 3. The experience the unit aims at

A student opens the unit and sees Aria. She knows at once what to do next,
and she starts speaking English without being afraid of it. Aria listens
with patience, works at the student's level, teaches the way a good teacher
talks, and can tell when to help and when to let her find the words
herself.

When she finishes, she gets an assessment she can trust: accurate, fair and
respectful. She knows what she did well and what her next step is. Her
teacher gets a true picture of where she stands, built on evidence. The
unit should feel like the technology of its time and still be simple
enough to use with no training.

The point of measuring is not to catch mistakes. It is to understand where
a student is, to teach her better, and to assess what she has learned in a
professional way. The unit has to earn the trust of students, teachers and
the education system, and Aria should be the best English speaking partner
a student could have.

## 4. How far the build is from the vision

| The vision | Today (commit dadac96) |
| --- | --- |
| Aria talks with the student live | Built in code for learning and practice, on GPT-Live: Aria leads the session in conversation (the owner's decision of 2026-12-09). She offers the two sets and asks which the student would like, asks the questions herself and talks about them, in learning eases a question when the student is stuck, and invites the recorded answer; the screen reads the questions word for word in a natural voice when she is not there or the student asks to hear them again; her states follow her real audio (`AUDIO-VISUAL-CONTRACTS.md`, section 6). On 2026-12-09 it talked with the provider for the first time, in the development world, with recorded sentences for a microphone and nobody listening; no person has talked with it or heard it, and it is on no deployment. A simulation has no live voice: its fixed lines are played from recordings made in advance in Aria's voice, the same for every student, once an administrator has recorded them (none has been recorded anywhere), and by the device's voice until then. The first meeting with Aria has no screen yet. |
| A trustworthy assessment at the end | The scoring rules are code and tested. With no AI evaluator connected, an answer is measured by code (its length and audio) and waits for a teacher's assessment. No score has been calibrated against human raters; every score is a practice or preliminary assessment (`PILOT-AND-VALIDATION.md`). |
| She knows her next step | Built: the next practice is chosen from evidence, and a level is named only after enough sessions (`STUDENT-DASHBOARD.md`, section 8). |
| The teacher sees a true picture | Built: classes, the review queue, decisions with their history, a student's page and a printable report (`TEACHER-DASHBOARD.md`). |
| A candidate for the official exam | Far away. It needs the pilot and the validation in `PILOT-AND-VALIDATION.md`, legal review (`PRIVACY-AND-SECURITY.md`, section 13) and the Ministry's approval. None of these has started. |
