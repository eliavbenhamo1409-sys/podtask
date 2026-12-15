/**
 * The six default assessment criteria (spec §4) and their default analytic
 * performance descriptors (four levels).
 *
 * Grounding in the literature (see docs/platform/PEDAGOGY.md):
 *   - analytic rubrics with explicit level descriptors improve scoring
 *     consistency and make expectations transparent (Jönsson & Svingby, 2007);
 *   - every criterion names the EVIDENCE that supports a claim about the
 *     learner (Evidence-Centered Design, Mislevy, Almond & Lukas, 2003);
 *   - Bloom levels follow the revised taxonomy (Anderson & Krathwohl, 2001).
 *
 * The wording of the descriptors and the four-level scale are PRODUCT
 * decisions awaiting pedagogical validation; they are not Ministry of
 * Education descriptors. Changing them is a new ENGINE version.
 */
import type { CriterionDefinition, CriterionKey, LocalizedText, PerformanceLevel } from "./types.ts";

export const LEVEL_LABELS: Record<PerformanceLevel, LocalizedText> = {
  1: { he: "בסיסי", en: "Beginning" },
  2: { he: "מתפתח", en: "Developing" },
  3: { he: "טוב", en: "Proficient" },
  4: { he: "מצוין", en: "Excellent" },
};

function levels(
  d: Record<PerformanceLevel, LocalizedText>,
): CriterionDefinition["levels"] {
  return ([1, 2, 3, 4] as const).map((level) => ({ level, label: LEVEL_LABELS[level], descriptor: d[level] }));
}

export const CRITERIA: readonly CriterionDefinition[] = [
  {
    key: "knowledge",
    label: { he: "ידע ובקיאות", en: "Knowledge and command" },
    short: { he: "היכרות עם תוכני העבודה ופרטיה המהותיים", en: "Familiarity with the work's content and key details" },
    description: {
      he: "היכרות עם תוכני העבודה, מושגים, פרטים מהותיים, טענות, עובדות ורכיבים משמעותיים בתוצר.",
      en: "Familiarity with the work's content, concepts, substantive details, claims, facts and significant components.",
    },
    evidenceFocus: {
      he: "עובדות, מושגים, שמות, אירועים, טענות ונתונים מתוך העבודה, ודיוקם.",
      en: "Facts, concepts, names, events, claims and data from the work, and their accuracy.",
    },
    bloom: ["remember", "understand"],
    levels: levels({
      1: {
        he: "מזכיר/ה מעט פרטים מהעבודה; טעויות או בלבול בעובדות ובמושגים מרכזיים.",
        en: "Recalls few details of the work; errors or confusion about central facts and concepts.",
      },
      2: {
        he: "מכיר/ה חלק מהתכנים המרכזיים; הפרטים חלקיים או לא מדויקים.",
        en: "Knows some of the central content; details are partial or imprecise.",
      },
      3: {
        he: "מכיר/ה את רוב התכנים המהותיים ומציג/ה פרטים נכונים ורלוונטיים.",
        en: "Knows most of the substantive content and gives correct, relevant details.",
      },
      4: {
        he: "בקיאות מלאה ומדויקת בתכני העבודה, כולל פרטים מהותיים מחלקים שונים שלה.",
        en: "Full, precise command of the work, including substantive details from different parts of it.",
      },
    }),
  },
  {
    key: "understanding",
    label: { he: "הבנה והעמקה", en: "Understanding and depth" },
    short: { he: "הסבר במילים עצמאיות, קישור, נימוק והסקה", en: "Explaining in own words, connecting, reasoning, inferring" },
    description: {
      he: "יכולת להסביר רעיונות במילים עצמאיות, לקשר בין חלקים שונים בעבודה, לנמק, לפרש ולהסיק מסקנות.",
      en: "Explaining ideas in one's own words, connecting different parts of the work, reasoning, interpreting and drawing conclusions.",
    },
    evidenceFocus: {
      he: "הסבר של 'איך' ו'למה' במילים של הלומד/ת, קשרים בין חלקי העבודה, פרשנות ומסקנות.",
      en: "Explanations of how and why in the learner's own words, links between parts of the work, interpretation and conclusions.",
    },
    bloom: ["understand", "apply", "analyze"],
    levels: levels({
      1: {
        he: "חוזר/ת על ניסוחים מהעבודה בלי להסביר; קשרים בין רעיונות חסרים.",
        en: "Repeats the work's wording without explaining; links between ideas are missing.",
      },
      2: {
        he: "מסביר/ה רעיונות באופן חלקי; קישורים בודדים ולא מבוססים.",
        en: "Explains ideas partially; few, unsupported connections.",
      },
      3: {
        he: "מסביר/ה רעיונות מרכזיים במילים שלו/ה ומקשר/ת בין חלקים בעבודה.",
        en: "Explains the main ideas in own words and connects parts of the work.",
      },
      4: {
        he: "הסבר עמוק ומנומק, קישורים בין חלקים שונים ופרשנות עצמאית המובילה למסקנות.",
        en: "Deep, reasoned explanation, connections across parts and independent interpretation leading to conclusions.",
      },
    }),
  },
  {
    key: "process",
    label: { he: "תהליך הלמידה ומעורבות אישית", en: "Learning process and personal engagement" },
    short: { he: "בחירות, שיטות, אתגרים ותרומה אישית", en: "Choices, methods, challenges and personal contribution" },
    description: {
      he: "יכולת להסביר את תהליך העבודה, הבחירות שבוצעו, התרומה האישית, שיטות העבודה, האתגרים וההחלטות לאורך הדרך.",
      en: "Explaining how the work was done: choices, personal contribution, methods, challenges and decisions along the way.",
    },
    evidenceFocus: {
      he: "תיאור קונקרטי של שלבים, שיקולים, החלטות, מקורות או שיטות, ואתגר שנפתר.",
      en: "A concrete account of steps, considerations, decisions, sources or methods, and a challenge that was handled.",
    },
    bloom: ["understand", "analyze"],
    levels: levels({
      1: {
        he: "מתקשה לתאר כיצד העבודה נעשתה.",
        en: "Struggles to describe how the work was done.",
      },
      2: {
        he: "מתאר/ת שלבים כלליים, בלי להסביר בחירות והחלטות.",
        en: "Describes general steps without explaining choices and decisions.",
      },
      3: {
        he: "מתאר/ת את התהליך, השיטות והחלטות מרכזיות, כולל אתגר ממשי.",
        en: "Describes the process, methods and main decisions, including a real challenge.",
      },
      4: {
        he: "מתאר/ת תהליך מפורט, מנמק/ת בחירות ושיקולים ומראה מעורבות אישית ברורה לאורך הדרך.",
        en: "Gives a detailed account, justifies choices and considerations and shows clear personal engagement throughout.",
      },
    }),
    fairness: {
      he: "קושי להסביר חלק מהתהליך אינו ראיה לכך שהלומד/ת לא יצר/ה את העבודה.",
      en: "Difficulty explaining part of the process is not evidence that the learner did not create the work.",
    },
  },
  {
    key: "critical_thinking",
    label: { he: "חשיבה ביקורתית וקול אישי", en: "Critical thinking and personal voice" },
    short: { he: "חלופות, עמדה מנומקת, הערכת טענות ומגבלות", en: "Alternatives, reasoned position, evaluating claims and limits" },
    description: {
      he: "יכולת לבחון חלופות, להצדיק בחירות, לגבש עמדה, להעריך טענות, לזהות מגבלות ולהפעיל חשיבה עצמאית.",
      en: "Examining alternatives, justifying choices, forming a position, evaluating claims, recognising limitations and thinking independently.",
    },
    evidenceFocus: {
      he: "נימוק לעמדה, שקילת חלופה, הערכת חוזקה או חולשה של טענה בעבודה, זיהוי מגבלה.",
      en: "Reasons for a position, weighing an alternative, judging the strength of a claim in the work, naming a limitation.",
    },
    bloom: ["analyze", "evaluate"],
    levels: levels({
      1: {
        he: "מציג/ה עמדה בלי נימוק, או נמנע/ת מעמדה; לא מזהה מגבלות.",
        en: "States a position without reasons, or avoids one; recognises no limitations.",
      },
      2: {
        he: "נימוק חלקי; התייחסות שטחית לחלופות או למגבלות.",
        en: "Partial reasoning; superficial treatment of alternatives or limitations.",
      },
      3: {
        he: "מגבש/ת עמדה מנומקת, שוקל/ת חלופה ומזהה מגבלה מרכזית.",
        en: "Forms a reasoned position, weighs an alternative and names a central limitation.",
      },
      4: {
        he: "עמדה עצמאית ומבוססת, שקילה הוגנת של חלופות, הערכת טענות וזיהוי מגבלות ומשמעויותיהן.",
        en: "An independent, well-founded position, fair weighing of alternatives, evaluation of claims and of limitations and their implications.",
      },
    }),
    fairness: {
      he: "הציון אינו תלוי בעמדה הערכית עצמה, אלא באיכות הנימוק ובבחינת החלופות.",
      en: "The score never depends on the value position itself, only on the quality of the reasoning and of the alternatives considered.",
    },
  },
  {
    key: "reflection",
    label: { he: "רפלקציה והפקת לקחים", en: "Reflection and lessons learned" },
    short: { he: "מה נלמד, מה לשפר ומה היה נעשה אחרת", en: "What was learned, what to improve, what to do differently" },
    description: {
      he: "יכולת להתבונן בתהליך הלמידה, לזהות נקודות לשיפור, להסביר מה נלמד ומה ניתן היה לעשות אחרת.",
      en: "Looking back at the learning process, identifying what to improve, explaining what was learned and what could have been done differently.",
    },
    evidenceFocus: {
      he: "תובנה ספציפית על התהליך או התוצר, שיפור קונקרטי, ומה נלמד ממנו.",
      en: "A specific insight about the process or the product, a concrete improvement, and what was learned from it.",
    },
    bloom: ["evaluate", "create"],
    levels: levels({
      1: {
        he: "מתקשה להתבונן בתהליך, או מתאר/ת אותו באופן כללי בלבד.",
        en: "Struggles to look back at the process, or describes it only in general terms.",
      },
      2: {
        he: "מזהה נקודה לשיפור באופן כללי.",
        en: "Identifies a point for improvement in general terms.",
      },
      3: {
        he: "מזהה מה נלמד ומה ניתן היה לעשות אחרת, עם דוגמה קונקרטית.",
        en: "Identifies what was learned and what could be done differently, with a concrete example.",
      },
      4: {
        he: "התבוננות מעמיקה בתהליך הלמידה, תובנות ספציפיות ומסקנות ליישום בהמשך.",
        en: "Deep reflection on the learning process, specific insights and conclusions to apply in future work.",
      },
    }),
  },
  {
    key: "presentation",
    label: { he: "הצגת הלמידה", en: "Presenting the learning" },
    short: { he: "הסבר ברור, מאורגן ומובן", en: "A clear, organised, understandable account" },
    description: {
      he: "יכולת להסביר ולהציג את התוצר בצורה בהירה, מאורגנת ומובנת, כאשר מיומנות זו רלוונטית למטרות המטלה.",
      en: "Explaining and presenting the product clearly, in an organised, understandable way, when this skill is part of the assignment's goals.",
    },
    evidenceFocus: {
      he: "סדר והיגיון בהסבר, בהירות הרעיון המרכזי והתאמה לשומע.",
      en: "Order and logic in the account, clarity of the main idea, fit to the listener.",
    },
    bloom: ["understand", "create"],
    levels: levels({
      1: {
        he: "קשה לעקוב אחרי ההסבר גם לאחר בקשות הבהרה.",
        en: "The account is hard to follow even after requests for clarification.",
      },
      2: {
        he: "ההסבר מובן בחלקו; המבנה אינו עקבי.",
        en: "The account is partly understandable; its structure is inconsistent.",
      },
      3: {
        he: "הסבר ברור ומאורגן ברובו.",
        en: "A mostly clear, organised account.",
      },
      4: {
        he: "הצגה ברורה, מאורגנת ומותאמת לשומע, המעבירה את עיקרי העבודה.",
        en: "A clear, organised presentation suited to the listener that conveys the essence of the work.",
      },
    }),
    fairness: {
      he: "אין להפחית ניקוד בשל ביישנות, מבטא, חרדה, קושי בדיבור או מאפיינים אישיים שאינם חלק ממטרת ההערכה.",
      en: "Never lower a score for shyness, accent, anxiety, speech difficulty or personal traits that are not part of the assessment goal.",
    },
  },
];

export function criterionDefinition(key: CriterionKey): CriterionDefinition {
  const def = CRITERIA.find((c) => c.key === key);
  if (!def) throw new Error(`unknown_criterion:${key}`);
  return def;
}

export function isCriterionKey(value: unknown): value is CriterionKey {
  return typeof value === "string" && CRITERIA.some((c) => c.key === value);
}
