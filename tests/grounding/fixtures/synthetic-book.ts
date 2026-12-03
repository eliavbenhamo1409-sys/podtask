/**
 * A SYNTHETIC multi-chapter research book in Hebrew, built to reproduce the
 * shape of the 2026-12-01 incident (a student's book about a historical
 * figure, interviewed with general questions about its topic) without any
 * real person or real text. Every name, place, date and letter is invented.
 *
 * Long enough (> 40k characters) that the old 30k-character cut would have
 * hidden its last chapters. Each chapter carries unique, checkable facts so
 * tests can tell which part of the book a question is grounded in.
 */

export interface Chapter {
  heading: string;
  facts: string[];
}

export const BOOK_TITLE = "הרב אליעזר נחמני מעיר הנמל: מנהיג, משכיל ומורה";

export const CHAPTERS: Chapter[] = [
  {
    heading: "מבוא",
    facts: [
      "עבודה זו עוסקת בדמותו של הרב אליעזר נחמני, שפעל בעיר הנמל קרת־ים בין השנים 1871 ו־1919.",
      "שאלת המחקר המרכזית היא כיצד שילב הרב נחמני בין נאמנות למסורת לבין פתיחות לרעיונות ההשכלה.",
      "המקור העיקרי של העבודה הוא פנקס המכתבים האישי של הרב, הכולל מאה ושבעה מכתבים בכתב ידו.",
    ],
  },
  {
    heading: "פרק 1: הקהילה היהודית בקרת־ים",
    facts: [
      "בשנת 1870 מנתה הקהילה בקרת־ים כארבעת אלפים נפש, רובם סוחרים ובעלי מלאכה.",
      "בית הדין של שבעת הדיינים היה הסמכות הדתית הכמעט בלתי מעורערת בקהילה.",
      "הנמל הפך את העיר לצומת מסחרי שבו נפגשו סוחרים מאיטליה, ממצרים ומיוון.",
    ],
  },
  {
    heading: "פרק 2: ילדותו ולימודיו של הרב נחמני",
    facts: [
      "הרב נחמני נולד בשנת 1849 בבית אביו, המלמד שלמה נחמני, ולמד בישיבת אור הגנוז.",
      "בגיל שבע עשרה החל ללמוד איטלקית אצל סוחר בשם ג'קומו ורדי, וכך נחשף לספרות אירופית.",
      "מוריו בישיבה ראו בלימוד השפות סכנה, והוא נאלץ ללמוד בלילות בחדר מעל חנות התבלינים של דודו.",
    ],
  },
  {
    heading: "פרק 3: המחלוקת עם בית הדין",
    facts: [
      "בשנת 1884 פרצה מחלוקת חריפה בין הרב נחמני לבין בית הדין סביב פתיחת בית ספר לבנות.",
      "במכתב חריף כתב הרב: \"דעו אחים יקרים כי לא בהסתגרות נשמור על אמונתנו אלא בדעת ובתבונה\".",
      "בעקבות המחלוקת הוצא הרב מתפקיד הדרשן בבית הכנסת הגדול למשך שלוש שנים.",
    ],
  },
  {
    heading: "פרק 4: פנקס המכתבים",
    facts: [
      "הפנקס נשמר בידי נכדתו, מרים נחמני־לוי, והועבר לארכיון העירוני בשנת 1962.",
      "בחרתי להתמקד בשלושים ושניים מכתבים שבהם המידע מלא, ולא להתייחס למכתבים קטועים.",
      "המכתבים נכתבו בעברית, בערבית־יהודית ובאיטלקית, ותרגמתי בעצמי את המכתבים האיטלקיים.",
    ],
  },
  {
    heading: "פרק 5: הרב נחמני והעיתונות העברית",
    facts: [
      "בין השנים 1890 ו־1905 פרסם הרב נחמני ארבעים ושלושה מאמרים בעיתון הצפירה ובעיתון המליץ.",
      "במאמרו \"על החינוך והאמונה\" טען כי לימוד מדעי הטבע מחזק את האמונה ואינו מחליש אותה.",
      "העורכים כינו אותו \"הקול השקול מן הדרום\" בשל סגנונו המתון.",
    ],
  },
  {
    heading: "פרק 6: מורשתו",
    facts: [
      "בית הספר לבנות שייסד בשנת 1886 פעל ברציפות עד שנת 1948 ולמדו בו כשלושת אלפים תלמידות.",
      "תלמידו הבולט, הרב יוסף אלקלעי, המשיך את דרכו והקים ספרייה ציבורית בקרת־ים.",
      "לדעתי, מורשתו החשובה ביותר היא ההוכחה שאפשר להוביל שינוי מתוך הקהילה ולא נגדה.",
    ],
  },
  {
    heading: "סיכום",
    facts: [
      "העבודה הראתה שהרב נחמני לא ראה סתירה בין מסורת להשכלה, אלא חיפש דרך לחבר ביניהן.",
      "מגבלה מרכזית של המחקר היא שהפנקס משקף בעיקר את נקודת המבט של הרב עצמו.",
      "אילו הייתי ממשיך את המחקר, הייתי משווה את המכתבים לפרוטוקולים של בית הדין.",
    ],
  },
  {
    heading: "ביבליוגרפיה",
    facts: ["כהן, ד. (1998). קהילות הנמל בצפון אפריקה. ירושלים: הוצאת המכון.", "לוי, ר. (2004). משכילים בשולי האימפריה. תל אביב: הוצאת עמית."],
  },
];

const FILLER_TEMPLATES = [
  "בחלק זה של העבודה הרחבתי על {topic}, והשתמשתי במקורות שאספתי במהלך השנה.",
  "חשוב לציין כי {topic} נבחן כאן מתוך המסמכים שעמדו לרשותי, ולא מתוך השערות כלליות.",
  "כאשר קראתי שוב את החומר על {topic}, הבנתי שיש בו רבדים נוספים שלא ראיתי בתחילה.",
  "הדיון ב{topic} מלמד על המתחים שליוו את הקהילה בתקופה זו.",
  "גם בהקשר של {topic} אפשר לראות את הדפוס החוזר של חיפוש דרך ביניים.",
  "השוואה בין העדויות השונות על {topic} מעלה תמונה מורכבת יותר מזו שמקובלת בספרות.",
];

const TOPICS = [
  "מטרות המחקר",
  "חיי הקהילה ליד הנמל",
  "שנות הלימוד המוקדמות",
  "המאבק על החינוך",
  "קריאת המכתבים",
  "הכתיבה בעיתונים",
  "השפעתו על הדורות הבאים",
  "מסקנות העבודה",
  "הספרות המחקרית",
];

/** Deterministic filler that differs per chapter, so matches stay unique. */
function filler(chapterIndex: number, paragraphs: number): string[] {
  const topic = TOPICS[chapterIndex];
  const out: string[] = [];
  for (let p = 0; p < paragraphs; p++) {
    const sentences: string[] = [];
    for (let s = 0; s < 5; s++) {
      const tpl = FILLER_TEMPLATES[(p * 5 + s + chapterIndex) % FILLER_TEMPLATES.length];
      sentences.push(tpl.replace("{topic}", `${topic} (${chapterIndex + 1}.${p + 1}.${s + 1})`));
    }
    out.push(sentences.join(" "));
  }
  return out;
}

export function buildSyntheticBook(fillerParagraphs = 18): string {
  const parts: string[] = [BOOK_TITLE, "עבודת גמר מאת תלמיד/ה בדוי/ה, שכבת י\"ב"];
  CHAPTERS.forEach((ch, i) => {
    parts.push(ch.heading);
    const body: string[] = [];
    const fill = ch.heading === "ביבליוגרפיה" ? [] : filler(i, fillerParagraphs);
    // Facts spread through the chapter: start, middle, end.
    body.push(ch.facts[0]);
    body.push(...fill.slice(0, Math.floor(fill.length / 2)));
    if (ch.facts[1]) body.push(ch.facts[1]);
    body.push(...fill.slice(Math.floor(fill.length / 2)));
    if (ch.facts[2]) body.push(ch.facts[2]);
    parts.push(body.join("\n\n"));
  });
  return parts.join("\n\n");
}

/** The same book as PDF-like pages of roughly `perPage` characters. */
export function bookPages(perPage = 3000): Array<{ page: number; text: string }> {
  const text = buildSyntheticBook();
  const pages: Array<{ page: number; text: string }> = [];
  let start = 0;
  let page = 1;
  while (start < text.length) {
    let end = Math.min(text.length, start + perPage);
    const para = text.indexOf("\n\n", end);
    if (para > 0 && para - end < 1500) end = para;
    pages.push({ page, text: text.slice(start, end) });
    start = end;
    page += 1;
  }
  return pages;
}
