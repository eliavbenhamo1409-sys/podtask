/**
 * Part C (response to an audio-visual prompt): the built-in clips and the
 * two question sets of each.
 *
 * The three clips are the ones the product owner chose. Each is a public
 * YouTube video played only through YouTube's own player (`embed_only`):
 * nothing is downloaded, re-uploaded or stored, and no transcript is kept.
 * What a clip row holds about the video is an analysis in our own words: a
 * timeline of what is seen and what is said (a gist, never the narration
 * itself), a summary, the main idea, the facts an answer can rest on and the
 * words worth knowing.
 *
 * How the analyses were made (`analysis_meta`, and VIDEO-LIBRARY.md):
 * - drafted with AI assistance during development, from the captions and
 *   the frames that YouTube's own watch page shows (`captions_and_frames`),
 *   not by the product's analysis service. The audio was not heard
 *   directly;
 * - every event says what is seen at that time, from frames sampled every
 *   five to seven seconds, and what is said there, as a short gist;
 * - where the captions are auto-generated (the first and third clips), a
 *   number heard only in them, neither shown on screen nor stated in the
 *   publisher's own description of the video, is left out of the facts and
 *   of the answer key. A name heard only in them is not used.
 *
 * The form follows the exam as the official documents describe it
 * (COBE-SPECIFICATION.md section 5): one clip, then two sets answered in
 * two separate recordings. The first set asks for basic understanding of
 * what happens, with examples, in about a minute; the second asks for
 * understanding and interpretation: an inference, an opinion, a prediction
 * or a personal reaction. Every question is original. None is taken from
 * the Ministry's example questions for the third clip (the 2021
 * guidelines, S6 p.7) or from the practice questions that teachers' sites
 * publish for the first two.
 *
 * Status. Everything here is an AI draft (`review_status: "ai_draft"`), and
 * unlike Parts A and B nothing here ships published: a clip is published
 * only after an editor has played it in the product's own player
 * (`content.video_playback` records that it plays), and publishing a clip
 * publishes its two sets with it (`publish.ts`). From then on it can be
 * practised on. It reaches a scored simulation only after a person has
 * reviewed and approved the clip and both sets (`content-rules.ts`).
 *
 * Writing rules:
 * - An answer-key element is either open (personal: any reasoned position
 *   meets it) or it is something the clip establishes, with the time range
 *   of the video where it does. Each question of a first set has at least
 *   one element from the clip; a second set has at least one.
 * - The help written for a first set points to where in the clip to look
 *   or listen. It never states the fact an answer needs: in practice the
 *   help is shown on an answer that is scored.
 * - Every event, fact and time lies inside the clip's playback range: the
 *   evaluator and Aria are given the clip's events, and an event the
 *   student was never shown would let an answer be judged against it.
 * - Ids follow file order. Once the library is released, add new clips at
 *   the end and never reorder or remove one.
 */
import type { AnswerKey, EuQuestionSetRow, EuVideoRow, ExpectedElement, QuestionSkill, QuestionSupport, VideoEvent, VideoVocabularyItem } from "../tables.ts";
import type { CefrLevel, UnitLevel } from "../types.ts";
import { draftSetKeywords } from "./keywords.ts";
import { idea } from "./taxonomy.ts";

/** The date every built-in clip and clip set of content version 1 carries (the day the clips were analysed). */
export const BUILTIN_CLIP_DATE = "2026-12-08T00:00:00.000Z";

/** The model that drafted the analyses, recorded in `analysis_meta.model`. */
export const BUILTIN_CLIP_ANALYST = "claude-opus-5-5";

const VIDEO_ID_PREFIX = "e0f00000-0000-4000-a000-";
const CLIP_SET_ID_PREFIX = "e0c00000-0000-4000-a000-";

function positional(prefix: string, n: number, what: string): string {
  if (!Number.isInteger(n) || n < 1) throw new Error(`${what}: ${n} is not a position`);
  return prefix + n.toString(16).padStart(12, "0");
}

/** The fixed id of the n-th built-in clip (1-based, file order). */
export function builtinVideoId(n: number): string {
  return positional(VIDEO_ID_PREFIX, n, "builtinVideoId");
}

/** The fixed id of a built-in clip set: clip n's set 1 is 2n-1, its set 2 is 2n. */
export function builtinClipSetId(n: number): string {
  return positional(CLIP_SET_ID_PREFIX, n, "builtinClipSetId");
}

/** The lead-in of every first set. */
export const PART_C_SET_1_INTRO = "Watch the clip. Then answer two questions about what you saw and heard.";
/** The lead-in of every second set. */
export const PART_C_SET_2_INTRO = "Now answer two more questions about the same clip, this time about what you think.";

/** Evaluator guidance common to every Part C set. */
export const PART_C_GUIDANCE: readonly string[] = [
  "The clip is the reference: an answer is judged against what the clip shows and says (its events and facts), never against outside knowledge. A true fact from outside the clip neither adds to nor takes away from an answer.",
  "Any accurate wording counts. The student is never expected to use the clip's own words, and the alternatives name only some of the valid ways to meet an element.",
  "A detail that contradicts the clip is an inaccuracy. An answer that is inaccurate or not based on the clip may be graded lower in Topic Development; the official documents give no amount.",
  "Both questions of a set are answered in one recording, in any order, and the two answers may be woven together.",
];

/** Added to the guidance of every first set. */
export const PART_C_SET_1_GUIDANCE =
  "First set: basic understanding. The student describes and explains what happens in the clip, with examples from it. Each question needs content the clip establishes.";
/** Added to the guidance of every second set. */
export const PART_C_SET_2_GUIDANCE =
  "Second set: understanding and interpretation. An opinion, a prediction or a reaction is never graded for the position it takes, only for how it is explained and tied to the clip.";

/** An element the clip establishes: what an answer includes, and where in the video (seconds from its start) it is shown or said. */
export function fact(id: string, element: string, from: number, to: number, ...alternatives: string[]): ExpectedElement {
  return { id, element, alternatives, video_time: { from, to }, open: false };
}

/** What an author writes for one set of a clip. */
export interface ClipSetDraft {
  skills: QuestionSkill[];
  questions: [string, string];
  /** Left out, they are drafted from the questions' own words (`keywords.ts`). */
  keywords?: [string[], string[]];
  expected: [ExpectedElement[], ExpectedElement[]];
  notes: [string, string];
  guidance?: string[];
  support: QuestionSupport;
}

/** What an author writes for one clip: the video, its analysis and its two sets. */
export interface ClipDraft {
  key: string;
  title: string;
  source_url: string;
  /** The YouTube video id. */
  provider_ref: string;
  creator: string;
  rights_notes: string;
  official_reference: string | null;
  duration_seconds: number;
  playback_start: number;
  playback_end: number | null;
  cefr_level: CefrLevel;
  levels: UnitLevel[];
  events: VideoEvent[];
  visual_summary: string;
  spoken_summary: string;
  main_idea: string;
  key_facts: string[];
  vocabulary: VideoVocabularyItem[];
  limitations: string[];
  sets: [ClipSetDraft, ClipSetDraft];
}

/** The limitation every built-in analysis shares. */
const DRAFTED =
  "Drafted with AI assistance during development, from the captions and the frames that YouTube's own watch page shows; not produced by the product's analysis service. A person checks every event against the video before approving it.";

/** Turns clip drafts into rows: the clips, and after them their sets (set 1, then set 2, clip by clip). */
export function defineBuiltinClips(drafts: readonly ClipDraft[]): { videos: EuVideoRow[]; sets: EuQuestionSetRow[] } {
  const videos: EuVideoRow[] = [];
  const sets: EuQuestionSetRow[] = [];
  drafts.forEach((draft, index) => {
    const videoId = builtinVideoId(index + 1);
    videos.push({
      id: videoId,
      key: draft.key,
      title: draft.title,
      source_url: draft.source_url,
      provider: "youtube",
      provider_ref: draft.provider_ref,
      creator: draft.creator,
      rights_status: "embed_only",
      rights_notes: draft.rights_notes,
      official_reference: draft.official_reference,
      duration_seconds: draft.duration_seconds,
      playback_start: draft.playback_start,
      playback_end: draft.playback_end,
      cefr_level: draft.cefr_level,
      levels: [...draft.levels],
      transcript: null,
      transcript_status: "not_stored",
      events: draft.events.map((event) => ({ ...event })),
      visual_summary: draft.visual_summary,
      spoken_summary: draft.spoken_summary,
      main_idea: draft.main_idea,
      key_facts: [...draft.key_facts],
      vocabulary: draft.vocabulary.map((item) => ({ ...item })),
      analysis_meta: {
        basis: "captions_and_frames",
        model: BUILTIN_CLIP_ANALYST,
        prompt_version: null,
        analyzed_at: BUILTIN_CLIP_DATE,
        limitations: [DRAFTED, ...draft.limitations],
      },
      availability: null,
      bank: "practice",
      review_status: "ai_draft",
      publication_status: "draft",
      content_version: 1,
      created_by: null,
      reviewed_by: null,
      reviewed_at: null,
      created_at: BUILTIN_CLIP_DATE,
      updated_at: BUILTIN_CLIP_DATE,
    });
    draft.sets.forEach((set, offset) => {
      const no = (offset + 1) as 1 | 2;
      const answerKey: AnswerKey = {
        questions: [
          { expected: set.expected[0], notes: set.notes[0] },
          { expected: set.expected[1], notes: set.notes[1] },
        ],
        guidance: [...PART_C_GUIDANCE, no === 1 ? PART_C_SET_1_GUIDANCE : PART_C_SET_2_GUIDANCE, ...(set.guidance ?? [])],
      };
      sets.push({
        id: builtinClipSetId(2 * index + no),
        key: `c.${draft.key}.set-${no}`,
        part: "C",
        set_no: no,
        video_id: videoId,
        levels: [...draft.levels],
        topic: draft.key,
        skills: [...set.skills],
        intro: no === 1 ? PART_C_SET_1_INTRO : PART_C_SET_2_INTRO,
        questions: [set.questions[0], set.questions[1]],
        keywords: set.keywords ?? draftSetKeywords(set.questions),
        answer_key: answerKey,
        support: set.support,
        sensitive: false,
        bank: "practice",
        origin: "builtin",
        review_status: "ai_draft",
        publication_status: "draft",
        content_version: 1,
        created_by: null,
        reviewed_by: null,
        reviewed_at: null,
        created_at: BUILTIN_CLIP_DATE,
        updated_at: BUILTIN_CLIP_DATE,
      });
    });
  });
  return { videos, sets };
}

/* ------------------------------------------------------------------ */
/* 1. Water Changes Everything (charity: water)                        */
/* ------------------------------------------------------------------ */

const WATER: ClipDraft = {
  key: "water-changes-everything",
  title: "Water Changes Everything",
  source_url: "https://youtu.be/BCHhwxvQqxg",
  provider_ref: "BCHhwxvQqxg",
  creator: "charity: water",
  rights_notes:
    "Published on YouTube by charity: water (channel charitywater) on 2011-04-18: public, with embedding enabled (YouTube oEmbed and the watch page, checked 2026-12-08). Played only through YouTube's own player; nothing is downloaded, re-uploaded or stored, and no transcript is kept. Embeddable is not licensed.",
  official_reference: null,
  duration_seconds: 203,
  playback_start: 0,
  playback_end: null,
  cefr_level: "B1",
  levels: [4, 5],
  events: [
    {
      from: 0,
      to: 13,
      visual: "A blue water drop on light blue rings; brown mud spreads over the screen; a white drop splashes apart on red.",
      spoken: "Water is the most basic need of life, but the world has a real water crisis right now.",
    },
    {
      from: 13,
      to: 23,
      visual: "A brown map of Africa on a light background.",
      spoken: "Nearly a billion people have no clean drinking water, above all in poor parts of Africa, Southeast Asia and Latin America.",
    },
    {
      from: 23,
      to: 38,
      visual: "A dirty drop floats among germs; two drops follow, one with the female sign and one with a small child inside.",
      spoken: "It is a water crisis because water affects everything else: school, health, poverty, and women and children most of all.",
    },
    {
      from: 38,
      to: 50,
      visual: "A family of blue figures next to a '<' sign and a one-dollar bill; then a tap above a glass held in a hand.",
      spoken: "A family in the crisis probably lives on less than a dollar a day, and when they are thirsty there is no tap to turn on.",
    },
    {
      from: 50,
      to: 67,
      visual: "A woman and a child walk through tall dry grass beside a clock and the number 3; a figure fills a container where an animal drinks.",
      spoken: "Women and children go to fetch water instead, many walking up to three hours a day to a swamp, pond or river full of germs.",
    },
    {
      from: 67,
      to: 84,
      visual: "Figures carry containers through the grass; a bar chart with 'COLLECTING WATER' as the longest bar, above cooking, firewood and cleaning.",
      spoken: "That time is lost for learning, earning money or caring for the family; some women spend more time on water than on anything else.",
    },
    {
      from: 84,
      to: 94,
      visual: "A small blue figure alone on a dark background, with faint shapes in the corners.",
      spoken: "The walk is hard and dangerous: the women walk alone under a heavy load of water, and many get hurt or are even attacked.",
    },
    {
      from: 94,
      to: 110,
      visual: "A figure comes home with a container; germs fill a brown screen and the word 'DEATH' appears in large letters.",
      spoken: "The little water they bring home is not clean; its germs cause diarrhea, dehydration and even death, but there is no other choice.",
    },
    {
      from: 110,
      to: 128,
      visual: "A crying mother holds a sick child; then '1 BILLION' in large letters, and 'UNTIL...' beside a green water-point icon.",
      spoken: "Children, and babies most of all, are hit hardest; almost a billion people live like this every day, until they get help.",
    },
    {
      from: 128,
      to: 143,
      visual: "An open book shows a water filter system, then 'THE CLASSIC WELL' with a hand pump; a long winding path ends at a well near a house.",
      spoken: "The crisis can be solved: some answers are new, like water filters, and some are very old, like drilled or hand-dug wells.",
    },
    {
      from: 143,
      to: 170,
      visual: "Figures in the grass, then children playing; a map of France with a clock and the number 40; a pill and a syringe.",
      spoken: "Clean water nearby gives back hours each day for school, work and family; less illness leaves more money for books and uniforms.",
    },
    {
      from: 170,
      to: 203,
      visual: "A girl in a green dress raises her arms; a full classroom; a green '$20' tag; icons joined by lines; the charity's logo.",
      spoken: "A water project near a school brings more girls to class; the clip says twenty dollars gives one person clean water, and asks viewers to join.",
    },
  ],
  visual_summary:
    "A flat animated film with no real footage: simple blue figures, water drops and icons on plain backgrounds. A clean drop turns into brown mud, a map of Africa appears, a family stands next to a one-dollar bill, and a woman and a child walk through tall dry grass to a pond. A bar chart shows collecting water as the biggest daily task, a figure walks alone in the dark, germs and the word 'DEATH' fill the screen, and a mother cries over a sick child under '1 BILLION'. Then the mood turns: an open book shows a water filter and a classic well, a long path is replaced by a well near a house, children play, a map of France appears, a classroom fills with children, a '$20' tag is shown, and the film ends on the charity's logo.",
  spoken_summary:
    "A narrator explains the water crisis: nearly a billion people have no clean drinking water. Using one family as an example, the narrator says that women and children walk for hours to collect dirty water from swamps, ponds and rivers; that this time is lost for school, work and family; that the walk is dangerous; and that the dirty water makes people sick, babies most of all. The second half says the crisis can be solved with filters and wells built close to villages, which give people their time back, improve health, save money and help girls go to school. The film ends by asking viewers to give and to join, because water changes everything.",
  main_idea:
    "Lack of clean water harms almost every part of life (health, school, work and safety, above all for women and children), and simple solutions close to home, such as wells and filters, can change all of it.",
  key_facts: [
    "The clip says nearly a billion people live without clean drinking water ('1 BILLION' is shown on screen).",
    "In the clip, women and children walk up to about three hours a day to fetch water from a swamp, pond or river, and the water they bring is dirty and full of germs.",
    "The clip says the time spent collecting water is lost for school, work and caring for the family; a chart shows collecting water as the biggest daily task.",
    "The clip says the walk for water is dangerous, and that the dirty water causes illnesses such as diarrhea and dehydration, which hit babies hardest.",
    "The solutions shown are new ones, such as water filters, and old ones, such as drilled or hand-dug wells, built close to where people live.",
    "The clip says clean water nearby saves hours every day, means less illness and more money for books and school uniforms, and brings more girls to school; it ends by asking for twenty dollars per person ('$20' on screen).",
  ],
  vocabulary: [
    { term: "crisis", meaning: "a very serious problem that needs action now", at: 6 },
    { term: "faucet", meaning: "a tap: what you turn to get water at a sink (American English)", at: 45 },
    { term: "germs", meaning: "tiny living things that can make people ill", at: 64 },
    { term: "contaminated", meaning: "made dirty or harmful, for example by germs", at: 100 },
    { term: "dehydration", meaning: "when the body does not have enough water", at: 104 },
    { term: "solvable", meaning: "possible to solve", at: 128 },
    { term: "filtration", meaning: "cleaning water by passing it through something that holds back dirt and germs", at: 134 },
    { term: "well", meaning: "a deep hole dug in the ground to reach water", at: 136 },
    { term: "workforce", meaning: "all the people who work in a country or a company", at: 161 },
    { term: "attendance", meaning: "how many people come to something, for example to school", at: 175 },
  ],
  limitations: [
    "The audio was not heard directly: what is said comes from YouTube's auto-generated English captions.",
    "Frames were sampled about every five seconds; a shorter moment may be missing.",
    "Numbers heard only in the auto-generated captions, and not shown on screen, are left out of the facts and of the answer key.",
    "The figures are the charity's own claims from 2011, when the film was published. The questions ask what the clip says, not whether the figures are still current.",
  ],
  sets: [
    {
      skills: ["comprehension", "description", "explanation"],
      questions: [
        "Describe what the women and children in the clip have to do every day to get water.",
        "According to the clip, why is this daily task such a big problem for them? Give two reasons.",
      ],
      keywords: [
        ["women and children", "have to do", "every day", "get water"],
        ["why", "daily task", "big problem", "two reasons"],
      ],
      expected: [
        [
          fact(
            "q1.walk",
            "Says they walk a long way, up to about three hours a day, to get water",
            50,
            67,
            "Says they go far from home on foot to fetch water",
            "Says they have no tap at home, so they must walk to get water",
          ),
          fact(
            "q1.source",
            "Says the water comes from a swamp, a pond or a river, where it lies in the open",
            50,
            67,
            "Says the water they fetch is dirty or full of germs",
            "Says people take water from the same place where animals drink",
          ),
          fact("q1.carry", "Says they carry the heavy water back home, often alone", 84, 94, "Says the way back is hard or dangerous"),
        ],
        [
          fact(
            "q2.time",
            "Says the hours spent on water are lost for school, learning, work or the family",
            67,
            84,
            "Says children cannot go to school because they are collecting water",
            "Says the women cannot earn money or look after their family",
          ),
          fact("q2.danger", "Says the walk is dangerous: the women walk alone and some get hurt or attacked", 84, 94, "Says carrying the heavy water hurts them"),
          fact(
            "q2.illness",
            "Says the dirty water makes people sick, children and babies most of all",
            94,
            128,
            "Says the water can cause diarrhea or dehydration",
            "Says people can die because of the dirty water",
          ),
        ],
      ],
      notes: [
        "A full answer describes the trip for water with at least two details from the clip. The exact number of hours is not required: 'many hours' or 'very far' is accurate.",
        "Two reasons are asked. Any two of the three elements make a full answer; one reason explained well is a partial answer.",
      ],
      support: {
        simpler: [
          "How do the women and children in the clip get water every day?",
          "Why is getting water this way bad for them? Say two reasons.",
        ],
        ideas: [
          "Watch the part where a woman and a child walk through the tall grass.",
          "Listen to what the clip says they cannot do while they are busy with water.",
          "Listen to what happens on the way home, and when the family drinks the water.",
        ],
        language: ["Every day, they have to…", "First…, then…", "The clip shows that…", "One reason is that…", "Another problem is that…", "to fetch", "to carry", "on the way"],
      },
    },
    {
      skills: ["interpretation", "opinion", "justification", "examples"],
      questions: [
        "Why do you think the film is called 'Water Changes Everything'? Explain, and give examples from the clip.",
        "The film ends by asking viewers to help. Do you think it would make people your age want to do something? Explain your opinion.",
      ],
      keywords: [
        ["why", "film", "Water Changes Everything", "examples"],
        ["film ends", "asking viewers to help", "people your age", "want to do something", "opinion"],
      ],
      expected: [
        [
          fact(
            "q1.changes",
            "Explains that clean water changes many other parts of life, not only what people drink",
            143,
            203,
            "Says that with water close by, people get their time back for school and work",
            "Says clean water means better health and money for other needs",
          ),
          fact(
            "q1.example",
            "Gives at least one example from the clip of something that changes when clean water is near",
            143,
            203,
            "Children, and girls especially, can go to school",
            "Families spend less on medicine and more on books or uniforms",
            "Women can work or start a business",
          ),
        ],
        [
          idea("q2.position", "Takes a position on whether the film would move young people to act", "Says it depends on the person", "Says it would convince some people and not others"),
          idea(
            "q2.reason",
            "Supports the position with something in the film, such as its pictures, its numbers or its message",
            "Supports it with what would or would not move them personally",
            "Suggests what young people could do besides giving money",
          ),
        ],
      ],
      notes: [
        "The title is open to interpretation. Any reading the clip supports is valid, including a critical one, as long as an example from the clip backs it.",
        "Any position is valid, including 'no'. The opinion is never graded, only how it is explained; a reason taken from the film shows that it was understood.",
      ],
      support: {
        simpler: [
          "The name of the film is 'Water Changes Everything'. Why? Give examples from the clip.",
          "At the end, the film asks people to help. Would it make young people help? Why or why not?",
        ],
        ideas: [
          "Think about what is different in the second half of the film.",
          "Think about the people in the film when the water is close to home.",
          "Think about whether the pictures and the numbers stay in your mind.",
        ],
        language: [
          "I think the title means that…",
          "For example, in the clip…",
          "Without clean water,…",
          "With clean water close by,…",
          "In my opinion, the film would / would not…",
          "It could convince people because…",
          "to make a difference",
          "to raise money",
        ],
      },
    },
  ],
};

/* ------------------------------------------------------------------ */
/* 2. The surprising reason zebras have stripes (TED-Ed)               */
/* ------------------------------------------------------------------ */

const ZEBRAS: ClipDraft = {
  key: "zebra-stripes",
  title: "The surprising reason zebras have stripes",
  source_url: "https://youtu.be/QJB0nmEjbDY",
  provider_ref: "QJB0nmEjbDY",
  creator: "TED-Ed (lesson by Cella Wright, directed by Sharon Colman)",
  rights_notes:
    "Published on YouTube by TED-Ed on 2024-09-03: public, with embedding enabled (YouTube oEmbed and the watch page, checked 2026-12-08). Played only through YouTube's own player, from 1:35 to 4:33; nothing is downloaded, re-uploaded or stored, and no transcript is kept. Embeddable is not licensed.",
  official_reference: null,
  duration_seconds: 354,
  playback_start: 95,
  playback_end: 273,
  cefr_level: "B2",
  levels: [5],
  events: [
    {
      from: 95,
      to: 108,
      visual: "A zebra under the word 'Equus', then a family tree: horses and wild asses on two branches, the zebra on a branch of its own.",
      spoken: "To understand zebras, the narrator starts with the big picture: they belong to the same family as horses and donkeys.",
    },
    {
      from: 108,
      to: 120,
      visual: "A map of Africa with three zebras labelled 'Grevy's Zebra', 'Plains Zebra' and 'Mountain Zebra'.",
      spoken: "In Africa they became three species, living in herds in eastern and southern Africa, eating grass and escaping fierce predators.",
    },
    {
      from: 120,
      to: 142,
      visual: "Speech bubbles filled with stripes and spots; zebra heads joined in a network; a plain horse and a spotted horse.",
      spoken: "Not every idea about the stripes holds up: a social role is unlikely, since other horse relatives recognise each other without stripes.",
    },
    {
      from: 142,
      to: 161,
      visual: "A zebra between a hot sun and ice crystals; red and blue arrows turning in a circle; a big question mark.",
      spoken: "Another idea was that stripes cool zebras with small air currents, but measurements around sunlit zebra skins found no such effect.",
    },
    {
      from: 161,
      to: 176,
      visual: "A zebra among black-and-white tree trunks, almost disappearing.",
      spoken: "Many wondered if the stripes hide zebras or confuse predators, like a tangle of tree trunks or a body with no clear edges.",
    },
    {
      from: 176,
      to: 200,
      visual: "Grey shapes of a tree, a zebra, a bush and a rock; simple animal outlines; rows and rows of zebras.",
      spoken: "But lions and hyenas probably see zebras as grey until they are close, can see their outline anyway, and catch zebras often.",
    },
    {
      from: 200,
      to: 220,
      visual: "One zebra alone; a close-up of skin with short hairs and a fly coming in with its long mouthpart; then wavy black stripes.",
      spoken: "The promising idea is about biting flies: zebras have shorter hair than other grazers nearby, so flies may bite them more easily.",
    },
    {
      from: 220,
      to: 233,
      visual: "Horses in coats with stripes and checks, and a horse in a plain grey coat with flies around it.",
      spoken: "In one experiment, a kind of biting fly avoided horses in striped or checked coats more than horses in plain grey ones.",
    },
    {
      from: 233,
      to: 246,
      visual: "A plain horse, a zebra and a horse in a zebra-print coat; flies circle all three, but many more sit on the plain horse.",
      spoken: "In another, flies circled horses, zebras and horses in zebra print equally, but landed on striped areas only about a quarter as often.",
    },
    {
      from: 246,
      to: 258,
      visual: "A close-up of a zebra's striped back, with a fly coming in to land.",
      spoken: "Flies also flew at zebras faster and did not slow down as usual, so they overshot and crash-landed.",
    },
    {
      from: 258,
      to: 273,
      visual: "Black and white rings around a small figure; a herd of zebras, some circled in blue and some in red.",
      spoken: "Stripes seem to disturb how flies use what they see to land, so the flies get fewer chances to drink blood and spread disease.",
    },
  ],
  visual_summary:
    "A hand-drawn animation on a parchment background, from the middle chapters of the lesson. A zebra under the word 'Equus' leads to a family tree of horses, wild asses and zebras, then to a map of Africa with Grevy's, plains and mountain zebras. Each rejected idea gets a picture: speech bubbles with stripes and spots and a network of zebra heads (a social role), a zebra between a sun and ice crystals with turning arrows (cooling), a zebra hidden among striped tree trunks and then grey silhouettes (hiding from predators). The fly idea follows: short hairs and a biting fly, horses in striped, checked and plain coats, flies over a horse, a zebra and a horse in zebra print, a fly landing on striped skin, and black and white rings.",
  spoken_summary:
    "The narrator asks why zebras have stripes. Zebras belong to the horse family and live as three species in eastern and southern Africa. Several ideas are tested and rejected: that stripes help zebras recognise each other (other horse relatives manage without them), that they cool zebras (no cooling air currents were measured) and that they hide zebras or confuse predators (lions probably see them as grey from far away, and catch them often). The best-supported idea is protection from biting flies: zebras have short hair, and experiments show that flies avoid striped coats, land on stripes far less often and crash-land on them, probably because the pattern confuses the way they see.",
  main_idea:
    "Scientists tested many explanations for zebra stripes. Most did not hold up, and the best-supported one is that the stripes confuse biting flies, so the flies land and bite less.",
  key_facts: [
    "Zebras belong to the same family as horses and donkeys; there are three zebra species today, living in herds in eastern and southern Africa.",
    "The idea that stripes help zebras recognise each other is unlikely: other members of the horse family recognise each other without stripes.",
    "The cooling idea failed: when scientists measured the air around sunlit zebra skins, they found no cooling air currents.",
    "Hiding from predators or confusing them is unlikely: lions and hyenas probably see zebras as grey until they are close, and lions catch zebras often.",
    "In experiments, biting flies avoided horses in striped or checked coats, and landed on striped areas only about a quarter as often.",
    "Flies came at the stripes too fast and crash-landed. Stripes seem to disturb how flies use their eyes to land, so zebras get fewer bites and fewer diseases.",
  ],
  vocabulary: [
    { term: "lineage", meaning: "a line of animals or people that come from the same ancestors", at: 106 },
    { term: "species", meaning: "a group of animals or plants of the same kind", at: 109 },
    { term: "predator", meaning: "an animal that hunts and eats other animals", at: 117 },
    { term: "hypothesis", meaning: "an idea that scientists test to find out whether it is true", at: 128 },
    { term: "camouflage", meaning: "colours or patterns that help an animal hide", at: 163 },
    { term: "outline", meaning: "the line around the edge of a shape", at: 186 },
    { term: "grazer", meaning: "an animal that eats grass", at: 208 },
    { term: "proboscis", meaning: "the long tube-shaped mouthpart that some insects feed with", at: 213 },
    { term: "decelerate", meaning: "to slow down", at: 251 },
    { term: "overshoot", meaning: "to go past the place you were aiming for", at: 254 },
  ],
  limitations: [
    "The audio was not heard directly: what is said comes from the publisher's own English captions.",
    "Frames were sampled about every five to seven seconds; a shorter moment may be missing.",
    "Only 1:35 to 4:33 is analysed. The rest of the lesson is outside the playback range and is not described here.",
    "The playback range is a proposal: the whole lesson runs 5:54, and official clips are segments of about three minutes. The reviewer confirms it or changes it.",
  ],
  sets: [
    {
      skills: ["comprehension", "description", "explanation", "examples"],
      questions: [
        "Which of the ideas about the stripes fail in the clip? Describe two of them, and say what shows that each one fails.",
        "Now describe the explanation that the clip finds most convincing. What did the experiments with flies show? Give examples.",
      ],
      keywords: [
        ["ideas about the stripes", "fail", "describe two", "what shows", "each one fails"],
        ["explanation", "most convincing", "experiments with flies", "examples"],
      ],
      expected: [
        [
          fact(
            "q1.social",
            "Recognising each other: fails because other members of the horse family recognise each other without stripes",
            120,
            142,
            "Says every zebra has its own pattern, but horses and donkeys know each other without one",
          ),
          fact(
            "q1.cooling",
            "Keeping cool: fails because measurements around sunlit zebra skins showed no cooling air currents",
            142,
            161,
            "Says scientists checked the air moving around zebra skins in the sun and found no effect",
          ),
          fact(
            "q1.hiding",
            "Hiding from or confusing predators: fails because lions and hyenas probably see zebras as grey from far away, see their outline anyway and catch them often",
            161,
            200,
            "Says predators can also hear and smell zebras when they are close",
            "Says lions catch zebras too often to be confused by the stripes",
          ),
        ],
        [
          fact(
            "q2.flies",
            "Says the stripes protect zebras from biting flies",
            200,
            220,
            "Says the stripes make it hard for flies to land and bite",
            "Mentions that zebras' short hair makes them easy for flies to bite",
          ),
          fact(
            "q2.coats",
            "Describes the experiment in which flies avoided horses wearing striped or checked coats more than horses in plain grey coats",
            220,
            233,
            "Says flies stayed away from horses dressed in patterned covers",
          ),
          fact(
            "q2.landing",
            "Describes that flies circled all the animals equally but landed on striped areas much less, and crashed when they tried",
            233,
            258,
            "Says flies landed on stripes only about a quarter as often",
            "Says flies came in too fast and did not slow down",
          ),
        ],
      ],
      notes: [
        "Two explanations are asked, each with what shows it fails. Any two of the three make a full answer; naming an idea without its reason is a partial answer.",
        "The explanation with at least one experiment and its result answers the question; more detail develops it. The exact fraction is not required.",
      ],
      support: {
        simpler: [
          "Which ideas about the stripes are wrong, says the clip? Why are they wrong? Talk about two of them.",
          "What is the best answer in the clip? What happened in the tests with the flies?",
        ],
        ideas: [
          "Listen again to the middle of the clip, where the ideas are tested one by one.",
          "Watch the part with the horses wearing coats.",
          "Watch what the flies do when they come close to the stripes.",
        ],
        language: ["One idea was that…, but…", "This does not work because…", "Scientists found that…", "In one experiment,…", "The results showed that…", "to land", "to avoid", "a pattern"],
      },
    },
    {
      skills: ["interpretation", "opinion", "justification", "reflection"],
      questions: [
        "The scientists in the clip tested each idea instead of simply accepting it. What does this teach us about how science works? Explain, using the clip.",
        "Did the clip convince you that the stripes are there because of the flies? Explain, and say which piece of evidence was the strongest for you.",
      ],
      keywords: [
        ["scientists", "tested each idea", "instead of simply accepting", "teach us", "how science works"],
        ["convince you", "stripes", "because of the flies", "which piece of evidence", "strongest"],
      ],
      expected: [
        [
          idea(
            "q1.lesson",
            "Says what this shows about science: ideas are checked against evidence and dropped when it does not support them",
            "Says an idea that sounds right can still turn out to be wrong",
            "Says science changes its answer when new tests show something else",
          ),
          fact(
            "q1.example",
            "Supports it with an idea from the clip that was tested and dropped, or one that the tests supported",
            120,
            273,
            "The cooling idea, dropped after air movement was measured",
            "The fly idea, supported by the experiments with horses and coats",
          ),
        ],
        [
          idea("q2.position", "Says whether the clip convinced them, fully, partly or not at all", "Says the fly explanation is likely but not proven", "Says they would want more experiments first"),
          fact(
            "q2.evidence",
            "Names a piece of evidence that the clip gives for the fly explanation and says why it is strong or weak",
            200,
            273,
            "The horses in striped or checked coats",
            "Flies landing on stripes far less often",
            "Flies crash-landing on stripes",
          ),
        ],
      ],
      notes: [
        "The lesson drawn is the student's own; it has to be supported by something the clip shows.",
        "Being convinced or not is equally valid. What is judged is how the position is supported by the evidence in the clip.",
      ],
      support: {
        simpler: [
          "The scientists tested every idea. What can we learn from that about science? Use the clip.",
          "Do you believe the answer the clip gives? Which proof was the best for you?",
        ],
        ideas: [
          "Think about what happened to the ideas that did not pass the tests.",
          "Think about a time when a first guess turned out to be wrong.",
          "Think about which experiment you can picture most clearly.",
        ],
        language: [
          "This shows that scientists…",
          "Instead of just believing…, they…",
          "I was / wasn't convinced because…",
          "The strongest evidence for me was…",
          "evidence",
          "to prove",
          "to test an idea",
          "a theory",
        ],
      },
    },
  ],
};

/* ------------------------------------------------------------------ */
/* 3. Hearing for the First Time (ABC News)                            */
/* ------------------------------------------------------------------ */

const HEARING: ClipDraft = {
  key: "hearing-for-the-first-time",
  title: "Hearing for the First Time",
  source_url: "https://www.youtube.com/watch?v=YcvzsSyuMRk&t=8s",
  provider_ref: "YcvzsSyuMRk",
  creator: "ABC News",
  rights_notes:
    "Published on YouTube by ABC News on 2013-06-20: public, with embedding enabled (YouTube oEmbed and the watch page, checked 2026-12-08). Played only through YouTube's own player, from 0:08 to the end; nothing is downloaded, re-uploaded or stored, and no transcript is kept. Embeddable is not licensed.",
  official_reference:
    "Named as an example audio-visual clip, with this link starting at 0:08, in the Ministry of Education's 2021 COBE guidelines, p.7 (OFFICIAL-SOURCES.md, S6, superseded). It is not official exam material.",
  duration_seconds: 121,
  playback_start: 8,
  playback_end: null,
  cefr_level: "B1",
  levels: [4, 5],
  events: [
    {
      from: 8,
      to: 15,
      visual: "A title card reads 'DADDY LOVES YOU' in large letters.",
      spoken: "The reporter introduces a moment many people are talking about: a three-year-old boy who had never heard his father's voice.",
    },
    {
      from: 15,
      to: 31,
      visual: "The boy on his father's lap in a clinic; a banner: 'BREAKTHROUGH - CHILD HEARS PARENT'S VOICE FOR FIRST TIME'; the boy points up.",
      spoken: "His father says 'Daddy loves you' again and again, and the boy reacts and points as he hears sound for the first time.",
    },
    {
      from: 31,
      to: 39,
      visual: "The father leans close to the boy, who wears a small device on the side of his head.",
      spoken: "The boy was born without the nerves that carry sound from the ears; now he watches his father closely.",
    },
    {
      from: 39,
      to: 54,
      visual: "The boy looks at a picture book on the table while his father points at it.",
      spoken: "The father keeps talking to him; the boy turns back to his book and points to a picture when his father asks.",
    },
    {
      from: 54,
      to: 62,
      visual: "The father faces the boy and gestures; the boy looks at him seriously.",
      spoken: "The father asks if he can hear Daddy, and the people in the room recognise the moment.",
    },
    {
      from: 62,
      to: 77,
      visual: "The father smiles widely; the boy sits at a table with picture cards spread out.",
      spoken: "At first it was almost too much for the boy; his mother still remembers the joy, relief and excitement as if it had just happened.",
    },
    {
      from: 77,
      to: 86,
      visual: "An old photo of a woman holding a baby; then hands hold a model of a brain, a pen pointing at its lower part.",
      spoken: "Because those nerves were missing, an ear implant he got as a baby did not help, so doctors tried a new kind of brain surgery.",
    },
    {
      from: 86,
      to: 102,
      visual: "An animation ('ABC News Virtual View') of a see-through head; a small green strip is placed on the brain stem.",
      spoken: "The operation is so rare that he is the first child in the US to have it: surgeons skip the ears and put a tiny device on the brain stem.",
    },
    {
      from: 102,
      to: 109,
      visual: "The boy asleep in a hospital bed, a bandage around his head, a brown teddy bear beside him.",
      spoken: "The operation was long, and he stayed in hospital for weeks, sleeping with his teddy bear.",
    },
    {
      from: 109,
      to: 121,
      visual: "The boy outdoors among trees, close to the camera; then back in the clinic on his father's lap.",
      spoken: "His mother says he has changed and notices more of what goes on around him; his parents know the first words he ever heard.",
    },
  ],
  visual_summary:
    "A TV news report. It opens on a title card, 'DADDY LOVES YOU', then shows a small boy on his father's lap in a clinic (UNC School of Medicine) under the banner 'BREAKTHROUGH - CHILD HEARS PARENT'S VOICE FOR FIRST TIME'. The boy wears a small device on the side of his head; he points, looks at a picture book and watches his father talk to him. An old photo shows a woman holding a baby. A doctor's hands show a model of a brain, and an animation ('ABC News Virtual View') shows a device placed on the brain stem. The boy is then seen asleep in a hospital bed with a bandage and a teddy bear, outdoors, and back on his father's lap.",
  spoken_summary:
    "A news report tells the story of a three-year-old boy who hears his father's voice for the first time. He was born without the nerves that carry sound from the ears to the brain, so an ear implant did not help him. Doctors tried a rare new operation: surgeons placed a tiny device directly on the part of the brain stem that handles sound, skipping the ears. The report shows the moment his father says 'Daddy loves you' and the boy reacts. His mother remembers the joy, relief and excitement of that day and says he has changed; his parents will always know the first words he heard.",
  main_idea:
    "A rare brain operation let a three-year-old boy, born unable to hear, hear his father's voice for the first time: a moment that changed life for the whole family.",
  key_facts: [
    "The boy is three years old (the publisher's description of the video says so) and hears his father's voice for the first time (the on-screen banner says so).",
    "He was born without the nerves that carry sound from the ears, so an ordinary ear implant did not help him.",
    "Doctors used a rare new operation: a tiny device was placed directly on the brain stem, going around the ears (shown in an animation).",
    "The first words he heard were his father's 'Daddy loves you', shown on a title card at the start of the report.",
    "After the operation he stayed in hospital for some time, sleeping with a teddy bear.",
    "His mother remembers the day with joy, relief and excitement, and says he now notices much more of what goes on around him.",
  ],
  vocabulary: [
    { term: "breakthrough", meaning: "an important new discovery or success", at: 24 },
    { term: "nerves", meaning: "thin threads in the body that carry signals to and from the brain", at: 33 },
    { term: "overwhelming", meaning: "very strong, almost too strong to handle", at: 72 },
    { term: "implant", meaning: "a device that doctors put inside the body", at: 80 },
    { term: "experimental", meaning: "new and still being tested", at: 82 },
    { term: "procedure", meaning: "a medical operation or treatment", at: 83 },
    { term: "bypass", meaning: "to go around something instead of through it", at: 90 },
    { term: "surgeon", meaning: "a doctor who does operations", at: 92 },
    { term: "brain stem", meaning: "the lowest part of the brain, which joins it to the spinal cord", at: 96 },
    { term: "transformed", meaning: "completely changed", at: 112 },
  ],
  limitations: [
    "The audio was not heard directly: what is said comes from YouTube's auto-generated English captions, and one answer heard in the clinic could not be told apart from the other voices.",
    "Frames were sampled about every five to seven seconds; a shorter moment may be missing.",
    "Numbers heard only in the auto-generated captions (the boy's age when he got the ear implant, how long the operation and the hospital stay took) are left out of the facts and of the answer key.",
    "The boy's age, three, is heard in the report and also stated in the publisher's own description of the video on YouTube; that description is the source relied on.",
    "The boy's name is heard in the captions but never shown on screen, so it is not used.",
    "The first eight seconds (a news anchor's introduction) are outside the playback range, as in the link the Ministry's 2021 guidelines give.",
  ],
  sets: [
    {
      skills: ["comprehension", "description", "explanation"],
      questions: [
        "What was the boy's problem, and what did the doctors do to help him? Explain.",
        "Describe the moment in the clinic when he hears his father. What does his father say, and how does the boy react?",
      ],
      keywords: [
        ["boy's problem", "doctors", "help him"],
        ["moment in the clinic", "hears his father", "his father say", "the boy react"],
      ],
      expected: [
        [
          fact(
            "q1.problem",
            "Says the boy could not hear: he was born without the nerves that carry sound",
            31,
            39,
            "Says he was born deaf",
            "Says he had never heard his father's voice",
          ),
          fact("q1.implant", "Says an earlier ear implant did not help him", 77, 86, "Says the usual treatment did not work for him"),
          fact(
            "q1.operation",
            "Says doctors did a rare brain operation and put a small device on the brain stem, going around the ears",
            77,
            102,
            "Says surgeons put a tiny device or chip in his brain",
            "Says he had an operation on his brain so that he could hear",
          ),
        ],
        [
          fact(
            "q2.words",
            "Says his father tells him that Daddy loves him",
            8,
            31,
            "Says the father keeps repeating the same loving words",
            "Says the father talks to him and says he loves him",
          ),
          fact(
            "q2.reaction",
            "Describes how the boy reacts: he notices the sound, points, watches his father and responds when asked",
            15,
            62,
            "Says he looks surprised or serious",
            "Says he points to a picture in the book when his father asks",
            "Says he understands that he can hear",
          ),
        ],
      ],
      notes: [
        "The problem and the operation make a full answer. The earlier implant and medical words such as 'brain stem' are not required.",
        "Both parts are asked: the father's words and the boy's reaction. Any reaction the clip shows counts; 'happy' or 'excited' is a fair reading, and the clip also shows him serious at first.",
      ],
      support: {
        simpler: ["Why couldn't the boy hear? What did the doctors do?", "What happens when the boy hears his father for the first time? What does his father say?"],
        ideas: [
          "Listen to what the reporter says about how the boy was born.",
          "Watch the drawing of the head and the brain.",
          "Watch the boy's face and hands when his father talks to him.",
        ],
        language: ["The boy was born…", "The doctors decided to…", "After the operation,…", "When his father said…, the boy…", "to hear", "an operation", "a device"],
      },
    },
    {
      skills: ["interpretation", "opinion", "explanation", "future_planning"],
      questions: [
        "Why do you think a news channel chose to report on this story? Explain, using what you saw in the clip.",
        "Imagine the boy ten years from now. How do you think his life will be different because of this day? Explain.",
      ],
      keywords: [
        ["why", "news channel", "report on this story", "what you saw"],
        ["imagine", "ten years from now", "his life", "different", "because of this day"],
      ],
      expected: [
        [
          idea(
            "q1.reason",
            "Gives a reason why the story is news",
            "Says it is a medical first",
            "Says it is a moving moment for a family",
            "Says it gives hope to other families",
          ),
          fact(
            "q1.clip",
            "Supports the reason with something from the clip, such as the 'breakthrough' banner, the rare operation or the father's words",
            15,
            102,
            "Mentions that he is the first child in the US to have this operation",
            "Mentions how emotional the moment is for the family",
          ),
        ],
        [
          idea("q2.prediction", "Makes a prediction about the boy's life in the future", "Says he may go to school and talk with other children", "Says he may still need help or more treatment"),
          idea("q2.link", "Links the prediction to what the operation changed: that he can hear", "Links it to how his mother says he has already changed"),
        ],
      ],
      notes: [
        "Any reasoned answer is valid; it has to rest on something the clip shows or says.",
        "A prediction cannot be wrong: it is judged by how it is explained. A cautious answer (he may still face difficulties) is as valid as a hopeful one.",
      ],
      support: {
        simpler: ["Why is this story on the news? Use the clip to explain.", "Think about the boy in ten years. What will be different in his life? Why?"],
        ideas: [
          "Think about the words written on the screen during the report.",
          "Think about how rare the operation is.",
          "Think about school, friends, music or talking on the phone.",
        ],
        language: [
          "I think this story is on the news because…",
          "The clip shows that…",
          "In ten years, he will probably…",
          "Because he can hear, he will be able to…",
          "It might still be hard for him to…",
          "amazing",
          "hope",
          "a medical first",
        ],
      },
    },
  ],
};

/* ------------------------------------------------------------------ */
/* The library                                                         */
/* ------------------------------------------------------------------ */

const BUILT = defineBuiltinClips([WATER, ZEBRAS, HEARING]);

/** The built-in clips, in file order. */
export const PART_C_VIDEOS: readonly EuVideoRow[] = BUILT.videos;
/** Their sets: set 1 and set 2 of each clip, clip by clip. */
export const PART_C_SETS: readonly EuQuestionSetRow[] = BUILT.sets;
