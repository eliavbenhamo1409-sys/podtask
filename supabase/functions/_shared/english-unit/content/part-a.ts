/**
 * Part A (personal response): the built-in practice sets.
 *
 * These are original practice items written for this product. They follow
 * the form of the exam (a lead-in line that names the topic, then two
 * questions answered together in one continuous recording) and none of
 * them is an official exam question.
 *
 * Every set here is an AI draft: published for learning and practice, not
 * approved by a person. A simulation built on it never counts as a full
 * simulation until a reviewer approves it (`content-rules.ts`, `results.ts`).
 *
 * Writing rules (QUESTION-TAXONOMY.md has the reasons):
 * - A set is one topic and exactly two questions. The answer key lists what
 *   a full answer includes as ideas, never as sentences, and every element
 *   is open: a personal question has no correct content.
 * - Sets for 4 points stay concrete and familiar; sets for 5 points ask the
 *   student to weigh, compare, justify or reflect; sets for both levels can
 *   be answered fully at B1 and leave room to go further.
 * - No question asks for a detail about family circumstances, health,
 *   money, religion or relationships. A set whose natural answers may touch
 *   them is marked `sensitive`, and its domain always has other sets.
 * - Ids follow file order. Once the bank is released, add new sets to
 *   `ADDED_LATER` at the end of the file, whatever their domain, and never
 *   reorder, delete or reword a set: mark it `retired`, and add the new
 *   wording at the end with the same key and the next `version`.
 */
import type { EuQuestionSetRow } from "../tables.ts";
import { defineBuiltinSets, idea, type OfficialPartATopic, type SetDraft } from "./taxonomy.ts";

/** Evaluator guidance common to every Part A set. */
export const PART_A_GUIDANCE: readonly string[] = [
  "A personal question has no correct content: never grade the opinion, the taste or the experience itself, only how it is developed and supported.",
  "Any reasoned position is valid, including a mixed one, a negative one or \"it depends\".",
  "The student may speak in general terms or leave out a personal detail and still answer fully.",
  "Both questions are answered in one continuous recording, in any order, and the two answers may be woven together.",
];

/* ------------------------------ school ------------------------------ */

const SCHOOL: SetDraft[] = [
  {
    key: "a.school.homework-load",
    levels: [4, 5],
    skills: ["opinion", "justification", "examples"],
    intro: "Today I'd like you to talk about homework.",
    questions: [
      "Do you think homework helps students learn? Explain.",
      "How would your afternoons change if you had no homework at all? Give an example.",
    ],
    expected: [
      [
        idea("q1.position", "Takes a position on whether homework helps learning", "Says it depends on the subject or on the kind of homework", "Says it helps some students and not others"),
        idea("q1.reasons", "Supports the position with at least one reason", "Supports it with a personal experience of doing homework"),
      ],
      [
        idea("q2.change", "Describes what would be different in the afternoon", "Says that little would change and explains why", "Describes both something better and something worse"),
        idea("q2.example", "Gives a concrete example of how the time would be used", "Gives an example of something that would become harder, such as preparing for a test"),
      ],
    ],
    notes: [
      "Agreeing, disagreeing and a mixed view are equally valid.",
      "The change can be good, bad or small; the question asks for it to be described and shown with an example.",
    ],
    support: {
      simpler: [
        "Is homework good for learning? Say why or why not.",
        "Imagine you have no homework. What do you do after school? Give one example.",
      ],
      ideas: ["practicing what was taught in class", "too much homework and being tired", "time for sport, friends, family or rest", "getting ready for tests without homework"],
      language: ["In my opinion, homework…", "One reason is that…", "It depends on…", "If I had no homework, I would…", "For example, last week…", "to practice", "to review", "free time"],
    },
  },
  {
    key: "a.school.favorite-subject",
    levels: [4],
    skills: ["description", "explanation"],
    intro: "Today I'd like you to talk about a school subject you enjoy.",
    questions: [
      "Which school subject do you enjoy the most? Explain why.",
      "Describe one lesson or activity in this subject that you remember well.",
    ],
    expected: [
      [
        idea("q1.subject", "Names a school subject the student enjoys", "Says no subject is a real favorite and names the one that is easiest or most useful instead"),
        idea("q1.why", "Explains what makes the subject enjoyable", "Explains it through the teacher, the classmates or the way the subject is taught"),
      ],
      [
        idea("q2.lesson", "Describes a specific lesson, activity or project in that subject", "Describes what a typical lesson looks like when no single one stands out"),
        idea("q2.detail", "Adds what happened or why it is remembered", "Adds what was learned from it"),
      ],
    ],
    notes: [
      "Any subject is a valid choice, including sport, art or a subject outside the main timetable.",
      "A typical lesson described in detail answers the question as well as one special lesson.",
    ],
    support: {
      simpler: ["What is your favorite subject at school? Why do you like it?", "Tell me about one lesson in this subject that you remember."],
      ideas: ["an interesting teacher or interesting topics", "a subject you are good at", "an experiment, a project, a trip or a game in class", "working with friends in the lesson"],
      language: ["My favorite subject is… because…", "I enjoy it because…", "I remember one lesson when…", "In that lesson we…", "interesting", "experiment", "project", "to understand"],
    },
  },
  {
    key: "a.school.learning-outside-class",
    levels: [5],
    skills: ["explanation", "comparison", "justification", "examples"],
    intro: "Today I'd like you to talk about learning outside the classroom.",
    questions: [
      "What is something useful that you have learned outside school, and how did you learn it? Explain.",
      "Is learning by doing better than learning from a teacher's explanation? Explain and give an example.",
    ],
    expected: [
      [
        idea("q1.what", "Names something useful learned outside school", "Names a skill, a piece of knowledge or a habit; any of them fits"),
        idea("q1.how", "Explains how it was learned: from a person, online, by trying, at a club or at work", "Says it was learned gradually, without one clear moment, and describes the process"),
      ],
      [
        idea("q2.position", "Takes a position on learning by doing compared with learning from an explanation", "Says each one suits different subjects or different people", "Says the best learning combines both"),
        idea("q2.example", "Supports the position with an example", "Uses the thing described in the first answer as the example"),
      ],
    ],
    notes: [
      "\"Useful\" is for the student to define; everyday skills count as much as academic ones.",
      "The comparison has no right side. Look for a position that is explained and an example that fits it.",
    ],
    support: {
      simpler: [
        "Think of something useful that you did not learn at school. What is it? How did you learn it?",
        "Which is better: learning by trying things yourself, or listening to a teacher explain? Say why and give one example.",
      ],
      ideas: ["cooking, fixing things, a sport, an instrument, a computer skill", "learning from family, friends, videos or a youth group", "practice and mistakes", "explanations that save time"],
      language: ["I learned how to… by…", "Nobody taught me; I just…", "Learning by doing is… because…", "On the other hand, a good explanation…", "For instance…", "hands-on", "trial and error", "to figure out"],
    },
  },
  {
    key: "a.school.tests-and-grades",
    levels: [5],
    skills: ["opinion", "justification", "reflection"],
    intro: "Today I'd like you to talk about tests and grades.",
    questions: [
      "Do tests and grades show what a student really knows? Explain.",
      "If you could change one thing about the way students are assessed, what would it be? Explain why.",
    ],
    expected: [
      [
        idea("q1.position", "Takes a position on whether tests and grades show real knowledge", "Says they show it in some subjects and not in others", "Says they show memory or exam skills more than understanding"),
        idea("q1.reasons", "Supports the position with a reason or an experience", "Compares two students or two kinds of tests to make the point"),
      ],
      [
        idea("q2.change", "Proposes one change to how students are assessed", "Says nothing should change and defends the present way", "Proposes adding something, such as projects or presentations, without removing tests"),
        idea("q2.why", "Explains what the change would improve", "Explains who would benefit from it"),
      ],
    ],
    notes: [
      "Either view of testing is acceptable; the strength of the answer is in the reasoning.",
      "A decision to change nothing is a full answer when it is explained.",
    ],
    support: {
      simpler: [
        "Think about a grade on a test. Does it tell us what the student knows? Say why or why not.",
        "Imagine you can change one thing about tests or grades at school. What do you change? Why?",
      ],
      ideas: ["stress and one bad day", "memorizing compared with understanding", "projects, presentations or group work as other ways to check learning", "grades as motivation"],
      language: ["I believe that grades…", "A test only shows…", "The problem with tests is that…", "If I could change one thing, I would…", "This would help students to…", "to assess", "pressure", "fair"],
    },
  },
];

/* ------------------------------ friends ------------------------------ */

const FRIENDS: SetDraft[] = [
  {
    key: "a.friends.making-friends",
    levels: [4, 5],
    skills: ["description", "explanation", "comparison", "examples"],
    intro: "Today I'd like you to talk about making new friends.",
    questions: [
      "How do people your age usually make new friends? Explain.",
      "Is it easier to make friends at school or outside school? Explain and give an example.",
    ],
    expected: [
      [
        idea("q1.ways", "Describes at least one way people the student's age make friends", "Describes how the student personally made a friend"),
        idea("q1.detail", "Explains how or why this way works", "Mentions more than one way and compares them briefly"),
      ],
      [
        idea("q2.choice", "Says whether it is easier at school or outside school", "Says it is equally easy or hard in both and explains", "Says it depends on the person"),
        idea("q2.example", "Gives an example that supports the choice", "Gives an example of a friendship that started in one of the two places"),
      ],
    ],
    notes: [
      "A general description and a personal story both answer the question.",
      "No choice is better than the other; \"it depends\" is fine when it is explained.",
    ],
    support: {
      simpler: ["How do teenagers find new friends? Explain.", "Where is it easier to make friends: at school or in other places? Say why and give one example."],
      ideas: ["sitting together in class, a sports team, a youth group, online games", "shared hobbies", "seeing people every day at school", "meeting people who chose the same activity"],
      language: ["Most people my age meet new friends…", "I met one of my friends when…", "It is easier… because…", "For example…", "to have things in common", "to get to know someone", "shy", "classmate"],
    },
  },
  {
    key: "a.friends.a-day-with-friends",
    levels: [4],
    skills: ["description", "explanation"],
    intro: "Today I'd like you to talk about a day with your friends.",
    questions: [
      "Describe a day or an afternoon that you enjoyed with your friends.",
      "Where do you usually meet your friends? Explain why you meet there.",
    ],
    expected: [
      [
        idea("q1.day", "Describes a day or an afternoon spent with friends", "Describes a usual meeting when no special day comes to mind"),
        idea("q1.detail", "Says what they did, where or with whom", "Says why it was enjoyable"),
      ],
      [
        idea("q2.place", "Names a place where the student and friends meet", "Names more than one place, or says they mostly meet online"),
        idea("q2.why", "Explains why they choose that place", "Explains what they can do there"),
      ],
    ],
    notes: ["Any kind of day counts, special or ordinary.", "An online meeting place is a valid answer."],
    support: {
      simpler: ["Tell me about a good day that you had with your friends.", "In which place do you see your friends the most? Why there?"],
      ideas: ["a birthday, a trip, a day at the beach or the mall, an evening at someone's home", "what you did, ate or played", "a place that is close, free or comfortable"],
      language: ["One day that I remember is…", "First we…, and then we…", "We had a great time because…", "We usually meet at… because…", "to hang out", "to laugh", "close to my home", "together"],
    },
  },
  {
    key: "a.friends.what-makes-a-friend",
    levels: [5],
    skills: ["opinion", "justification", "comparison", "examples"],
    intro: "Today I'd like you to talk about what makes a good friend.",
    questions: [
      "Which quality matters most to you in a friend: honesty, loyalty or a sense of humor? Explain your choice.",
      "Can two people who are very different from each other be close friends? Explain and give an example.",
    ],
    expected: [
      [
        idea("q1.choice", "Chooses one of the qualities, or names another quality that matters more", "Says two of them cannot be separated and explains"),
        idea("q1.reasons", "Explains why this quality matters most", "Explains by describing what happens when the quality is missing"),
      ],
      [
        idea("q2.position", "Takes a position on whether very different people can be close friends", "Says it depends on what kind of difference it is"),
        idea("q2.example", "Gives an example that supports the position", "Gives an example from a book, a series or people the student knows of"),
      ],
    ],
    notes: [
      "The three qualities are only suggestions; another quality is a valid choice.",
      "The example may be personal or not; either supports the position.",
    ],
    support: {
      simpler: [
        "What is the most important thing in a friend: being honest, being loyal, or being funny? Explain your choice.",
        "Can two very different people be good friends? Say why and give an example.",
      ],
      ideas: ["trust and telling the truth", "a friend who stays with you in hard times", "different hobbies, opinions or backgrounds", "learning from someone who is not like you"],
      language: ["For me, the most important quality is…", "Without…, a friendship cannot…", "Even though they are different, they…", "A good example is…", "to rely on", "to trust", "to have in common", "opposite"],
    },
  },
  {
    key: "a.friends.disagreements",
    levels: [4, 5],
    skills: ["explanation", "opinion", "examples", "reflection"],
    sensitive: true,
    intro: "Today I'd like you to talk about disagreements between friends.",
    questions: [
      "What do friends your age usually disagree about? Explain.",
      "What is a good way to solve a disagreement with a friend? Explain and give an example.",
    ],
    expected: [
      [
        idea("q1.topics", "Names things friends the student's age disagree about", "Says that friends rarely disagree and explains why"),
        idea("q1.explain", "Explains why these disagreements happen", "Describes how such a disagreement usually starts"),
      ],
      [
        idea("q2.way", "Suggests a way to solve a disagreement", "Says some disagreements are better left alone and explains"),
        idea("q2.example", "Gives an example of the way working", "Gives an invented or general example instead of a personal one"),
      ],
    ],
    notes: [
      "The question is about friends in general; the student does not have to describe their own arguments.",
      "A general or invented example is as good as a personal one.",
    ],
    support: {
      simpler: ["What do teenage friends sometimes argue about? Explain.", "How can two friends fix a problem between them? Explain and give an example."],
      ideas: ["plans that change, messages that are misunderstood, games, group work", "talking calmly and listening", "saying sorry", "giving each other time"],
      language: ["Friends sometimes argue about…", "This usually happens when…", "The best way to solve it is to…", "For example, two friends can…", "to apologize", "to misunderstand", "to stay calm", "to forgive"],
    },
  },
  {
    key: "a.friends.respect",
    levels: [5],
    skills: ["explanation", "examples", "opinion", "justification"],
    intro: "Today I'd like you to talk about respect.",
    questions: [
      "How do people show respect to each other in everyday life? Explain and give two examples.",
      "Does a person have to earn respect, or does everyone deserve it from the start? Explain your opinion.",
    ],
    expected: [
      [
        idea("q1.ways", "Describes ways people show respect in everyday life", "Describes what a lack of respect looks like and what should happen instead"),
        idea("q1.examples", "Gives two examples: at school, at home, among friends, online or in public", "Gives one detailed example and a second briefly"),
      ],
      [
        idea("q2.position", "Takes a position on whether respect is earned or owed to everyone", "Says basic respect is owed to everyone and deeper respect is earned", "Says it depends on the situation and explains"),
        idea("q2.reasons", "Supports the position with reasons", "Supports it with an example of respect being given, earned or lost"),
      ],
    ],
    notes: [
      "Respect looks different in different homes and communities; any everyday example is valid.",
      "Neither side is the right one. A position that separates two kinds of respect is a full answer.",
    ],
    support: {
      simpler: [
        "What do people do to show respect to others? Give two examples.",
        "Must a person do something to get respect, or should everyone get respect from the start? Say what you think and why.",
      ],
      ideas: ["listening without interrupting", "polite words and being on time", "respect between students and teachers, or between friends", "respect that grows when you know a person"],
      language: ["People show respect when they…", "For example, at school…", "In my opinion, everyone deserves…", "Respect has to be earned because…", "to treat someone well", "polite", "to interrupt", "to deserve"],
    },
  },
  {
    key: "a.friends.respect-at-school",
    levels: [4],
    skills: ["description", "examples"],
    intro: "Today I'd like you to talk about respect at school.",
    questions: [
      "How do students and teachers show respect to each other at your school? Give two examples.",
      "Tell me about a time when someone was kind or polite to you. How did you feel?",
    ],
    expected: [
      [
        idea("q1.ways", "Describes how students and teachers show respect to each other", "Describes respect between students only", "Says respect is sometimes missing and describes what it should look like"),
        idea("q1.examples", "Gives two examples", "Gives one detailed example and a second briefly"),
      ],
      [
        idea("q2.time", "Describes a time someone was kind or polite to them", "Describes a time they were kind or polite to someone else", "Describes a kind act they saw"),
        idea("q2.feeling", "Says how it felt", "Says what it made them do afterwards"),
      ],
    ],
    notes: [
      "The school does not have to be praised; a critical answer with examples is a full answer.",
      "A small, everyday moment is a full answer.",
    ],
    support: {
      simpler: [
        "What do students and teachers do to be polite and nice to each other at school? Give two examples.",
        "Tell me about a time when a person was nice to you. How did you feel?",
      ],
      ideas: ["saying hello and thank you", "listening when someone speaks", "helping a new student", "a friend, a teacher, a driver or a stranger who was kind"],
      language: ["At my school, students show respect by…", "Teachers show respect when they…", "One day, someone…", "It made me feel…", "polite", "kind", "to listen", "to thank"],
    },
  },
];

/* ------------------------------ family ------------------------------ */

const FAMILY: SetDraft[] = [
  {
    key: "a.family.helping-at-home",
    levels: [4, 5],
    skills: ["description", "opinion", "justification", "examples"],
    intro: "Today I'd like you to talk about helping at home.",
    questions: [
      "Which jobs around the house do you usually help with? Explain.",
      "Should teenagers be responsible for some of the work at home? Explain and give an example.",
    ],
    expected: [
      [
        idea("q1.jobs", "Names jobs around the house the student helps with", "Says they rarely help and explains why", "Describes in general terms who usually does what at home"),
        idea("q1.explain", "Explains when, how or why they do these jobs", "Says which job they like or dislike and why"),
      ],
      [
        idea("q2.position", "Takes a position on whether teenagers should have responsibilities at home", "Says it depends on age or on how busy the teenager is"),
        idea("q2.example", "Supports the position with an example", "Gives an example of a responsibility that fits a teenager"),
      ],
    ],
    notes: ["Helping a lot, a little or not at all are all acceptable answers when explained.", "Either position is valid."],
    support: {
      simpler: ["What do you do to help at home? Explain.", "Should teenagers do some of the work at home? Say why and give an example."],
      ideas: ["washing dishes, cleaning a room, cooking, shopping, looking after a pet", "learning to be independent", "school and homework taking time", "sharing the work fairly"],
      language: ["At home I usually…", "I don't mind… but I don't like…", "I think teenagers should… because…", "For example, a teenager can…", "to wash the dishes", "to tidy up", "responsibility", "fair"],
    },
  },
  {
    key: "a.family.food-and-cooking",
    levels: [4],
    skills: ["description", "explanation"],
    intro: "Today I'd like you to talk about food.",
    questions: ["Describe a meal or a dish that you really enjoy.", "Do you like to cook or to help in the kitchen? Explain."],
    expected: [
      [
        idea("q1.dish", "Names a meal or a dish the student enjoys", "Describes a kind of food rather than one dish"),
        idea("q1.describe", "Describes it: what is in it, how it tastes or when it is eaten", "Says who makes it or where it is eaten"),
      ],
      [
        idea("q2.answer", "Says whether they like to cook or to help in the kitchen", "Says they prefer eating to cooking and explains"),
        idea("q2.explain", "Explains why, or describes what they do in the kitchen", "Describes something they once made or would like to learn to make"),
      ],
    ],
    notes: ["Any food is a valid choice.", "Liking and not liking to cook are equally valid."],
    support: {
      simpler: ["What food do you love? Tell me about it.", "Do you sometimes cook or help to make food at home? Do you enjoy it? Say why."],
      ideas: ["what is in the dish and how it tastes", "when you eat it: a weekday, a weekend, a special day", "something simple you can make yourself", "cooking as fun or as hard work"],
      language: ["My favorite dish is…", "It is made of…", "It tastes…", "I like to help with…", "I have never cooked, but…", "delicious", "spicy", "recipe"],
    },
  },
  {
    key: "a.family.special-days",
    levels: [5],
    skills: ["description", "explanation", "comparison", "opinion"],
    intro: "Today I'd like you to talk about special days and traditions.",
    questions: [
      "Describe a holiday or a special day that you look forward to every year, and explain what makes it special.",
      "Are traditions as important to young people today as they were to their grandparents? Explain.",
    ],
    expected: [
      [
        idea("q1.day", "Names a holiday or a special day the student looks forward to", "Names a personal occasion, such as a birthday or the last day of school"),
        idea("q1.special", "Explains what makes it special: what people do, eat or feel", "Describes one year's celebration as an illustration"),
      ],
      [
        idea("q2.position", "Takes a position on whether traditions matter to young people as much as to their grandparents", "Says some traditions matter more and others less", "Says young people keep traditions in new ways"),
        idea("q2.reasons", "Supports the position with a reason or an example", "Compares the two generations on one specific tradition"),
      ],
    ],
    notes: [
      "Any day the student chooses is valid, religious or not, public or private. Never comment on the choice itself.",
      "The comparison between generations has no correct answer.",
    ],
    guidance: ["Holidays and customs differ between communities. No tradition is the expected one."],
    support: {
      simpler: [
        "Tell me about a holiday or a special day that you wait for every year. Why is it special?",
        "Think about young people today and about their grandparents. Who cares more about traditions? Explain.",
      ],
      ideas: ["special food, clothes, songs or places", "people you meet on that day", "traditions that are changing", "why people keep customs"],
      language: ["Every year I look forward to…", "On this day we usually…", "What makes it special is…", "Compared with my grandparents' generation…", "to celebrate", "custom", "generation", "to keep a tradition"],
    },
  },
  {
    key: "a.family.time-with-family",
    levels: [4],
    skills: ["description", "examples", "opinion", "explanation"],
    sensitive: true,
    intro: "Today I'd like you to talk about spending time with your family.",
    questions: [
      "What do you like to do together with people in your family? Give an example.",
      "Is it important for a family to spend time together? Explain.",
    ],
    expected: [
      [
        idea("q1.activity", "Names something the student likes to do with people in the family", "Names something done with one family member only", "Says they spend little time together and describes what they do when they can"),
        idea("q1.example", "Gives an example of a time they did it", "Describes what usually happens"),
      ],
      [
        idea("q2.position", "Says whether spending time together is important for a family", "Says it depends on the family or on how the time is spent"),
        idea("q2.reason", "Gives a reason", "Explains through an example"),
      ],
    ],
    notes: ["\"Family\" is whoever the student means by it. No detail about the family is required.", "Either view is valid."],
    support: {
      simpler: ["What do you like to do with your family? Give one example.", "Is it important for a family to do things together? Say why."],
      ideas: ["a meal, a trip, a movie, a game, a walk", "weekends and holidays", "talking and knowing each other better", "everyone being busy"],
      language: ["With my family I like to…", "For example, last weekend we…", "I think it is important because…", "It is not always easy because…", "together", "to share", "busy", "to enjoy"],
    },
  },
  {
    key: "a.family.food-choices",
    levels: [4, 5],
    skills: ["explanation", "opinion", "justification", "examples"],
    intro: "Today I'd like you to talk about fast food and cooking.",
    questions: [
      "Fast food is popular with many young people. Why do you think this is so? Explain.",
      "Should schools teach every student how to cook? Explain and give an example.",
    ],
    expected: [
      [
        idea("q1.reasons", "Gives reasons fast food is popular with young people: price, taste, speed, friends or advertising", "Says it is less popular among the people they know and explains what young people choose instead"),
        idea("q1.explain", "Explains or illustrates at least one reason", "Compares it with food made at home"),
      ],
      [
        idea("q2.position", "Takes a position on teaching cooking at school", "Says it should be offered but not required", "Says it belongs at home, not at school, and explains"),
        idea("q2.example", "Supports the position with an example", "Gives an example of a dish or a skill worth teaching"),
      ],
    ],
    notes: ["The question is about young people in general. Never comment on what the student eats.", "Any position is valid."],
    support: {
      simpler: ["Many young people like fast food. Why? Explain.", "Should all students learn to cook at school? Say what you think and give an example."],
      ideas: ["cheap, quick and tasty", "eating out with friends", "a skill for life after school", "not enough hours in the school day"],
      language: ["Fast food is popular because…", "Another reason is that…", "In my opinion, schools should…", "For example, students could learn to…", "convenient", "homemade", "to prepare a meal", "ingredient"],
    },
  },
  {
    key: "a.family.a-celebration",
    levels: [4],
    skills: ["description", "examples"],
    intro: "Today I'd like you to talk about a celebration.",
    questions: [
      "Describe a celebration that you enjoyed, such as a birthday, a holiday or a family event.",
      "What food, music or activities made it special? Give two examples.",
    ],
    expected: [
      [
        idea("q1.celebration", "Describes a celebration they enjoyed", "Describes a celebration at school, in the neighborhood or in a youth group", "Describes a small occasion, such as a meal for someone's good news"),
        idea("q1.detail", "Says when it was, where, or who was there", "Says why they enjoyed it"),
      ],
      [
        idea("q2.special", "Says what made it special: food, music, activities or something else", "Says the people made it special more than anything else"),
        idea("q2.examples", "Gives two examples", "Gives one detailed example and a second briefly"),
      ],
    ],
    notes: [
      "Any celebration is valid, religious or not, large or small. Never comment on the choice itself.",
      "Two examples are asked for; food, music and activities are only suggestions.",
    ],
    guidance: ["Holidays and customs differ between communities. No tradition is the expected one."],
    support: {
      simpler: ["Tell me about a party, a holiday or another happy day that you liked.", "What was special on that day: the food, the music, the games? Give two examples."],
      ideas: ["a birthday, a holiday, a wedding, the end of the school year", "who came and where it was", "a special dish or a cake", "songs, dancing, games or presents"],
      language: ["A celebration that I enjoyed was…", "It took place at…", "We ate… and we listened to…", "The best moment was when…", "to celebrate", "guest", "present", "delicious"],
    },
  },
];

/* ----------------------------- free time ----------------------------- */

const FREE_TIME: SetDraft[] = [
  {
    key: "a.free-time.weekends",
    levels: [4, 5],
    skills: ["description", "comparison", "examples", "explanation"],
    intro: "Today I'd like you to talk about your weekends.",
    questions: [
      "What does a typical weekend look like for you? Describe it.",
      "Do you prefer a busy weekend or a quiet one? Explain and give an example.",
    ],
    expected: [
      [
        idea("q1.weekend", "Describes what a typical weekend includes", "Says weekends are never the same and describes a recent one"),
        idea("q1.detail", "Adds details such as when, where or with whom", "Describes how the weekend differs from school days"),
      ],
      [
        idea("q2.preference", "States a preference for a busy weekend or a quiet one", "Says they like a mix, or that it depends on the week"),
        idea("q2.example", "Gives an example that shows why", "Describes a weekend of the preferred kind"),
      ],
    ],
    notes: ["An ordinary weekend described in detail is a full answer.", "Both preferences, or a mixed one, are valid."],
    support: {
      simpler: [
        "What do you usually do on the weekend? Tell me about it.",
        "Which do you like more: a weekend with a lot to do, or a quiet weekend? Say why and give an example.",
      ],
      ideas: ["sleeping late, family meals, friends, sport, a job, homework", "plans compared with free time", "resting before a new week", "getting bored at home"],
      language: ["On a typical weekend I…", "In the morning… and later…", "I prefer… because…", "For example, last weekend…", "to relax", "to sleep late", "plans", "boring"],
    },
  },
  {
    key: "a.free-time.something-for-fun",
    levels: [4],
    skills: ["description", "explanation"],
    intro: "Today I'd like you to talk about something you do for fun.",
    questions: ["Describe an activity that you do for fun in your free time.", "How did you start doing it? Explain what you like about it."],
    expected: [
      [
        idea("q1.activity", "Names an activity done for fun", "Names something the student used to do, or would like to start"),
        idea("q1.describe", "Describes it: what is done, where, how often or with whom", "Describes what a person needs in order to do it"),
      ],
      [
        idea("q2.start", "Says how they started", "Says they do not remember and tells how long they have done it"),
        idea("q2.like", "Explains what they like about it", "Explains how it makes them feel"),
      ],
    ],
    notes: [
      "Any activity counts, an unusual one or a very ordinary one.",
      "Two things are asked here: how it started and what is enjoyable about it. Both belong to this question.",
    ],
    support: {
      simpler: ["What do you like to do for fun when you have free time? Tell me about it.", "When and how did you begin? What is fun about it?"],
      ideas: ["sport, music, drawing, cooking, games, reading, building things", "a friend or a relative who showed you", "relaxing or feeling proud", "getting better with practice"],
      language: ["In my free time I like to…", "I do it… times a week.", "I started when…", "What I like most about it is…", "to relax", "to improve", "to enjoy", "talent"],
    },
  },
  {
    key: "a.free-time.learning-a-new-skill",
    levels: [5],
    skills: ["future_planning", "justification", "comparison", "explanation"],
    intro: "Today I'd like you to talk about learning a new skill.",
    questions: [
      "If you had a free year to learn one new skill, what would you choose? Explain why.",
      "What is the best way to become good at something new: taking lessons, practicing alone or learning with friends? Explain.",
    ],
    expected: [
      [
        idea("q1.skill", "Chooses a skill to learn", "Chooses to improve a skill they already have instead of a new one"),
        idea("q1.why", "Explains the choice: interest, usefulness or a goal", "Explains what they would do with the skill afterwards"),
      ],
      [
        idea("q2.way", "Says which way of learning they think is best", "Says the best way depends on the skill", "Suggests a way that is not on the list, such as online videos"),
        idea("q2.reasons", "Explains why, setting it against at least one other way", "Explains through their own experience of learning something"),
      ],
    ],
    notes: [
      "A hypothetical question: any skill is acceptable, practical or not.",
      "The three ways are suggestions. The answer is stronger when it sets the chosen way against another one.",
    ],
    support: {
      simpler: [
        "Imagine you have one free year to learn one new thing. What do you choose? Why?",
        "What is the best way to learn something new: lessons with a teacher, practicing alone, or learning with friends? Explain.",
      ],
      ideas: ["an instrument, a language, coding, cooking, a sport, driving", "a skill for a future job or for fun", "a teacher who corrects mistakes", "learning at your own speed"],
      language: ["If I had a free year, I would learn…", "I have always wanted to…", "The best way to learn is… because…", "Compared with…, …", "to master", "progress", "motivation", "to give up"],
    },
  },
  {
    key: "a.free-time.games",
    levels: [4],
    skills: ["description", "opinion", "explanation"],
    intro: "Today I'd like you to talk about games.",
    questions: [
      "What kind of games do you like: computer games, board games or outdoor games? Explain.",
      "Tell me about a game that you played recently and who you played it with.",
    ],
    expected: [
      [
        idea("q1.kind", "Says which kind of games they like", "Says they do not like games much and explains what they prefer instead", "Names a kind of game that is not on the list"),
        idea("q1.explain", "Explains why they like it", "Explains when or with whom they play"),
      ],
      [
        idea("q2.game", "Names or describes a game played recently", "Describes a game played a long time ago when none was played recently"),
        idea("q2.with", "Says who they played with or how the game went", "Says they played alone"),
      ],
    ],
    notes: [
      "Not liking games is a valid answer when it is explained.",
      "\"Recently\" is flexible; any game the student can describe will do.",
    ],
    support: {
      simpler: ["What games do you like: computer games, board games, or games outside? Say why.", "Tell me about a game you played not long ago. Who did you play with?"],
      ideas: ["playing to win or playing to relax", "games with friends or family", "the rules of the game in a few words", "what happened in the game"],
      language: ["I like… games because…", "I am not really into games, but…", "Last week I played…", "We played… and in the end…", "to win", "to lose", "team", "level"],
    },
  },
  {
    key: "a.free-time.games-and-learning",
    levels: [4, 5],
    skills: ["explanation", "examples", "opinion", "justification"],
    intro: "Today I'd like you to talk about what people learn from games.",
    questions: [
      "What can people learn from playing games, on a screen or off it? Explain and give an example.",
      "Some people say that games are a waste of time. Do you agree? Explain your opinion.",
    ],
    expected: [
      [
        idea("q1.learn", "Names something people learn from games: thinking ahead, working with others, losing well or a language", "Says most games teach little and explains what they give instead"),
        idea("q1.example", "Gives an example of a game and what it teaches", "Uses their own experience of a game"),
      ],
      [
        idea("q2.position", "Agrees or disagrees that games are a waste of time", "Says it depends on the game or on how many hours are spent"),
        idea("q2.reasons", "Supports the position with reasons", "Describes where the line is between enough and too much"),
      ],
    ],
    notes: ["Any kind of game counts: sport, cards, board games, video games.", "Either position is valid. Do not judge how much the student plays."],
    support: {
      simpler: ["What do people learn when they play games? Give an example.", "Are games a waste of time? Say what you think and why."],
      ideas: ["planning, quick thinking and teamwork", "English from online games", "rest and fun after school", "hours that pass without noticing"],
      language: ["Games can teach players to…", "For example, in… you have to…", "I don't agree that… because…", "It becomes a problem when…", "strategy", "to cooperate", "waste of time", "balance"],
    },
  },
];

/* ---------------------------- technology ---------------------------- */

const TECHNOLOGY: SetDraft[] = [
  {
    key: "a.technology.your-phone",
    levels: [4, 5],
    skills: ["description", "opinion", "justification", "examples"],
    intro: "Today I'd like you to talk about your phone.",
    questions: ["What do you use your phone for the most? Explain.", "Should phones be allowed in the classroom? Explain and give an example."],
    expected: [
      [
        idea("q1.uses", "Says what they use the phone for most", "Says they use it little, or have no phone, and explains what they do instead"),
        idea("q1.explain", "Explains why, or gives detail about that use", "Describes a typical moment of using it"),
      ],
      [
        idea("q2.position", "Takes a position on phones in the classroom", "Says phones should be allowed only for certain uses or at certain times"),
        idea("q2.example", "Supports the position with an example", "Describes what happens at their own school"),
      ],
    ],
    notes: ["Not owning or hardly using a phone is a valid starting point.", "Any position is valid, including a conditional one."],
    support: {
      simpler: ["What do you do most on your phone? Explain.", "Should students be allowed to use phones in class? Say why and give an example."],
      ideas: ["messages, music, videos, games, photos, schoolwork", "staying in touch with friends and family", "phones as a tool for learning", "phones that take attention away from the lesson"],
      language: ["I mostly use my phone to…", "I spend a lot of time on…", "In my opinion, phones in class…", "For example, students could…", "to text", "to scroll", "distraction", "useful"],
    },
  },
  {
    key: "a.technology.apps-and-websites",
    levels: [4],
    skills: ["description", "explanation", "examples"],
    intro: "Today I'd like you to talk about apps and websites.",
    questions: ["Describe an app or a website that you use often.", "How does it help you in your daily life? Give two examples."],
    expected: [
      [
        idea("q1.app", "Names an app or a website they use often", "Names a kind of app when they prefer not to name one"),
        idea("q1.describe", "Describes what it is for or how it is used", "Says when and how often they use it"),
      ],
      [
        idea("q2.help", "Explains how it helps in daily life", "Says it is more fun than helpful and explains"),
        idea("q2.examples", "Gives two examples of using it", "Gives one detailed example and one brief one"),
      ],
    ],
    notes: [
      "Any app or website is a valid choice.",
      "Two examples are asked for. Giving fewer does not leave the question unanswered; how fully it is developed is for Topic Development.",
    ],
    support: {
      simpler: ["Tell me about an app or a website that you use a lot.", "How does it help you every day? Give two examples."],
      ideas: ["an app for music, maps, messages, studying, sport or shopping", "saving time", "learning something new", "staying in touch"],
      language: ["An app that I use every day is…", "You can use it to…", "It helps me to…", "For example, when I…", "to download", "to search", "to save time", "easy to use"],
    },
  },
  {
    key: "a.technology.social-media",
    levels: [5],
    skills: ["opinion", "comparison", "justification", "examples"],
    intro: "Today I'd like you to talk about social media.",
    questions: [
      "What are the good and the bad sides of social media for teenagers? Explain.",
      "Do people show their real lives on social media? Explain and give an example.",
    ],
    expected: [
      [
        idea("q1.good", "Describes at least one good side of social media for teenagers", "Says the good sides are few and explains why"),
        idea("q1.bad", "Describes at least one bad side", "Argues that one side clearly outweighs the other while still naming both"),
      ],
      [
        idea("q2.position", "Takes a position on whether people show their real lives online", "Says some people do and others do not, and explains the difference"),
        idea("q2.example", "Gives an example that supports the position", "Gives a general example without naming anyone"),
      ],
    ],
    notes: ["Both sides are asked for. An answer that weighs them is stronger than a list.", "No real person has to be named in the example."],
    support: {
      simpler: [
        "What is good about social media for teenagers? What is bad about it? Explain.",
        "Is what people post on social media the same as their real life? Say what you think and give an example.",
      ],
      ideas: ["staying in touch and finding people with the same interests", "comparing yourself with others", "time that disappears", "photos that show only the best moments"],
      language: ["On the one hand…", "On the other hand…", "One advantage is that…", "People tend to post only…", "In reality…", "to compare", "to share", "influence"],
    },
  },
  {
    key: "a.technology.technology-and-studying",
    levels: [5],
    skills: ["explanation", "opinion", "justification", "examples"],
    intro: "Today I'd like you to talk about technology and studying.",
    questions: [
      "How can technology, such as apps or AI tools, help students learn? Explain and give an example.",
      "Is there a danger in depending on technology too much? Explain.",
    ],
    expected: [
      [
        idea("q1.how", "Explains how technology can help students learn", "Says it helps only when it is used in a certain way"),
        idea("q1.example", "Gives an example of a tool or a situation", "Describes how they use such a tool themselves"),
      ],
      [
        idea("q2.position", "Takes a position on the danger of depending on technology too much", "Says the danger is real for some uses only"),
        idea("q2.reasons", "Explains the position with a reason or an example", "Suggests how the danger can be avoided"),
      ],
    ],
    notes: ["Any tool counts as an example, simple or advanced.", "Seeing a danger and seeing none are both valid positions."],
    support: {
      simpler: [
        "How can apps or AI tools help students learn? Explain and give one example.",
        "Is it dangerous to use technology too much for studying? Say why or why not.",
      ],
      ideas: ["explanations and practice at any hour", "translation and checking mistakes", "thinking less for yourself", "not knowing if information is correct"],
      language: ["Technology can help students by…", "For example, I use… to…", "The danger is that students might…", "To avoid this, students should…", "to rely on", "tool", "to check", "independent"],
    },
  },
  {
    key: "a.technology.advertising",
    levels: [4, 5],
    skills: ["description", "explanation", "opinion", "examples"],
    intro: "Today I'd like you to talk about advertising.",
    questions: [
      "Describe an advertisement that you remember and explain why it stayed in your mind.",
      "Do advertisements change what young people want to buy? Explain and give an example.",
    ],
    expected: [
      [
        idea("q1.ad", "Describes an advertisement they remember", "Describes a kind of advertisement, or where they usually see advertisements, when none comes to mind"),
        idea("q1.why", "Explains why it stayed in their mind: humor, music, a person in it, or how often it appeared", "Says they disliked it and explains why they still remember it"),
      ],
      [
        idea("q2.position", "Takes a position on whether advertisements change what young people want to buy", "Says friends or people they follow online influence them more than advertisements do", "Says it works on some people and not on others"),
        idea("q2.example", "Supports the position with an example", "Gives an example of an advertisement that did not work on them"),
      ],
    ],
    notes: [
      "Any advertisement counts: on a screen, in the street, online or on the radio. Liking it is not required.",
      "The question is about young people in general. The student does not have to say what they buy themselves.",
    ],
    support: {
      simpler: ["Tell me about an ad that you remember. Why do you remember it?", "Do ads make young people want to buy things? Say what you think and give an example."],
      ideas: ["a funny ad, a song that stays in your head, a famous person in an ad", "ads on social media and in videos", "wanting something because everyone has it", "skipping ads or not believing them"],
      language: ["An ad that I remember is…", "It caught my attention because…", "In my opinion, ads…", "For example, after seeing an ad for…", "to advertise", "brand", "to convince", "to skip"],
    },
  },
];

/* ----------------------------- community ----------------------------- */

const COMMUNITY: SetDraft[] = [
  {
    key: "a.community.helping-others",
    levels: [4, 5],
    skills: ["description", "explanation", "reflection", "opinion"],
    intro: "Today I'd like you to talk about helping other people.",
    questions: [
      "Describe a time when you helped someone, or when someone helped you.",
      "Why do you think people choose to help others without being paid? Explain.",
    ],
    expected: [
      [
        idea("q1.time", "Describes a time of helping someone or being helped", "Describes help the student saw someone else give"),
        idea("q1.detail", "Says what happened and how it ended", "Says how it felt"),
      ],
      [
        idea("q2.reasons", "Gives at least one reason people help without being paid", "Says people have different reasons and names two"),
        idea("q2.explain", "Explains the reason or shows it with an example", "Connects it to the story told in the first answer"),
      ],
    ],
    notes: [
      "Helping and being helped both answer the question; so does a small, everyday act.",
      "This asks for the student's view of why people help. Any reason that is explained is valid.",
    ],
    support: {
      simpler: ["Tell me about a time when you helped someone, or someone helped you.", "Why do people help others for free? Explain."],
      ideas: ["helping a classmate, a neighbor, a younger child or an older person", "feeling good and feeling useful", "wanting others to help you one day", "being part of a community"],
      language: ["I remember a time when…", "I helped… by…", "It made me feel…", "I think people help because…", "to volunteer", "to support", "grateful", "kind"],
    },
  },
  {
    key: "a.community.a-meeting-place",
    levels: [4],
    skills: ["description", "explanation"],
    intro: "Today I'd like you to talk about a place where people in your area meet.",
    questions: [
      "Describe a place in your town or village where people like to meet, such as a park or a community center.",
      "What do people do there? Explain why it is good for the area.",
    ],
    expected: [
      [
        idea("q1.place", "Names or describes a place where people meet", "Describes a place in a nearby town when there is none where they live"),
        idea("q1.describe", "Describes what it looks like or where it is", "Says who comes there and when"),
      ],
      [
        idea("q2.do", "Says what people do there", "Describes what they themselves do there"),
        idea("q2.good", "Explains why the place is good for the area", "Says what is missing there and how it could be better"),
      ],
    ],
    notes: [
      "Any place counts: a park, a square, a sports field, a mall, a cafe, a community center.",
      "Two things are asked: what people do there and why it is good for the area.",
    ],
    support: {
      simpler: ["Tell me about a place near your home where people like to meet.", "What do people do in this place? Why is it good for your town or village?"],
      ideas: ["a park, a playground, a sports field, a square, a community center", "children, teenagers, families and older people", "a place that is free and open to everyone", "events and activities"],
      language: ["In my town there is…", "It is near…", "People go there to…", "It is good for the area because…", "to meet", "to spend time", "crowded", "safe"],
    },
  },
  {
    key: "a.community.improving-your-area",
    levels: [5],
    skills: ["future_planning", "justification", "explanation", "examples"],
    intro: "Today I'd like you to talk about improving the place where you live.",
    questions: [
      "If you could change one thing in your town or neighborhood, what would it be? Explain why.",
      "What can young people do themselves to help make this change happen? Give an example.",
    ],
    expected: [
      [
        idea("q1.change", "Names one thing to change in the town or neighborhood", "Says they would add something that is missing"),
        idea("q1.why", "Explains why this change is needed", "Explains who would benefit"),
      ],
      [
        idea("q2.action", "Suggests something young people can do themselves", "Says young people can do little alone and explains what they would need"),
        idea("q2.example", "Gives an example of the action", "Describes something young people already did where they live"),
      ],
    ],
    notes: [
      "Any change is a valid choice, large or small.",
      "The second question is about young people's own part. An answer that only names what adults should do has not reached it.",
    ],
    support: {
      simpler: [
        "Imagine you can change one thing in your town or neighborhood. What do you change? Why?",
        "What can teenagers do to help this change happen? Give an example.",
      ],
      ideas: ["more places for teenagers, cleaner streets, better buses, more trees and shade", "who has the problem today", "a petition, a clean-up day, a project at school", "talking to people who make decisions"],
      language: ["If I could change one thing, I would…", "The problem today is that…", "This would help… because…", "Young people could…", "to improve", "to organize", "to take part", "neighborhood"],
    },
  },
  {
    key: "a.community.groups-and-clubs",
    levels: [4, 5],
    skills: ["description", "opinion", "justification", "examples"],
    intro: "Today I'd like you to talk about groups and clubs for teenagers.",
    questions: [
      "What groups, clubs or activities are there for teenagers where you live? Describe one of them.",
      "Is it important for teenagers to belong to a group like this? Explain and give an example.",
    ],
    expected: [
      [
        idea("q1.groups", "Says what groups, clubs or activities exist for teenagers nearby", "Says there are few or none and describes what teenagers do instead"),
        idea("q1.one", "Describes one of them: what is done there and who comes", "Describes one the student would like to have"),
      ],
      [
        idea("q2.position", "Takes a position on whether belonging to such a group is important", "Says it suits some teenagers and not others"),
        idea("q2.example", "Supports the position with an example", "Uses their own experience in a group, or their choice not to join one"),
      ],
    ],
    notes: [
      "A place with no activities is a valid starting point for the answer.",
      "Belonging and not belonging to a group are both acceptable choices; do not judge them.",
    ],
    support: {
      simpler: [
        "What groups or clubs can teenagers join where you live? Tell me about one.",
        "Is it important for teenagers to be part of a group like this? Say why and give an example.",
      ],
      ideas: ["a sports team, a youth group, a music or art class, a volunteering group", "meeting new people", "learning to work with others", "not having enough free time"],
      language: ["Where I live, teenagers can join…", "In this group, people…", "I think it is important because…", "For example, a friend of mine…", "to join", "to belong", "member", "activity"],
    },
  },
];

/* ------------------------------ future ------------------------------ */

const FUTURE: SetDraft[] = [
  {
    key: "a.future.a-future-goal",
    levels: [4, 5],
    skills: ["future_planning", "explanation", "examples"],
    intro: "Today I'd like you to talk about your plans for the future.",
    questions: [
      "What is one goal that you have for the future? Explain why it matters to you.",
      "What can you do now to get closer to it? Give an example.",
    ],
    expected: [
      [
        idea("q1.goal", "Names something they hope to do or to achieve in the future", "Says they have not decided and describes the options they are thinking about", "Describes a plan that others expect of them and how they feel about it"),
        idea("q1.why", "Explains why it matters to them", "Explains what they hope to get from it"),
      ],
      [
        idea("q2.step", "Says what can be done now to get closer to it", "Says it is too early to act and explains why"),
        idea("q2.example", "Gives an example of a step", "Describes something they already do"),
      ],
    ],
    notes: ["Any goal is valid, large or small, and so is not knowing yet. Never judge the goal.", "A step can be small and practical."],
    guidance: ["Students come from different communities with different paths after school. No path is the expected one."],
    support: {
      simpler: ["What is one thing you want to do in the future? Why is it important to you?", "What can you do today to make it happen? Give an example."],
      ideas: ["a subject to study, a job, a place to see, a skill to learn", "not being sure yet and how to decide", "improving a language or a skill", "talking to people who already do it"],
      language: ["One goal I have is to…", "I haven't decided yet, but…", "It matters to me because…", "To get closer to it, I can…", "For example, I have already started to…", "goal", "to plan", "experience"],
    },
  },
  {
    key: "a.future.a-job-i-would-like",
    levels: [4],
    skills: ["description", "explanation", "examples", "future_planning"],
    intro: "Today I'd like you to talk about a job you would like to have.",
    questions: [
      "What job would you like to have one day? Explain why.",
      "What does a person need to be good at in order to do this job? Give two examples.",
    ],
    expected: [
      [
        idea("q1.job", "Names a job they would like to have", "Names a field or a kind of work instead of one job", "Says they do not know and describes the kind of work they would enjoy"),
        idea("q1.why", "Explains why", "Explains how they came to think of this job"),
      ],
      [
        idea("q2.needs", "Says what a person needs to know or be good at for this job", "Says what kind of person suits it"),
        idea("q2.examples", "Gives two examples of such skills or qualities", "Gives one example with detail and a second briefly"),
      ],
    ],
    notes: ["Any job is a valid choice.", "Two examples are asked for; skills, knowledge and personal qualities all count."],
    support: {
      simpler: ["What job do you want to have when you are older? Why?", "What must a person be good at to do this job? Give two examples."],
      ideas: ["working with people, with animals, with computers, with your hands", "helping others or creating things", "patience, creativity, being good with numbers", "years of study or training"],
      language: ["One day I would like to be…", "I want this job because…", "To do this job, you need to…", "You also have to be…", "patient", "creative", "to train", "salary"],
    },
  },
  {
    key: "a.future.choosing-a-career",
    levels: [5],
    skills: ["comparison", "opinion", "justification", "future_planning", "examples"],
    intro: "Today I'd like you to talk about choosing a career.",
    questions: [
      "What is more important when choosing a job: a good salary or work that you enjoy? Explain.",
      "How will the world of work be different when you are an adult? Explain and give an example.",
    ],
    expected: [
      [
        idea("q1.choice", "Chooses between a good salary and enjoyable work", "Says both are needed and explains the balance", "Names something else that matters more, such as free time"),
        idea("q1.reasons", "Explains the choice with reasons", "Explains through the example of a person they know of"),
      ],
      [
        idea("q2.change", "Describes at least one way work will be different in the future", "Says the important things about work will stay the same and explains"),
        idea("q2.example", "Gives an example: a job, a technology or a way of working", "Gives an example of a job that may disappear or appear"),
      ],
    ],
    notes: ["Neither choice is the better one.", "A prediction cannot be wrong here; look for one that is explained and illustrated."],
    support: {
      simpler: [
        "What is more important in a job: good money, or work that you like? Explain.",
        "Think about jobs in twenty years. What will be different from today? Explain and give an example.",
      ],
      ideas: ["money for a home and a family", "many hours of your life spent at work", "working from home", "jobs that computers and robots will do"],
      language: ["For me, … matters more because…", "Money is important, but…", "In the future, people will probably…", "For example, jobs like…", "career", "to earn", "satisfaction", "to replace"],
    },
  },
  {
    key: "a.future.teenagers-and-work",
    levels: [5],
    skills: ["explanation", "opinion", "justification", "examples"],
    intro: "Today I'd like you to talk about teenagers who work.",
    questions: [
      "What can a teenager learn from having a part-time job? Explain and give an example.",
      "Can working during the school year hurt a student's studies? Explain your opinion.",
    ],
    expected: [
      [
        idea("q1.learn", "Says what a teenager can learn from a part-time job", "Says a job teaches little that school does not and explains"),
        idea("q1.example", "Gives an example of a job and what it teaches", "Uses their own work experience or that of someone they know"),
      ],
      [
        idea("q2.position", "Takes a position on whether work during the school year can hurt studies", "Says it depends on the number of hours or the kind of job"),
        idea("q2.reasons", "Explains the position", "Describes how a student could do both"),
      ],
    ],
    notes: ["The student does not need to have worked; a general answer is complete.", "Any position is valid."],
    support: {
      simpler: [
        "Some teenagers work a few hours a week. What do they learn from it? Give an example.",
        "Can a job make it harder to study during the school year? Give your opinion.",
      ],
      ideas: ["being on time and working with people", "understanding the value of money", "less time for homework and sleep", "a few hours a week compared with every evening"],
      language: ["A part-time job teaches teenagers to…", "For example, someone who works in…", "In my opinion, working during the school year…", "It depends on…", "responsible", "to manage time", "tired", "experience"],
    },
  },
];

/* ------------------------------ health ------------------------------ */

const HEALTH: SetDraft[] = [
  {
    key: "a.health.sport-in-your-week",
    levels: [4, 5],
    skills: ["description", "explanation", "opinion", "examples"],
    intro: "Today I'd like you to talk about sport and exercise.",
    questions: [
      "What place does sport or exercise have in your week? Explain.",
      "Do schools do enough to keep students active? Explain and give an example.",
    ],
    expected: [
      [
        idea("q1.place", "Describes what sport or exercise they do in a week", "Says sport has little place in their week and explains what they do instead"),
        idea("q1.explain", "Explains when, where or why", "Explains what keeps them from doing more"),
      ],
      [
        idea("q2.position", "Takes a position on whether schools do enough to keep students active", "Describes what their own school does and judges it"),
        idea("q2.example", "Gives an example of what schools do or could do", "Gives an example from their own school"),
      ],
    ],
    notes: ["Doing no sport is a valid answer; never judge how active the student is.", "Any position is valid."],
    support: {
      simpler: ["How much sport or exercise do you do in a week? Explain.", "Is there enough sport and movement at school? Say why and give an example."],
      ideas: ["a team, a gym, walking, cycling, dancing, PE lessons", "no time or no interest, and why", "more PE lessons, sports days, activities in the break", "sitting for many hours"],
      language: ["I do sport… times a week.", "I am not very sporty, but…", "I think schools should…", "For example, my school…", "to exercise", "to stay fit", "PE lesson", "active"],
    },
  },
  {
    key: "a.health.playing-or-watching",
    levels: [4],
    skills: ["comparison", "description", "explanation"],
    intro: "Today I'd like you to talk about playing and watching sports.",
    questions: ["Do you prefer to play a sport or to watch one? Explain.", "Describe a game or a sports event that you remember well."],
    expected: [
      [
        idea("q1.preference", "Says whether they prefer playing or watching", "Says they like both, or neither, and explains"),
        idea("q1.explain", "Explains the preference", "Names the sport they mean and what they like in it"),
      ],
      [
        idea("q2.event", "Describes a game or a sports event they remember", "Describes one they watched on a screen, or one at school"),
        idea("q2.detail", "Says what happened or why they remember it", "Says who was there with them"),
      ],
    ],
    notes: ["Liking neither is acceptable when it is explained.", "Any game or event counts, including a PE lesson or a game with friends."],
    support: {
      simpler: ["Do you like to play sports, or do you like to watch them? Say why.", "Tell me about a game or a sports event that you remember."],
      ideas: ["the fun of moving and playing", "watching with friends or family", "a win, a loss or a surprising moment", "who played and where"],
      language: ["I prefer to… because…", "I am not a big sports fan, but…", "I remember a game when…", "In the end…", "to score", "match", "exciting", "to cheer"],
    },
  },
  {
    key: "a.health.team-or-individual",
    levels: [5],
    skills: ["comparison", "justification", "opinion", "examples"],
    intro: "Today I'd like you to talk about team sports and individual sports.",
    questions: [
      "What can a person learn from a team sport that is harder to learn from an individual sport? Explain.",
      "Is winning the most important thing in sport? Explain and give an example.",
    ],
    expected: [
      [
        idea("q1.learn", "Names something a team sport teaches", "Argues that individual sports teach it just as well and explains"),
        idea("q1.compare", "Explains it by comparing with an individual sport", "Names what an individual sport teaches better"),
      ],
      [
        idea("q2.position", "Takes a position on whether winning is the most important thing", "Says it depends on the level, for example professional sport compared with school sport"),
        idea("q2.example", "Supports the position with an example", "Gives an example of a loss that was worth something"),
      ],
    ],
    notes: [
      "The comparison is the point of this question; the benefits of team sport with no comparison at all develop it only in part.",
      "Any position on winning is valid.",
    ],
    support: {
      simpler: [
        "What can you learn in a team sport that is harder to learn in a sport you do alone? Explain.",
        "Some people say that in sport, winning matters most. Are they right? Say why and give an example.",
      ],
      ideas: ["working together and trusting others", "depending only on yourself", "enjoying the game and improving", "losing and learning from it"],
      language: ["In a team sport, players learn to…", "In contrast, in an individual sport…", "Winning is… but…", "A good example is…", "teamwork", "to cooperate", "to compete", "effort"],
    },
  },
  {
    key: "a.health.healthy-habits",
    levels: [4],
    skills: ["description", "examples", "opinion", "explanation"],
    sensitive: true,
    intro: "Today I'd like you to talk about healthy habits.",
    questions: ["What do you do to stay healthy and feel good? Give two examples.", "Is it hard for teenagers to keep healthy habits? Explain why."],
    expected: [
      [
        idea("q1.habits", "Says what they do to stay healthy and feel good", "Says what they would like to do more of", "Speaks about what teenagers in general can do"),
        idea("q1.examples", "Gives two examples", "Gives one example with detail and a second briefly"),
      ],
      [
        idea("q2.position", "Says whether keeping healthy habits is hard for teenagers", "Says some habits are hard and others easy"),
        idea("q2.why", "Explains why", "Explains what makes it easier"),
      ],
    ],
    notes: ["Never judge the student's habits. No detail about health or the body is required.", "Either view is valid."],
    support: {
      simpler: ["What do you do to feel well and full of energy? Think about sleep, food and sport. Give two examples.", "Is it hard for teenagers to live in a healthy way? Say why."],
      ideas: ["sleep, water, moving, time outside, time with friends", "food that gives energy", "screens late at night", "school pressure and little free time"],
      language: ["To stay healthy, I try to…", "For example, I…", "It is hard because…", "It is easier when…", "to sleep well", "energy", "habit", "to feel good"],
    },
  },
];

/* ------------------------------ places ------------------------------ */

const PLACES: SetDraft[] = [
  {
    key: "a.places.a-place-to-visit",
    levels: [4, 5],
    skills: ["description", "explanation", "justification"],
    intro: "Today I'd like you to talk about a place worth visiting.",
    questions: [
      "Describe a place in your area or in your country that you would recommend to a visitor.",
      "What should a visitor do or see there? Explain why.",
    ],
    expected: [
      [
        idea("q1.place", "Names a place to recommend", "Recommends their own town or neighborhood"),
        idea("q1.describe", "Describes the place: where it is and what it is like", "Describes how they know the place"),
      ],
      [
        idea("q2.what", "Says what a visitor should do or see there", "Says what a visitor should avoid and what to do instead"),
        idea("q2.why", "Explains why it is worth it", "Says when the best time to go is and why"),
      ],
    ],
    notes: ["Any place is a valid choice, famous or not.", "The recommendations and the reasons for them together make the full answer."],
    support: {
      simpler: ["Tell me about a place near you, or in your country, that a tourist should visit.", "What can a visitor do or see in this place? Why?"],
      ideas: ["a city, a beach, a market, a nature trail, a historical site", "the view, the food, the atmosphere", "the best season or time of day", "something that most tourists miss"],
      language: ["A place I would recommend is…", "It is located in…", "Visitors should… because…", "The best time to go is…", "view", "crowded", "worth visiting", "to explore"],
    },
  },
  {
    key: "a.places.a-trip-i-remember",
    levels: [4],
    skills: ["description", "explanation"],
    intro: "Today I'd like you to talk about a trip you remember.",
    questions: ["Describe a trip that you enjoyed, for example a school trip or a day out.", "What was the best part of it? Explain why."],
    expected: [
      [
        idea("q1.trip", "Describes a trip they enjoyed", "Describes a short outing close to home"),
        idea("q1.detail", "Says where they went, with whom or what they did", "Says how they got there"),
      ],
      [
        idea("q2.best", "Says what the best part was", "Says the whole trip was good and picks one moment to describe"),
        idea("q2.why", "Explains why", "Describes how it felt"),
      ],
    ],
    notes: ["A day out counts as a trip; it does not need to be far or special.", "The reason for the best part matters as much as naming it."],
    support: {
      simpler: ["Tell me about a trip that you liked, for example with your school.", "What was the best part of the trip? Why?"],
      ideas: ["where you went and how you got there", "who was with you", "something funny or surprising", "the view, the food or an activity"],
      language: ["Last year I went to…", "We traveled by…", "The best part was… because…", "I will never forget…", "to hike", "view", "bus ride", "to have fun"],
    },
  },
  {
    key: "a.places.city-or-small-town",
    levels: [5],
    skills: ["comparison", "justification", "future_planning", "explanation"],
    intro: "Today I'd like you to talk about life in a city and life in a small town.",
    questions: [
      "What are the advantages of living in a big city compared with a small town or a village? Explain.",
      "Where would you like to live when you are older? Explain your choice.",
    ],
    expected: [
      [
        idea("q1.advantages", "Names advantages of living in a big city", "Argues that a small town or a village has more advantages and explains"),
        idea("q1.compare", "Explains them by comparing with a small town or a village", "Names a disadvantage of the city as part of the comparison"),
      ],
      [
        idea("q2.where", "Says where they would like to live", "Says they have not decided and describes what the place would need to have"),
        idea("q2.why", "Explains the choice", "Connects the choice to the comparison in the first answer"),
      ],
    ],
    notes: [
      "The question asks for a comparison; an answer that prefers small places is as valid as one that prefers cities.",
      "Any place is a valid choice, real or described by its features.",
    ],
    support: {
      simpler: [
        "What is better about living in a big city than in a small town or a village? Explain.",
        "Where do you want to live when you are older? Explain why.",
      ],
      ideas: ["jobs, shops, transportation and entertainment", "noise, prices and crowds", "quiet, nature and knowing your neighbors", "staying close to family or trying somewhere new"],
      language: ["Compared with a small town, a city…", "One advantage is…", "However, in a village…", "When I am older, I would like to live in… because…", "convenient", "crowded", "peaceful", "opportunity"],
    },
  },
  {
    key: "a.places.getting-around",
    levels: [4, 5],
    skills: ["description", "explanation", "examples", "future_planning"],
    intro: "Today I'd like you to talk about getting from place to place.",
    questions: [
      "How do you usually get to school and to other places? Describe your journey.",
      "What would make traveling in your area easier or more pleasant? Explain and give an example.",
    ],
    expected: [
      [
        idea("q1.how", "Says how they usually get to school and to other places", "Describes several ways for different places"),
        idea("q1.journey", "Describes the journey: how long, with whom or what it is like", "Describes what they do on the way"),
      ],
      [
        idea("q2.suggestion", "Suggests something that would make traveling easier or more pleasant", "Says traveling is already easy and explains why"),
        idea("q2.example", "Gives an example of how it would help", "Gives an example of the problem today"),
      ],
    ],
    notes: ["Walking is a journey too; any way of getting around answers the question.", "The suggestion may be large or small."],
    support: {
      simpler: ["How do you get to school and to other places? Tell me about the way.", "Think about buses, roads and bike paths near you. What change can help people get around? Explain and give an example."],
      ideas: ["walking, a bike, a scooter, a bus, a train, a ride from someone", "how long it takes and what you do on the way", "more buses, safer paths, less traffic", "waiting in the heat or the rain"],
      language: ["I usually get to school by…", "It takes me about…", "On the way, I…", "It would be easier if…", "bus stop", "traffic", "to be on time", "bike path"],
    },
  },
];

/* ------------------------------ culture ------------------------------ */

const CULTURE: SetDraft[] = [
  {
    key: "a.culture.music",
    levels: [4, 5],
    skills: ["description", "explanation", "reflection", "examples"],
    intro: "Today I'd like you to talk about music.",
    questions: [
      "What kind of music do you listen to, and when do you listen to it? Explain.",
      "Can music change the way a person feels? Explain and give an example.",
    ],
    expected: [
      [
        idea("q1.kind", "Says what music they listen to", "Says they listen to little music and explains what they listen to or do instead"),
        idea("q1.when", "Says when or where they listen and why then", "Describes how they find new music"),
      ],
      [
        idea("q2.position", "Says whether music can change how a person feels", "Says it depends on the person or on the music"),
        idea("q2.example", "Gives an example of music affecting a feeling", "Gives an example from a movie, a celebration or a sports event"),
      ],
    ],
    notes: ["Any taste in music is valid, and so is listening to very little.", "A personal example and a general one both support the answer."],
    support: {
      simpler: ["What music do you like? When do you listen to it? Explain.", "Can music change how you feel? Say why and give an example."],
      ideas: ["music for studying, sport, the bus or before sleep", "songs in different languages", "a song that gives energy or calms you down", "music at celebrations"],
      language: ["I usually listen to…", "I listen to music when…", "Music can make people feel…", "For example, when I am… I listen to…", "playlist", "lyrics", "to calm down", "mood"],
    },
  },
  {
    key: "a.culture.something-to-watch-or-read",
    levels: [4],
    skills: ["description", "opinion", "explanation"],
    intro: "Today I'd like you to talk about something good to watch or read.",
    questions: ["Tell me about a series, a movie or a book that you enjoyed recently.", "Who would you recommend it to? Explain why."],
    expected: [
      [
        idea("q1.title", "Names a series, a movie or a book they enjoyed", "Describes it without remembering the exact title"),
        idea("q1.about", "Says what it is about or what they liked in it", "Describes one character or one scene"),
      ],
      [
        idea("q2.who", "Says who they would recommend it to", "Says they would not recommend it to everyone and explains who would not like it"),
        idea("q2.why", "Explains why", "Explains what kind of person enjoys this kind of story"),
      ],
    ],
    notes: [
      "Any title is valid; never judge the taste.",
      "A recommendation for a specific kind of person shows more than \"everyone\", but both answer the question.",
    ],
    support: {
      simpler: ["Tell me about a series, a movie or a book that you liked not long ago.", "Who should watch or read it? Why?"],
      ideas: ["the story in two or three sentences", "a character you liked", "funny, scary, exciting or sad", "friends, family or people who like a certain kind of story"],
      language: ["Recently I watched…", "It is about…", "I liked it because…", "I would recommend it to… because…", "character", "episode", "plot", "funny"],
    },
  },
  {
    key: "a.culture.famous-people",
    levels: [5],
    skills: ["explanation", "opinion", "comparison", "justification"],
    intro: "Today I'd like you to talk about famous people.",
    questions: [
      "Why are so many young people interested in the lives of famous people? Explain.",
      "Would you like to be famous one day? Explain the advantages and the disadvantages.",
    ],
    expected: [
      [
        idea("q1.reasons", "Gives reasons young people are interested in famous people's lives", "Says young people are less interested than adults think and explains"),
        idea("q1.explain", "Explains or illustrates the reasons", "Explains the part social media plays"),
      ],
      [
        idea("q2.position", "Says whether they would like to be famous", "Says they would like a certain kind of fame only"),
        idea("q2.both", "Explains with at least one advantage and one disadvantage of fame", "Weighs the two and says which is heavier for them"),
      ],
    ],
    notes: [
      "A general answer is enough; no specific famous person needs to be named.",
      "Both sides of fame are asked for, whatever the student's own choice.",
    ],
    support: {
      simpler: [
        "Why do many young people want to know about the lives of famous people? Explain.",
        "Do you want to be famous one day? Talk about the good side and the bad side.",
      ],
      ideas: ["curiosity, dreams and entertainment", "social media that brings famous people closer", "money, opportunities and influence", "no privacy and a lot of pressure"],
      language: ["Young people follow famous people because…", "Personally, I would… to be famous.", "One advantage is…", "A disadvantage is that…", "celebrity", "privacy", "fan", "to admire"],
    },
  },
  {
    key: "a.culture.languages",
    levels: [4],
    skills: ["description", "explanation", "future_planning"],
    intro: "Today I'd like you to talk about languages.",
    questions: [
      "Where do you use or hear English outside school: in music, in games, online or somewhere else? Explain.",
      "Which other language would you like to learn in the future? Explain why.",
    ],
    expected: [
      [
        idea("q1.where", "Says where they use or hear English outside school", "Says they hardly meet English outside school and explains why", "Talks about another language they use outside school"),
        idea("q1.detail", "Describes what they do with it there", "Says how it helps their English, or why it does not"),
      ],
      [
        idea("q2.language", "Names a language they would like to learn", "Says they would rather improve a language they already know"),
        idea("q2.why", "Explains why", "Explains what they would do with it"),
      ],
    ],
    notes: [
      "Little or no English outside school is a valid answer when it is explained. Never comment on the languages a student speaks.",
      "Wanting to improve English or another language they already know answers the question.",
    ],
    support: {
      simpler: ["Do you hear or use English after school? Where? In songs, in games, in videos? Explain.", "What new language do you want to learn one day? Why?"],
      ideas: ["songs, series and videos in English", "games and chats with people from other countries", "a language for travel or for work", "a language of a culture you like"],
      language: ["Outside school, I hear English when I…", "I use English to…", "In the future I would like to learn…", "It would help me to…", "subtitles", "to communicate", "fluent", "to translate"],
    },
  },
  {
    key: "a.culture.books-and-movies",
    levels: [5],
    skills: ["comparison", "explanation", "reflection", "examples"],
    intro: "Today I'd like you to talk about books and movies.",
    questions: [
      "Is reading a story different from watching it on a screen? Explain the difference as you see it.",
      "What makes a story stay with a person for a long time? Explain and give an example.",
    ],
    expected: [
      [
        idea("q1.compare", "Describes a difference between reading a story and watching it", "Says the two are closer than people think and explains", "Compares a book with the movie made from it"),
        idea("q1.explain", "Explains what the difference means for the reader or the viewer", "Says which of the two they prefer and why"),
      ],
      [
        idea("q2.what", "Names what makes a story stay with a person: a character, an idea, a feeling or an ending", "Says stories rarely stay with them and describes one that did"),
        idea("q2.example", "Gives an example of a story that stayed with them", "Gives an example of a story other people keep talking about"),
      ],
    ],
    notes: [
      "A student who reads little can compare from the viewer's side; no preference is the better one.",
      "Any story counts: a book, a movie, a series, a game or a story heard from someone.",
    ],
    support: {
      simpler: ["How is reading a story not the same as watching it? Explain.", "Think of a story you still remember. Why do you remember it? Give an example."],
      ideas: ["imagining the characters yourself", "music, pictures and actors that do the work for you", "a character who is like you, or not like you at all", "an ending that surprised you"],
      language: ["When you read, you have to…", "On a screen, in contrast…", "A story stays with you when…", "One story I still remember is…", "character", "imagination", "scene", "to identify with"],
    },
  },
  {
    key: "a.culture.learning-languages",
    levels: [4, 5],
    skills: ["opinion", "justification", "explanation", "examples"],
    intro: "Today I'd like you to talk about learning languages.",
    questions: [
      "Translation apps are getting better every year. Is it still important to learn languages? Explain your opinion.",
      "How does knowing another language change a person's opportunities? Explain and give an example.",
    ],
    expected: [
      [
        idea("q1.position", "Takes a position on whether learning languages is still important", "Says apps are enough for some needs, such as travel, and not for others"),
        idea("q1.reasons", "Supports the position with reasons", "Compares speaking to a person directly with speaking through an app"),
      ],
      [
        idea("q2.change", "Explains how another language changes a person's opportunities: study, work, friends or culture", "Says it matters more for some people or places than for others"),
        idea("q2.example", "Gives an example", "Uses their own experience with English or another language"),
      ],
    ],
    notes: [
      "Either position is valid, including that apps make language learning less necessary.",
      "The example can be about any language. Never comment on the languages a student speaks.",
    ],
    support: {
      simpler: [
        "Today apps can translate for us. Do people still need to learn languages? Say what you think and why.",
        "What can a person do when they know one more language? Give an example.",
      ],
      ideas: ["talking to people without a screen in the middle", "jokes, feelings and culture that an app misses", "studies or work in another country", "series, music and books in the original language"],
      language: ["Even with translation apps, …", "A machine cannot…", "Knowing another language allows a person to…", "For example, someone who speaks…", "to translate", "fluent", "opportunity", "conversation"],
    },
  },
  {
    key: "a.culture.a-famous-person",
    levels: [4],
    skills: ["description", "explanation"],
    intro: "Today I'd like you to talk about a famous person.",
    questions: [
      "Tell me about a famous person that you like, such as a singer, an athlete or an actor.",
      "What would you ask this person if you met them? Explain why.",
    ],
    expected: [
      [
        idea("q1.person", "Names a famous person they like", "Names a creator they follow online", "Says no famous person interests them and describes one that people around them like"),
        idea("q1.about", "Says what the person does and what they like about them", "Says how they first heard of the person"),
      ],
      [
        idea("q2.question", "Says what they would ask or say to this person", "Says they would rather watch than talk, and explains"),
        idea("q2.why", "Explains why they would ask it", "Says what answer they hope to hear"),
      ],
    ],
    notes: ["Any person is a valid choice. Never judge the choice.", "One question with a reason is a full answer; more than one is welcome."],
    support: {
      simpler: ["Which famous person do you like? Tell me about this person.", "Imagine you meet this person. What do you ask? Why?"],
      ideas: ["a singer, a player, an actor, a creator online", "a song, a game or a movie of this person", "how the person became successful", "a normal day in this person's life"],
      language: ["A famous person that I like is…", "This person is known for…", "I like this person because…", "I would ask… because I want to know…", "famous", "talented", "fan", "successful"],
    },
  },
];

/* ---------------------------- environment ---------------------------- */

const ENVIRONMENT: SetDraft[] = [
  {
    key: "a.environment.time-in-nature",
    levels: [4, 5],
    skills: ["description", "explanation", "opinion", "examples"],
    intro: "Today I'd like you to talk about nature.",
    questions: [
      "Describe a place in nature that you like, such as a beach, a park or a forest.",
      "Why is it important for people to spend time outdoors? Explain and give an example.",
    ],
    expected: [
      [
        idea("q1.place", "Names or describes a place in nature", "Describes a small green place close to home"),
        idea("q1.describe", "Describes what it looks like or what they do there", "Says when they go there and with whom"),
      ],
      [
        idea("q2.reasons", "Gives at least one reason time outdoors matters", "Says it matters less to some people and explains"),
        idea("q2.example", "Gives an example", "Uses the place from the first answer as the example"),
      ],
    ],
    notes: ["Any outdoor place counts, including a city park.", "Any reason that is explained is valid."],
    support: {
      simpler: [
        "Tell me about a place in nature that you like, for example a beach, a park or a forest.",
        "Why is it good for people to be outside? Explain and give an example.",
      ],
      ideas: ["what you can see, hear and do there", "fresh air and quiet", "a break from screens", "moving your body"],
      language: ["A place in nature that I like is…", "When I am there, I…", "Being outdoors helps people to…", "For example, after…", "fresh air", "peaceful", "to relax", "view"],
    },
  },
  {
    key: "a.environment.pets",
    levels: [4],
    skills: ["explanation", "description", "examples", "opinion"],
    intro: "Today I'd like you to talk about pets.",
    questions: [
      "Would you like to have a pet, or do you already have one? Explain.",
      "What does a person need to do to take good care of a pet? Give two examples.",
    ],
    expected: [
      [
        idea("q1.answer", "Says whether they have a pet or would like one", "Says they would not like a pet and explains"),
        idea("q1.explain", "Explains why, or describes the pet", "Describes an animal they know from someone else's home"),
      ],
      [
        idea("q2.care", "Says what taking good care of a pet involves", "Says why caring for a pet is hard"),
        idea("q2.examples", "Gives two examples", "Gives one example with detail and a second briefly"),
      ],
    ],
    notes: ["Having a pet, wanting one and not wanting one are all valid.", "Two examples of care are asked for."],
    support: {
      simpler: ["Do you have a pet? Do you want one? Explain.", "What must a person do to look after a pet well? Give two examples."],
      ideas: ["a dog, a cat, a bird, fish", "fun and company, or work and cost", "food, water, walks and a clean place", "time and patience"],
      language: ["I have a…", "I would like to have… because…", "A pet needs…", "You have to… every day.", "to feed", "to take for a walk", "responsibility", "vet"],
    },
  },
  {
    key: "a.environment.everyday-choices",
    levels: [5],
    skills: ["explanation", "examples", "opinion", "justification"],
    intro: "Today I'd like you to talk about protecting the environment.",
    questions: [
      "Which everyday habits of people your age are bad for the environment? Explain and give two examples.",
      "Can one person's choices really help the environment, or do only big changes matter? Explain.",
    ],
    expected: [
      [
        idea("q1.habits", "Names everyday habits that harm the environment", "Says people their age harm it less than adults do and explains"),
        idea("q1.examples", "Gives two examples and explains the harm", "Gives one detailed example and a second briefly"),
      ],
      [
        idea("q2.position", "Takes a position on whether one person's choices can help", "Says personal choices and big changes are both needed and explains how they connect"),
        idea("q2.reasons", "Explains the position", "Illustrates it with an example of a small action or a big change"),
      ],
    ],
    notes: [
      "The habits can be the student's own or those of people their age in general.",
      "No position is the correct one; look for reasoning that weighs the two sides.",
    ],
    support: {
      simpler: [
        "What do people your age do every day that is bad for the environment? Explain and give two examples.",
        "Can one person help the environment, or do we need only big changes? Explain.",
      ],
      ideas: ["plastic bottles and bags, cheap clothes, food that is thrown away", "short car rides", "many small actions together", "rules and decisions that change what everyone does"],
      language: ["Many people my age…", "This is harmful because…", "One person can… but…", "Real change happens when…", "to waste", "to recycle", "to reduce", "impact"],
    },
  },
  {
    key: "a.environment.less-waste",
    levels: [4, 5],
    skills: ["description", "explanation", "examples", "future_planning"],
    intro: "Today I'd like you to talk about trash and recycling.",
    questions: [
      "What happens to trash and old things at your home or at your school? Describe what people do.",
      "What could your school do to create less waste? Explain and give an example.",
    ],
    expected: [
      [
        idea("q1.what", "Describes what happens to trash and old things at home or at school", "Says they are not sure and describes what they see"),
        idea("q1.detail", "Adds what people do: throw away, sort, reuse or give away", "Says what they think about it"),
      ],
      [
        idea("q2.idea", "Suggests something the school could do to create less waste", "Describes something the school already does and how to build on it"),
        idea("q2.example", "Gives an example of how it would work", "Says who would need to take part"),
      ],
    ],
    notes: [
      "Not knowing exactly what happens to the trash is fine; a description of what the student sees is an answer.",
      "Any practical idea is valid.",
    ],
    support: {
      simpler: ["What do people at your home or school do with trash and old things? Tell me.", "How can your school make less trash? Explain and give an example."],
      ideas: ["separate bins for paper, bottles and food", "giving away clothes and books", "reusable bottles and less paper", "a student project or a competition between classes"],
      language: ["At my school, people usually…", "We throw away a lot of…", "My school could…", "For example, instead of…, we could…", "trash", "bin", "to reuse", "to throw away"],
    },
  },
  {
    key: "a.environment.animals-and-people",
    levels: [5],
    skills: ["explanation", "examples", "opinion", "justification"],
    intro: "Today I'd like you to talk about animals and people.",
    questions: [
      "What can people learn from living with animals or taking care of them? Explain and give an example.",
      "Is it right to keep wild animals in zoos? Explain your opinion.",
    ],
    expected: [
      [
        idea("q1.learn", "Names something people learn from living with animals or caring for them", "Speaks about farm animals, working animals or animals in nature rather than pets", "Says animals teach people little and explains"),
        idea("q1.example", "Gives an example", "Uses a pet they know or a story they heard"),
      ],
      [
        idea("q2.position", "Takes a position on keeping wild animals in zoos", "Says it depends on how the animals are kept, or on the purpose, such as protecting a species"),
        idea("q2.reasons", "Supports the position with reasons", "Weighs what zoos give people against what they cost the animals"),
      ],
    ],
    notes: ["The student does not need to have a pet; a general answer is complete.", "Either position on zoos is valid, and so is a conditional one."],
    support: {
      simpler: ["What do people learn when they take care of an animal? Give an example.", "Is a zoo a good place for wild animals? Say what you think and why."],
      ideas: ["responsibility, patience and care", "understanding without words", "seeing animals up close and learning about them", "space, freedom and a natural life"],
      language: ["Taking care of an animal teaches people to…", "For example, someone who has a dog…", "In my opinion, zoos…", "On the other hand, wild animals need…", "to protect", "cage", "species", "freedom"],
    },
  },
];

/* ------------------------------ growth ------------------------------ */

const GROWTH: SetDraft[] = [
  {
    key: "a.growth.your-strengths",
    levels: [4, 5],
    skills: ["description", "explanation", "reflection", "future_planning"],
    intro: "Today I'd like you to talk about your strengths.",
    questions: [
      "What is something that you are good at? Explain how you became good at it.",
      "What is one thing you would like to do better in the future? Explain what you can do about it.",
    ],
    expected: [
      [
        idea("q1.strength", "Names something they are good at", "Names something others say they are good at"),
        idea("q1.how", "Explains how they became good at it", "Says it came naturally and describes how they use it"),
      ],
      [
        idea("q2.improve", "Names one thing they would like to do better", "Names a skill they have not started to learn yet"),
        idea("q2.plan", "Explains what they can do about it", "Says what help they would need"),
      ],
    ],
    notes: [
      "Any strength counts: a school subject, a hobby, or a way of being with people.",
      "The student chooses how personal to be; a study habit is as valid as a personal quality.",
    ],
    support: {
      simpler: ["What are you good at? How did you get good at it?", "What do you want to do better in the future? What can you do to improve?"],
      ideas: ["a subject, a sport, an art, listening to friends, organizing", "practice, a teacher, or learning from mistakes", "managing time, speaking in front of people, patience", "small steps and asking for help"],
      language: ["I am good at…", "I became good at it by…", "I would like to be better at…", "To improve, I can…", "to practice", "strength", "patient", "to improve"],
    },
  },
  {
    key: "a.growth.daily-routine",
    levels: [4],
    skills: ["description", "explanation", "opinion"],
    intro: "Today I'd like you to talk about your daily routine.",
    questions: ["Describe a normal school day of yours, from the morning to the evening.", "Which part of the day do you like the most? Explain why."],
    expected: [
      [
        idea("q1.day", "Describes a normal school day in order", "Describes the main parts of the day without every detail"),
        idea("q1.detail", "Includes times, places or activities", "Says how a day at the weekend is different"),
      ],
      [
        idea("q2.part", "Says which part of the day they like most", "Says it changes from day to day and gives the usual one"),
        idea("q2.why", "Explains why", "Describes what they do in that part of the day"),
      ],
    ],
    notes: ["A simple day described clearly from morning to evening is a full answer.", "Any part of the day is a valid choice."],
    support: {
      simpler: ["Tell me about a normal school day, from the morning until the evening.", "What part of the day do you like best? Why?"],
      ideas: ["waking up, getting to school, lessons and breaks", "the afternoon: lunch, homework, activities", "the evening: family, friends, screens, sleep", "a quiet moment or a fun one"],
      language: ["I usually wake up at…", "After school, I…", "In the evening…", "My favorite part of the day is… because…", "first", "then", "after that", "finally"],
    },
  },
  {
    key: "a.growth.role-models",
    levels: [5],
    skills: ["description", "justification", "opinion", "reflection"],
    intro: "Today I'd like you to talk about role models.",
    questions: [
      "Describe a person you admire and explain what makes this person special.",
      "Do young people need role models in order to succeed? Explain.",
    ],
    expected: [
      [
        idea("q1.person", "Describes a person they admire", "Describes a kind of person they admire without naming one", "Describes a character from a book or a series"),
        idea("q1.special", "Explains what makes the person special", "Says what they learned from this person"),
      ],
      [
        idea("q2.position", "Takes a position on whether young people need role models to succeed", "Says role models help but are not necessary"),
        idea("q2.reasons", "Explains the position with a reason or an example", "Uses the person from the first answer to make the point"),
      ],
    ],
    notes: [
      "The person can be anyone: someone close, someone famous, or someone from history. Never judge the choice.",
      "Any position is valid.",
    ],
    support: {
      simpler: ["Tell me about a person you admire. Why is this person special?", "Do young people need a person to look up to in order to succeed? Explain."],
      ideas: ["someone who works hard, helps others or never gives up", "what you learned from this person", "following an example compared with finding your own way", "role models who disappoint"],
      language: ["A person I admire is…", "What makes this person special is…", "I learned from… that…", "I believe young people…", "to look up to", "to inspire", "determined", "to follow an example"],
    },
  },
  {
    key: "a.growth.hard-at-first",
    levels: [5],
    skills: ["reflection", "description", "explanation"],
    sensitive: true,
    intro: "Today I'd like you to talk about dealing with a challenge.",
    questions: [
      "Tell me about something that was hard for you at first and that you managed to do in the end.",
      "What did this experience teach you about yourself? Explain.",
    ],
    expected: [
      [
        idea("q1.challenge", "Describes something that was hard at first", "Describes a small, everyday challenge, such as learning a skill"),
        idea("q1.managed", "Says how they managed it in the end", "Says they are still working on it and describes the progress"),
      ],
      [
        idea("q2.lesson", "Says what the experience taught them about themselves", "Says what it taught them about other people or about learning"),
        idea("q2.explain", "Explains or illustrates the lesson", "Says how they use the lesson today"),
      ],
    ],
    notes: [
      "The student chooses the challenge, and an ordinary one is a full answer. No difficult personal story is expected.",
      "Reflection is the point here: what the experience showed the student, in their own terms.",
    ],
    support: {
      simpler: [
        "Tell me about something that was difficult for you at first, but you did it in the end.",
        "What did you learn about yourself from this? Explain.",
      ],
      ideas: ["learning to swim, ride, play an instrument or speak in front of the class", "a new school, a new team or a hard subject", "practice, help from someone, not giving up", "being stronger or more patient than you thought"],
      language: ["At first, it was hard for me to…", "I kept trying, and…", "In the end, I managed to…", "This taught me that I…", "challenge", "to give up", "proud", "to overcome"],
    },
  },
  {
    key: "a.growth.a-special-object",
    levels: [4],
    skills: ["description", "explanation"],
    intro: "Today I'd like you to talk about an object that is special to you.",
    questions: [
      "Describe an object that is special to you, such as a gift, a book or something you made.",
      "How did you get it, and why do you keep it? Explain.",
    ],
    expected: [
      [
        idea("q1.object", "Names an object that is special to them", "Names something small or ordinary", "Describes an object that belongs to the family, the class or a team"),
        idea("q1.describe", "Describes it: what it looks like, how old it is or where it is kept", "Describes what they do with it"),
      ],
      [
        idea("q2.how", "Says how they got it: a gift, something found, made, won or bought", "Says they do not remember and tells how long they have had it"),
        idea("q2.why", "Explains why they keep it: a memory, a person, a use or a feeling", "Says they would give it away one day and explains to whom"),
      ],
    ],
    notes: [
      "The object does not have to be valuable, new or even the student's own. Never comment on what a student owns.",
      "Two things are asked: how the object came to the student and why it is kept. Both belong to this question.",
    ],
    support: {
      simpler: ["Tell me about one thing that is special to you. What does it look like?", "Where did you get it? Why is it important to you?"],
      ideas: ["a gift, a photo, a book, a ball, a piece of jewelry, something you made", "the person or the day it reminds you of", "where you keep it", "what you would feel without it"],
      language: ["Something that is special to me is…", "It is made of… and it looks…", "I got it when…", "I keep it because it reminds me of…", "gift", "memory", "to belong to", "to take care of"],
    },
  },
  {
    key: "a.growth.things-we-own",
    levels: [5],
    skills: ["opinion", "justification", "comparison", "examples"],
    intro: "Today I'd like you to talk about the things people own.",
    questions: [
      "Do the things people own say something about who they are? Explain and give an example.",
      "Is it better to own a few things that matter or many things to choose from? Explain your opinion.",
    ],
    expected: [
      [
        idea("q1.position", "Takes a position on whether belongings say something about a person", "Says they show a person's interests but not their character", "Says they show little, because people do not always choose what they have"),
        idea("q1.example", "Gives an example", "Gives a general or invented example instead of a personal one"),
      ],
      [
        idea("q2.choice", "Chooses between a few things that matter and many things to choose from", "Says it depends on the kind of thing"),
        idea("q2.reasons", "Supports the choice with reasons", "Describes what makes an object matter"),
      ],
    ],
    notes: ["A general answer is complete. Never comment on what a student owns or does not own.", "Neither choice is the better one."],
    support: {
      simpler: [
        "Can we learn about a person from the things they have? Explain and give an example.",
        "Which is better: a few things that you love, or a lot of things? Say what you think and why.",
      ],
      ideas: ["a room, a bag or a phone screen that shows what someone likes", "things people get, not things they choose", "taking care of what you have", "wanting new things all the time"],
      language: ["The things a person owns can show…", "For example, someone who has…", "However, belongings do not show…", "I would rather have… because…", "to own", "belongings", "to value", "to collect"],
    },
  },
  {
    key: "a.growth.someone-i-learn-from",
    levels: [4],
    skills: ["description", "examples", "reflection"],
    intro: "Today I'd like you to talk about a person you learn from.",
    questions: [
      "Tell me about a person who taught you something important, such as a relative, a teacher or a coach.",
      "What did you learn from this person? Give an example.",
    ],
    expected: [
      [
        idea("q1.person", "Names or describes a person who taught them something", "Describes someone they learned from without meeting, such as a writer or a player", "Describes a friend or someone younger"),
        idea("q1.about", "Says who the person is to them and what the person is like", "Says how they know the person"),
      ],
      [
        idea("q2.learned", "Says what they learned from this person", "Says what they are still trying to learn from this person"),
        idea("q2.example", "Gives an example of using it, or of the moment they learned it", "Describes something the person said or did"),
      ],
    ],
    notes: [
      "Anyone counts, close or far. No detail about the student's family is required.",
      "A skill, a habit and a way of treating people are all things one can learn.",
    ],
    support: {
      simpler: ["Who is a person that you learn from? Tell me about this person.", "What is one thing this person taught you? Give an example."],
      ideas: ["a grandparent, an older brother or sister, a teacher, a coach, a neighbor", "a skill: cooking, fixing, playing, studying", "a habit: being on time, not giving up", "something this person always says"],
      language: ["A person I learn a lot from is…", "This person is my…", "From this person, I learned to…", "For example, once…", "to teach", "advice", "patient", "to look up to"],
    },
  },
];

/**
 * Once the bank is released, new sets and new versions of old ones go here,
 * at the end, whatever their domain: ids follow file order, so a set added
 * in the middle would change the ids after it. Give each an `added` date.
 */
const ADDED_LATER: SetDraft[] = [];

export const PART_A_SETS: EuQuestionSetRow[] = defineBuiltinSets("A", PART_A_GUIDANCE, [
  ...SCHOOL,
  ...FRIENDS,
  ...FAMILY,
  ...FREE_TIME,
  ...TECHNOLOGY,
  ...COMMUNITY,
  ...FUTURE,
  ...HEALTH,
  ...PLACES,
  ...CULTURE,
  ...ENVIRONMENT,
  ...GROWTH,
  ...ADDED_LATER,
]);

/**
 * For each "possible topic" of Part A in the Table of Specifications (S1
 * p.4), the sets written for it. This is our reading of the sets, kept next
 * to them so that a test can hold one claim true: every official topic has
 * at least one set. A set may serve two topics. A few sets are about
 * subjects the list does not name (time with family, helping at home, time
 * in nature); the list is of possible topics, and the official simulation
 * itself asks about subjects outside it (S4: fashion, humor, colors).
 */
export const PART_A_SETS_BY_OFFICIAL_TOPIC: Readonly<Record<OfficialPartATopic, readonly string[]>> = {
  "Advertising": ["a.technology.advertising"],
  "Animals": ["a.environment.pets", "a.environment.animals-and-people"],
  "Education": ["a.school.homework-load", "a.school.learning-outside-class", "a.school.tests-and-grades", "a.technology.technology-and-studying"],
  "Fame and celebrities": ["a.culture.famous-people", "a.culture.a-famous-person"],
  "Favorite Books and Movies": ["a.culture.something-to-watch-or-read", "a.culture.books-and-movies"],
  "Food": ["a.family.food-and-cooking", "a.family.food-choices"],
  "Free time activities": ["a.free-time.weekends", "a.free-time.something-for-fun", "a.free-time.learning-a-new-skill", "a.friends.a-day-with-friends"],
  "Friendship": ["a.friends.making-friends", "a.friends.a-day-with-friends", "a.friends.what-makes-a-friend", "a.friends.disagreements"],
  "Future plans": ["a.future.a-future-goal", "a.places.city-or-small-town"],
  "Games": ["a.free-time.games", "a.free-time.games-and-learning"],
  "Health": ["a.health.healthy-habits", "a.health.sport-in-your-week"],
  "Hobbies and habits / routines": ["a.free-time.weekends", "a.free-time.something-for-fun", "a.growth.daily-routine", "a.health.healthy-habits"],
  "Holidays and customs": ["a.family.special-days", "a.family.a-celebration"],
  "Hometown": ["a.community.a-meeting-place", "a.community.improving-your-area", "a.places.a-place-to-visit"],
  "Languages": ["a.culture.languages", "a.culture.learning-languages"],
  "Music": ["a.culture.music"],
  "Personal Belongings": ["a.growth.a-special-object", "a.growth.things-we-own"],
  "Personal Strengths and Weaknesses": ["a.growth.your-strengths"],
  "Professional Ambitions": ["a.future.a-job-i-would-like", "a.future.choosing-a-career", "a.future.teenagers-and-work"],
  "Reflection on Personal Experiences": ["a.growth.hard-at-first", "a.community.helping-others", "a.places.a-trip-i-remember"],
  "Respect": ["a.friends.respect", "a.friends.respect-at-school"],
  "Role models": ["a.growth.role-models", "a.growth.someone-i-learn-from"],
  "School": ["a.school.homework-load", "a.school.favorite-subject", "a.school.tests-and-grades"],
  "Sports": ["a.health.sport-in-your-week", "a.health.playing-or-watching", "a.health.team-or-individual"],
  "Suggesting Individual/ Community Change": ["a.community.improving-your-area", "a.environment.everyday-choices", "a.environment.less-waste"],
  "Technology": ["a.technology.your-phone", "a.technology.apps-and-websites", "a.technology.social-media", "a.technology.technology-and-studying"],
  "Transportation": ["a.places.getting-around"],
  "Vacations": ["a.places.a-trip-i-remember", "a.places.a-place-to-visit"],
  "Volunteering": ["a.community.helping-others", "a.community.groups-and-clubs"],
};
