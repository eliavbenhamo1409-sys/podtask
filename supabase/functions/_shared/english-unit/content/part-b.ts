/**
 * Part B (the project): the built-in practice sets.
 *
 * Original practice items, not official exam questions. They are generic
 * on purpose: a set has to work for any project, in a simulation where
 * nothing is known about the student's work. Questions tailored to one
 * student's project belong to practice with Aria, not to this bank.
 *
 * The form follows the exam as the official documents show it:
 * - one set, answered in one continuous recording, with at least one
 *   minute of speaking (S1 p.5; the length table is S1 p.9 and is applied
 *   by code, never by the evaluator);
 * - the first prompt asks for a brief presentation of the project, the
 *   second turns to one side of the work and asks for examples from the
 *   project (the 2026 simulation, S4 pp.4-15, and the sample in S7 p.2);
 * - the same prompts are used at 4 and at 5 points (S4 pp.4 and 7, 5 and 8,
 *   6 and 9), so every set here serves both levels. The rubric of the
 *   student's level is what tells the two apart.
 *
 * The first prompt has three wordings that rotate between sets; the second
 * prompt is what a set is about, and its domain is the set's `topic`.
 *
 * Every set is an AI draft: published for learning and practice, not
 * approved by a person. Ids follow file order: once the bank is released,
 * add new sets at the end and never reorder, delete or reword one (mark it
 * `retired` and add the new wording at the end with the next `version`).
 */
import type { EuQuestionSetRow, ExpectedElement } from "../tables.ts";
import { defineBuiltinSets, idea, type BankSkill, type OfficialPartBTopic, type SetDraft } from "./taxonomy.ts";

/** The line said before the questions of every Part B set. */
export const PART_B_INTRO = "Now I'd like you to talk about your project.";

/** Evaluator guidance common to every Part B set. */
export const PART_B_GUIDANCE: readonly string[] = [
  "The project is the student's own work. Nothing in the answer is checked against the project document: a detail that is missing, forgotten or told differently is never an error.",
  "The aim is to speak about one's own work in English, not to recite it.",
  "Each of the two questions has to be addressed; a summary of the project alone addresses the first one only.",
  "Examples should come from the project itself, and any genuine example counts.",
  "A group project, a bridging project and a project that is still in progress are all valid subjects.",
  "Both questions are answered in one continuous recording, in any order, and the two answers may be woven together.",
];

/* ------------------------------ openers ------------------------------ */

type OpenerKey = "aim" | "choice" | "hope";

interface Opener {
  question: string;
  expected: () => ExpectedElement[];
  note: string;
  simpler: string;
  language: string[];
}

const about = (): ExpectedElement =>
  idea("q1.about", "Says what the project is about", "Gives the title or the research question in place of a summary", "Describes what was made, when the project is not a written paper");

const OPENER_NOTE = "A brief presentation is what is asked. Nothing is checked against the project document.";

/** The three wordings of the first prompt. Each asks for the project in brief and one more thing. */
export const PART_B_OPENERS: Readonly<Record<OpenerKey, Opener>> = {
  aim: {
    question: "To start, tell me in a few sentences what your project is about and what you wanted to find out.",
    expected: () => [about(), idea("q1.aim", "Says what they wanted to find out", "Says they had no clear aim at first and describes how one took shape")],
    note: OPENER_NOTE,
    simpler: "What is your project about? What did you want to find out?",
    language: ["My project is about…", "I wanted to find out…"],
  },
  choice: {
    question: "First, describe your project briefly and explain why you chose this topic.",
    expected: () => [about(), idea("q1.reason", "Gives a reason for choosing the topic", "Says the topic was given, or chosen by the group, and describes how they came to it")],
    note: OPENER_NOTE,
    simpler: "Tell me about your project. Why did you choose this topic?",
    language: ["My project is about…", "I chose this topic because…"],
  },
  hope: {
    question: "Let's begin with the project itself: what is it about, and what did you hope to learn from doing it?",
    expected: () => [about(), idea("q1.hope", "Says what they hoped to learn", "Says they expected little and describes what changed")],
    note: OPENER_NOTE,
    simpler: "Tell me what your project is about and what you hoped to learn.",
    language: ["My project is about…", "I hoped to learn…"],
  },
};

/* --------------------------- second prompts --------------------------- */

/** What an author writes for one Part B set: which opener, and the second prompt. */
interface ProjectDraft {
  /** "b.process.finding-information": the domain is the side of the project the second prompt turns to. */
  key: string;
  opener: OpenerKey;
  skills: BankSkill[];
  question: string;
  expected: ExpectedElement[];
  note: string;
  guidance?: string[];
  support: { simpler: string; ideas: string[]; language: string[] };
  /** As in `SetDraft`: for a reworded set, a retired set and a set added after content version 1. */
  version?: number;
  retired?: boolean;
  added?: string;
}

function projectSet(draft: ProjectDraft): SetDraft {
  const opener = PART_B_OPENERS[draft.opener];
  return {
    key: draft.key,
    levels: [4, 5],
    skills: draft.skills,
    intro: PART_B_INTRO,
    questions: [opener.question, draft.question],
    expected: [opener.expected(), draft.expected],
    notes: [opener.note, draft.note],
    guidance: draft.guidance,
    support: {
      simpler: [opener.simpler, draft.support.simpler],
      ideas: draft.support.ideas,
      language: [...opener.language, ...draft.support.language],
    },
    version: draft.version,
    retired: draft.retired,
    added: draft.added,
  };
}

const PROJECT_DRAFTS: ProjectDraft[] = [
  /* ------------------------------ choice ------------------------------ */
  {
    key: "b.choice.personal-connection",
    opener: "aim",
    skills: ["description", "explanation", "reflection", "examples"],
    question: "In addition, what made this topic interesting or important to you personally? Explain and give an example from your project.",
    expected: [
      idea(
        "q2.connection",
        "Says what made the topic interesting or important to them",
        "Says the interest grew during the work and describes how",
        "Says the topic was not their own choice and describes what they came to find interesting in it",
      ),
      idea("q2.example", "Gives an example from the project that shows it", "Points to the part of the project they enjoyed most"),
    ],
    note: "A topic the student did not choose freely is a valid situation; the question is then about what became interesting.",
    support: {
      simpler: "Why do you care about this topic? Say why and give one example from your project.",
      ideas: ["a hobby, a question or a person that led you to the topic", "something from your own life that connects to it", "the part of the project you enjoyed the most"],
      language: ["This topic matters to me because…", "I became interested in it when…", "For example, in my project I…", "curious", "connection", "personal"],
    },
  },
  {
    key: "b.choice.choose-again",
    opener: "hope",
    skills: ["description", "opinion", "justification", "reflection", "examples"],
    question: "In addition, if you could start again, would you choose the same topic? Explain, using examples from your project.",
    expected: [
      idea("q2.position", "Says whether they would choose the same topic again", "Says they would keep the topic but change the angle or the question"),
      idea("q2.reasons", "Explains why, with an example from the project", "Names another topic they considered and compares the two"),
    ],
    note: "Wanting a different topic is as valid as keeping the same one.",
    support: {
      simpler: "Imagine you start the project again. Do you choose the same topic? Say why and use examples from your project.",
      ideas: ["what was interesting or boring in the topic", "how easy it was to find information", "another topic you thought about", "what you would do differently"],
      language: ["If I could start again, I would…", "I would choose the same topic because…", "I would change… because…", "For example, when I worked on…", "to regret", "instead"],
    },
  },

  /* ------------------------------ process ------------------------------ */
  {
    key: "b.process.finding-information",
    opener: "choice",
    skills: ["description", "explanation", "examples"],
    question: "In addition, how did you find the information for your project, and which source helped you the most? Explain and give an example.",
    expected: [
      idea("q2.how", "Describes how they found information", "Says the information came from their own experience, an interview or an experiment"),
      idea("q2.source", "Names the source that helped most and says why", "Says no single source stood out and explains how they combined several"),
    ],
    note: "Any kind of source counts: websites, books, people, videos, the student's own observations.",
    support: {
      simpler: "Where did you look for information for your project? Which website, book or person helped you the most? Give an example.",
      ideas: ["websites, books, articles, videos, interviews", "a teacher, a relative or an expert who helped", "checking that information is correct", "information that was hard to find"],
      language: ["I found most of my information…", "The most helpful source was… because…", "For example, I learned from it that…", "It was not easy to find…", "source", "reliable", "interview"],
    },
  },
  {
    key: "b.process.writing-it-up",
    opener: "aim",
    skills: ["description", "explanation", "reflection"],
    question: "In addition, describe how you planned and wrote your project. Which stage took the most time? Explain.",
    expected: [
      idea("q2.stages", "Describes the main stages of planning and writing", "Describes the stages of building or presenting, when the project is not a written paper"),
      idea("q2.longest", "Says which stage took the most time and why", "Says the stages took similar time and describes the one that needed the most care"),
    ],
    note: "Projects differ in form; a presentation, a model or a film has stages too.",
    support: {
      simpler: "How did you plan and write your project? Which part took the most time? Explain.",
      ideas: ["choosing a question, collecting information, making a plan", "a first version and corrections", "the presentation or the design", "working a little every week or a lot at the end"],
      language: ["First, I…", "After that, I…", "The stage that took the most time was… because…", "In the end, I…", "outline", "to edit", "deadline"],
    },
  },

  /* ------------------------------ findings ------------------------------ */
  {
    key: "b.findings.most-important",
    opener: "hope",
    skills: ["description", "explanation", "examples"],
    question: "In addition, what is the most important thing you found out? Explain and give examples from your project.",
    expected: [
      idea("q2.finding", "States the most important thing they found out", "States a conclusion, or the answer to their research question"),
      idea("q2.examples", "Explains it with examples from the project", "Explains why they see it as the most important one"),
    ],
    note: "The student decides what the most important finding is. It is not compared with the project document.",
    support: {
      simpler: "What is the number one thing you learned from your project? Why is it important? Give examples.",
      ideas: ["the answer to your main question", "a fact or an idea that changed how you see the topic", "an example, a number or a story from your project", "why this matters to other people"],
      language: ["The most important thing I found out is that…", "This is important because…", "For example, my project shows that…", "I concluded that…", "to discover", "conclusion", "evidence"],
    },
  },
  {
    key: "b.findings.surprise",
    opener: "choice",
    skills: ["description", "explanation", "reflection", "examples"],
    question: "In addition, what surprised you while you were working on your project? Explain and give an example.",
    expected: [
      idea("q2.surprise", "Says what surprised them: a fact, a result, or something about the work itself", "Says nothing surprised them and explains what they expected and found"),
      idea("q2.example", "Gives an example from the project and explains why it was surprising", "Says what they believed before"),
    ],
    note: "A surprise about the process, such as how long something took, answers the question as well as a surprising fact.",
    support: {
      simpler: "Was there something in your project that you did not expect? What was it? Give an example.",
      ideas: ["a fact you did not expect", "something you believed that turned out to be wrong", "how much or how little information there was", "something you learned about yourself while working"],
      language: ["I was surprised to learn that…", "Before the project, I thought that…", "I did not expect…", "For example, I found out that…", "unexpected", "to turn out", "to realize"],
    },
  },

  /* ----------------------------- challenges ----------------------------- */
  {
    key: "b.challenges.hardest-part",
    opener: "aim",
    skills: ["description", "explanation", "reflection", "examples"],
    question: "In addition, what was the hardest part of doing your project, and how did you deal with it? Give an example.",
    expected: [
      idea("q2.hard", "Names the hardest part of the work", "Says the work went smoothly and describes the part that needed the most effort"),
      idea("q2.dealt", "Describes how they dealt with it, with an example", "Says what they would do differently next time"),
    ],
    note: "Any difficulty counts: time, language, information, technology, working with others.",
    support: {
      simpler: "What was the most difficult part of your project? What did you do about it? Give an example.",
      ideas: ["too much or too little information", "writing in English", "time and deadlines", "asking for help, making a plan, trying again"],
      language: ["The hardest part was…", "It was difficult because…", "To solve this, I…", "For example, when I…", "challenge", "to manage", "to ask for help"],
    },
  },
  {
    key: "b.challenges.alone-or-together",
    opener: "hope",
    skills: ["description", "comparison", "reflection", "examples"],
    question: "In addition, did you work on your project alone or with other students? Explain how this affected your work and give an example.",
    expected: [
      idea("q2.how", "Says whether they worked alone or with others", "Says part of the work was shared and part was done alone"),
      idea("q2.effect", "Explains how this affected the work, with an example", "Says what would have been different the other way"),
    ],
    note: "Working alone and working in a group are equally valid; do not prefer one.",
    support: {
      simpler: "Did you do the project alone or with other students? How did this change your work? Give an example.",
      ideas: ["sharing ideas and dividing the work", "deciding everything yourself", "different opinions in a group", "help from a teacher, a friend or a relative"],
      language: ["I worked on my project…", "The advantage was that…", "The difficult part was…", "For example, we decided to…", "to divide the work", "on my own", "to agree"],
    },
  },

  /* ------------------------------ learning ------------------------------ */
  {
    key: "b.learning.skills",
    opener: "choice",
    skills: ["description", "explanation", "reflection", "examples"],
    question: "In addition, which skills did you improve by doing this project, for example finding information, writing or speaking? Explain and give examples.",
    expected: [
      idea("q2.skills", "Names at least one skill that improved", "Names a skill that is not on the list, such as planning time or working with others"),
      idea("q2.examples", "Explains how it improved, with examples from the work", "Compares what they could do before and after"),
    ],
    note: "The skills named in the question are suggestions only.",
    support: {
      simpler: "What did you get better at when you did this project? For example: finding information, writing, or speaking. Explain and give examples.",
      ideas: ["searching and choosing good sources", "writing longer texts in English", "presenting in front of people", "planning time and finishing on schedule"],
      language: ["Thanks to this project, I improved my…", "Now I know how to…", "Before the project, I could not…", "For example, I learned to…", "skill", "to present", "confident"],
    },
  },
  {
    key: "b.learning.before-and-after",
    opener: "aim",
    skills: ["description", "comparison", "reflection", "examples"],
    question: "In addition, how is your understanding of the topic different now from when you started? Explain and give an example from your project.",
    expected: [
      idea("q2.change", "Describes how their understanding changed", "Says their view stayed the same but became deeper or more detailed"),
      idea("q2.example", "Gives an example from the project that shows the change", "Describes one idea they had at the start and what replaced it"),
    ],
    note: "Knowing nothing about the topic at the start is a valid starting point.",
    support: {
      simpler: "What do you understand about the topic now that you did not understand before? Explain and give an example from your project.",
      ideas: ["what you thought at the beginning", "what you know now", "a mistake or a simple idea that you corrected", "a part of the topic that is more complicated than you thought"],
      language: ["When I started, I thought that…", "Now I understand that…", "The biggest change is…", "For example, I used to believe…", "at the beginning", "to realize", "point of view"],
    },
  },

  /* ----------------------------- reflection ----------------------------- */
  {
    key: "b.reflection.proud-of",
    opener: "choice",
    skills: ["description", "reflection", "justification", "examples"],
    question: "In addition, which part of your project are you most proud of? Explain why and give an example.",
    expected: [
      idea("q2.part", "Names the part they are most proud of", "Says they are proud of finishing the whole project and explains"),
      idea("q2.why", "Explains why, with an example from the project", "Describes the effort that went into that part"),
    ],
    note: "Any part is a valid choice, including the effort itself.",
    support: {
      simpler: "Which part of your project did you do really well? Why are you happy with it? Give an example.",
      ideas: ["a part that took a lot of work", "an idea that was your own", "the design, the writing or the presentation", "something people said about your project"],
      language: ["The part I am most proud of is…", "I worked very hard on…", "I am proud of it because…", "For example, in this part I…", "effort", "to achieve", "creative"],
    },
  },
  {
    key: "b.reflection.influence",
    opener: "hope",
    skills: ["description", "reflection", "explanation", "examples"],
    question: "In addition, has working on this project changed the way you think or act in any way? Explain and give an example.",
    expected: [
      idea("q2.position", "Says whether the project changed how they think or act", "Says it changed little and explains why"),
      idea("q2.example", "Gives an example of the change, or of what stayed the same", "Describes a new interest or habit that came from the work"),
    ],
    note: "No change is a valid answer when it is explained.",
    support: {
      simpler: "Did this project change how you think or what you do? Explain and give an example.",
      ideas: ["a new opinion about the topic", "a new habit", "more interest in the subject", "more confidence in English or in doing research"],
      language: ["This project changed the way I…", "Since the project, I…", "To be honest, it did not change much, because…", "For example, now I…", "to influence", "aware", "attitude"],
    },
  },

  /* -------------------------------- next -------------------------------- */
  {
    key: "b.next.useful-later",
    opener: "aim",
    skills: ["description", "future_planning", "explanation", "examples"],
    question: "In addition, think about your life after school: when might the things you learned in this project be useful? Explain and give an example.",
    expected: [
      idea("q2.when", "Says when or where what they learned could be useful", "Says the knowledge may not be useful but the skills will be, and explains"),
      idea("q2.example", "Gives an example of such a situation", "Describes a way they already use it"),
    ],
    note: "Usefulness can come from the knowledge or from the skills gained while working.",
    support: {
      simpler: "When can the things you learned in this project help you after school? Explain and give an example.",
      ideas: ["future studies or a job", "everyday decisions", "talking about the topic with other people", "knowing how to research and present"],
      language: ["What I learned could be useful when…", "In the future, I might…", "For example, if I…", "Even if I don't use the facts, I will use…", "knowledge", "skill", "useful"],
    },
  },
  {
    key: "b.next.one-more-month",
    opener: "choice",
    skills: ["description", "future_planning", "justification", "examples"],
    question: "In addition, if you had one more month to work on this project, what would you add or change? Explain and give an example.",
    expected: [
      idea("q2.change", "Says what they would add or change", "Says they would change nothing and explains why the project is complete"),
      idea("q2.example", "Explains why, with an example from the project", "Names a question the project left open"),
    ],
    note: "A project the student is satisfied with is a valid answer when it is explained.",
    support: {
      simpler: "Imagine you have one more month for the project. What do you add or change? Explain and give an example.",
      ideas: ["a question you did not have time to answer", "more examples, pictures or interviews", "a part you would write again", "something a reader asked about"],
      language: ["If I had more time, I would…", "I would add… because…", "I would change the part about…", "For example, I did not have time to…", "to improve", "missing", "detail"],
    },
  },
];

export const PART_B_SETS: EuQuestionSetRow[] = defineBuiltinSets("B", PART_B_GUIDANCE, PROJECT_DRAFTS.map(projectSet));

const withOpener = (...openers: OpenerKey[]): string[] => PROJECT_DRAFTS.filter((draft) => openers.includes(draft.opener)).map((draft) => draft.key);

/**
 * For each "possible topic" of Part B in the Table of Specifications (S1
 * p.5), the sets that ask about it: our reading, kept next to the sets so
 * that a test can hold it true. The first two topics are asked by the first
 * prompt of a set, the others by the second. The two topics about a
 * literary text have no set on purpose (`PART_B_TOPICS_NOT_IN_GENERIC_BANK`).
 */
export const PART_B_SETS_BY_OFFICIAL_TOPIC: Readonly<Record<OfficialPartBTopic, readonly string[]>> = {
  "Topic and reason for choice": ["b.choice.personal-connection", ...withOpener("choice")],
  "What they wanted to learn": withOpener("aim", "hope"),
  "What was learned": ["b.findings.most-important", "b.learning.before-and-after"],
  "Learning skills improved": ["b.learning.skills"],
  "Interesting facts learned": ["b.findings.most-important"],
  "Surprising information": ["b.findings.surprise"],
  "Future use of information": ["b.next.useful-later"],
  "Redoing it if opportunity arose": ["b.choice.choose-again", "b.next.one-more-month"],
  "Topic related to literary piece": [],
  "How the project influenced them": ["b.reflection.influence"],
  "How the project helped them understand the literary text better": [],
  "Reflections on: Challenges of the work": ["b.challenges.hardest-part"],
  "Reflections on: Teamwork vs. individual work": ["b.challenges.alone-or-together"],
  "Reflections on: Finding information on the topic": ["b.process.finding-information"],
  "Reflections on: Writing up their project": ["b.process.writing-it-up"],
  "Reflections on: Learning and language skills": ["b.learning.skills"],
  "Reflections on: Personal achievement and feeling": ["b.reflection.proud-of"],
};
