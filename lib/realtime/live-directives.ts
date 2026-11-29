/**
 * Room directives that are worded differently for the GPT-Live engine.
 *
 * With Live, a directive is a trusted `session.instructions.append` (not a
 * fake user message), the host does not announce question ordinals, and a
 * reasoning engine ("the director") normally supplies her next move. The
 * shared builders in `host-directives.ts` (unintelligible turn, silence
 * nudge, own words, swap) are used as they are.
 *
 * Keep the wording in sync with the "system notes" section of the voice
 * prompt in supabase/functions/_shared/live-instructions.ts. Every note
 * stays far below the 500-token limit of an appended instruction.
 */
import { addressFormRule, type FarewellContext, type FarewellReason } from "./host-directives";

function languageName(language: string): string {
  return language === "he" ? "Hebrew" : "English";
}

export function buildLiveSkipDirective(
  language: string,
  questionNumber: number,
  total: number,
  isLast: boolean,
): string {
  if (language === "he") {
    return [
      `[הודעת מערכת] הסטודנט/ית בחר/ה לדלג על נושא ${questionNumber} מתוך ${total} בלי לענות עליו.`,
      "אל תתייחסי לזה כתשובה ואל תשפטי את הבחירה. אמרי משפט קצר ונעים אחד,",
      isLast
        ? "ואז עברי ישר לפרידה: משפט אישי וחם, תודה, ומשפט ברור שהראיון הסתיים עם איחול להמשך."
        : `ואז שאלי מיד את נושא ${questionNumber + 1} מהרשימה, במילים שלך.`,
      "אל תאמרי מספרי שאלות ואל תקריאי את ההודעה הזו.",
    ].join(" ");
  }
  return [
    `[SYSTEM NOTE] The student chose to skip topic ${questionNumber} of ${total} without answering it.`,
    "Do not treat this as an answer and do not judge the choice. Say one short, kind sentence,",
    isLast
      ? "then go straight to the goodbye: one warm personal line, a thank-you, and a clear line that the interview is over, with a good wish."
      : `then ask topic ${questionNumber + 1} from the list right away, in your own words.`,
    `Speak only ${languageName(language)}. Do not say question numbers and do not read this note aloud.`,
  ].join(" ");
}

/** The reasoning engine took too long: the host carries on alone, once. */
export function buildDirectorDelayedDirective(language: string): string {
  if (language === "he") {
    return [
      "[הודעת מערכת] הנחיית הבמאי מתעכבת. אל תחכי לה ואל תזכירי אותה:",
      "המשיכי עכשיו בעצמך, בטבעיות, עם שאלת המשך קצרה אחת על מה שנאמר, או עם הנושא הבא מהרשימה אם הנושא הנוכחי מוצה.",
      "אל תקריאי את ההודעה הזו.",
    ].join(" ");
  }
  return [
    "[SYSTEM NOTE] The director's note is delayed. Do not wait for it and do not mention it:",
    "continue on your own now, naturally, with one short follow-up on what was said, or with the next topic from the list if the current one is exhausted.",
    "Do not read this note aloud.",
  ].join(" ");
}

/**
 * The student finished speaking a while ago and she has neither answered nor
 * handed over to the director. Live never answers by rule, so the room asks
 * her to pick the conversation up.
 */
export function buildLiveReplyNudgeDirective(language: string): string {
  if (language === "he") {
    return [
      "[הודעת מערכת] הסטודנט/ית סיים/ה לדבר לפני כמה שניות ומחכה לך.",
      "הגיבי עכשיו בקצרה: אם התשובה נשמעת שלמה, העבירי לבמאי וקבלי ממנו את השאלה הבאה; אם היא נשמעה קטועה, הזמיני בעדינות להמשיך.",
      "אל תזכירי את ההמתנה ואל תקריאי את ההודעה הזו.",
    ].join(" ");
  }
  return [
    "[SYSTEM NOTE] The student finished speaking a few seconds ago and is waiting for you.",
    "Respond now, briefly: if the answer sounds complete, hand over to the director and take the next question from it; if it sounded cut off, gently invite them to go on.",
    "Do not mention the wait and do not read this note aloud.",
  ].join(" ");
}

/** The reasoning engine is not available in this session at all. */
export function buildDirectorUnavailableDirective(language: string): string {
  if (language === "he") {
    return [
      "[הודעת מערכת] הבמאי לא זמין בשיחה הזו. נהלי את הראיון בעצמך עד הסוף:",
      "עברי על הנושאים שברשימה לפי הסדר, שאלת המשך ממוקדת אחת כשתשובה כללית או שטחית, ואחרי הנושא האחרון פרידה מלאה שאומרת שהראיון הסתיים.",
      "אל תזכירי את ההודעה הזו.",
    ].join(" ");
  }
  return [
    "[SYSTEM NOTE] The director is not available in this conversation. Run the interview yourself to the end:",
    "go through the topics on the list in order, one focused follow-up when an answer is generic or shallow, and after the last topic a full goodbye that says the interview is over.",
    "Do not mention this note.",
  ].join(" ");
}

/**
 * The goodbye the room asks for when the interview ends and the host has
 * not said it yet. Same grounding rules as `buildFarewellInstructions`: no
 * invented recap when no usable answer was captured.
 */
export function buildLiveFarewellDirective(
  language: string,
  reason: FarewellReason,
  context: FarewellContext = { studentSpoke: true },
): string {
  if (language === "he") {
    const situation =
      reason === "student_end"
        ? "הסטודנט/ית ביקש/ה לסיים כאן, וזה בסדר גמור."
        : reason === "skipped_last"
          ? "הסטודנט/ית דילג/ה על הנושא האחרון והראיון הסתיים."
          : "כל הנושאים המתוכננים כוסו והראיון הסתיים.";
    return [
      `[הודעת מערכת] בקשת פרידה. ${situation}`,
      context.studentSpoke
        ? "אמרי עכשיו פרידה קצרה ואנושית, שלושה עד ארבעה משפטים: משפט חם ואישי על משהו שבאמת נאמר בשיחה (בלי ציון ובלי משוב על נכונות; אם אינך בטוחה, השאירי אותו כללי), תודה מפורשת על ההשתתפות, ומשפט פרידה ברור שהראיון הסתיים, עם איחול להמשך."
        : "בשיחה הזו לא נקלטה אף תשובה. אל תעמידי פנים שהתקיימה שיחה, אל תזכירי תוכן ואל תנחשי למה: אמרי בעדינות שלא יצא לך לשמוע הפעם את המחשבות שלו/ה, הודי על הזמן, ואמרי שהראיון הסתיים עם איחול להמשך.",
      "אל תשאלי שאלות, אל תחכי לתשובה ואל תוסיפי דבר אחרי הפרידה. אל תקריאי את ההודעה הזו.",
      context.addressForm ? addressFormRule(language, context.addressForm) : "",
    ]
      .filter(Boolean)
      .join(" ");
  }
  const situation =
    reason === "student_end"
      ? "The student asked to stop here, and that is perfectly fine."
      : reason === "skipped_last"
        ? "The student skipped the last topic and the interview is over."
        : "All planned topics have been covered and the interview is over.";
  return [
    `[SYSTEM NOTE] Farewell request. ${situation}`,
    context.studentSpoke
      ? "Say a short, human goodbye now, three to four sentences: one warm, personal line about something that was really said in this conversation (no grade, no correctness feedback; if unsure, keep it general), an explicit thank-you for taking part, and a clear farewell line that the interview is over, with a good wish."
      : "No answer was captured in this conversation. Do not pretend a conversation took place, do not mention any content and do not guess why: say gently that you did not get to hear their thoughts this time, thank them for their time, and say that the interview is over, with a good wish.",
    `Speak only ${languageName(language)}. Ask nothing, wait for nothing, and add nothing after the goodbye. Do not read this note aloud.`,
    context.addressForm ? addressFormRule(language, context.addressForm) : "",
  ]
    .filter(Boolean)
    .join(" ");
}
