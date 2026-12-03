/**
 * Assessment boundaries for the voice layer (spec §8: "follow-up questions are
 * subject to the assessment's limits too").
 *
 * Questions reach the host pre-validated by the grounded planner. What the
 * host improvises (follow-ups, rephrasings, simplifications) is bounded here:
 * stay on the planned question's passage and purpose, never widen to general
 * knowledge of the topic, never ask about excluded topics, never teach.
 * After the interview the grading scope audit (grading/pedagogy.ts) reports
 * any host line that still crossed the line, and the answer to it is not
 * judged, so a slip can never cost the student points.
 *
 * Used only for plans written by the grounded planner (`plan.scope` exists);
 * legacy plans keep their prompts byte for byte.
 */

export interface InterviewScope {
  allowDocumentReference: boolean;
  externalAllowed: boolean;
  externalScope: string | null;
  approvedMaterials: string | null;
  excludedTopics: string[];
}

/** Reads `plan.scope` written by prepare-submission; null for legacy plans. */
export function scopeFromPlan(plan: unknown): InterviewScope | null {
  if (!plan || typeof plan !== "object") return null;
  const scope = (plan as Record<string, unknown>).scope;
  if (!scope || typeof scope !== "object") return null;
  const s = scope as Record<string, unknown>;
  const ext = (s.external_knowledge ?? {}) as Record<string, unknown>;
  return {
    allowDocumentReference: s.allow_document_reference === true,
    externalAllowed: ext.allowed === true,
    externalScope: typeof ext.scope === "string" && ext.scope.trim() ? ext.scope.trim().slice(0, 400) : null,
    approvedMaterials: typeof s.approved_materials === "string" && s.approved_materials.trim() ? s.approved_materials.trim().slice(0, 600) : null,
    excludedTopics: Array.isArray(s.excluded_topics)
      ? s.excluded_topics.filter((t): t is string => typeof t === "string" && t.trim().length > 0).map((t) => t.trim().slice(0, 120)).slice(0, 10)
      : [],
  };
}

export function scopeSection(language: "he" | "en" | "ar", scope: InterviewScope): string {
  if (language === "he") {
    const lines = [
      "גבולות ההערכה (חובה, גם בשאלות המשך):",
      "- כל שאלה ושאלת המשך עוסקות בעבודה שהסטודנט/ית הגיש/ה ובתהליך שבו הוא/היא יצר/ה אותה. שאלת המשך נשארת על אותו קטע בעבודה ועל אותה מטרה של השאלה המתוכננת.",
      scope.externalAllowed
        ? `- ידע מחוץ לעבודה מותר רק בתחום הזה שקבע/ה המרצה: ${scope.externalScope ?? "תחום מצומצם"}. מעבר לו אל תשאלי.`
        : "- אל תבקשי ידע שאינו בעבודה: לא \"באופן כללי\", לא \"בימינו\" או \"בעולם של היום\", לא \"מה את/ה יודע/ת על\", ולא השוואה לדברים שהעבודה לא עוסקת בהם.",
      "- אם השאלה קשה או לא מובנת: פשטי אותה בתוך העבודה (למשל הזכירי את החלק בעבודה שהיא עוסקת בו), ולעולם אל תרחיבי אותה לנושא הכללי.",
      "- אל תלמדי ואל תסבירי את התשובה במהלך הראיון. מותר לנסח מחדש, לא לרמוז מה נכון.",
      "- אם תשובה קודמת כבר ענתה על מטרת שאלה מתוכננת שבהמשך, הכירי בכך במשפט ושאלי את השאלה בקיצור, כדי לא לחזור על אותו דבר.",
      scope.allowDocumentReference
        ? "- מותר לסטודנט/ית לעיין בעבודה במהלך הראיון."
        : "- הראיון מתנהל בלי עיון בעבודה; אל תבקשי ציטוט מדויק של פרטים קטנים.",
    ];
    if (scope.approvedMaterials) lines.push(`- חומר נוסף שאושר להערכה: ${scope.approvedMaterials}`);
    if (scope.excludedTopics.length) lines.push(`- נושאים שהמרצה ביקש/ה לא לבחון, אל תשאלי עליהם: ${scope.excludedTopics.join("; ")}.`);
    return lines.join("\n");
  }
  const lang = language === "ar" ? "Arabic" : "English";
  const lines = [
    "Assessment boundaries (mandatory, follow-ups included):",
    "- Every question and follow-up is about the student's submitted work and the process of making it. A follow-up stays on the same passage of the work and the same purpose as the planned question.",
    scope.externalAllowed
      ? `- Knowledge from outside the work is allowed only within this scope set by the lecturer: ${scope.externalScope ?? "a minimal scope"}. Never beyond it.`
      : "- Never ask for knowledge that is not in the work: no \"in general\", no \"nowadays\" or \"in today's world\", no \"what do you know about\", no comparison with things the work does not discuss.",
    `- If a question is hard or unclear, simplify it within the work (for example, name the part of the work it is about), in ${lang}; never widen it to the general topic.`,
    "- Do not teach or give away the answer during the interview. You may rephrase; never hint at what is right.",
    "- If an earlier answer already covered the purpose of a later planned question, acknowledge it in one sentence and ask that question briefly, without repeating the same thing.",
    scope.allowDocumentReference
      ? "- The student may look at their work during the interview."
      : "- The interview runs without looking at the work; do not ask for exact recall of minor details.",
  ];
  if (scope.approvedMaterials) lines.push(`- Additional material approved for the assessment: ${scope.approvedMaterials}`);
  if (scope.excludedTopics.length) lines.push(`- Topics the lecturer excluded; never ask about them: ${scope.excludedTopics.join("; ")}.`);
  return lines.join("\n");
}
