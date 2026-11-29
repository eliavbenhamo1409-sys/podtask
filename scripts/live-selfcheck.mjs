// Compares the prompts the deployed `live-session` function builds with the
// ones this checkout builds, by hash. Run after every deploy of the function:
//   node scripts/live-selfcheck.mjs
// Exit code 0 = the deployed prompt file matches the repo.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildLivePrompts } from "../supabase/functions/_shared/live-instructions.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const env = Object.fromEntries(
  readFileSync(`${root}.env.local`, "utf8")
    .split("\n")
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1).replace(/^"|"$/g, "")]),
);

// Keep in sync with the fixture in supabase/functions/live-session/index.ts.
const fixture = {
  planLanguage: "he",
  assignmentTitle: "כותרת לבדיקה",
  interviewDurationMinutes: 12,
  questions: [
    { id: "q1", topic: "נושא", question: "שאלה ראשונה?", kind: "opening", anchor: "עוגן", keyPoints: ["נקודה"] },
    { id: "q2", topic: "topic", question: "Second question?", keyPoints: [] },
  ],
  analysis: { summary: "תקציר", main_argument: "טיעון", key_concepts: ["מושג"], weak_points: ["חולשה"] },
  integrity: { silenceNudges: true, ownWords: true, hostFlags: true },
  resume: null,
  studentFirstName: "נועה",
};
const he = buildLivePrompts({ ...fixture, language: "he" });
const en = buildLivePrompts({ ...fixture, language: "en", resume: { questionNumber: 2, answeredCount: 1 } });
const text = [he.voice, he.director, he.greeting, en.voice, en.director, en.greeting].join("\u0001");
const local = createHash("sha256").update(text, "utf8").digest("hex");

const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/live-session`, {
  method: "POST",
  headers: {
    Authorization: `Bearer ${env.NEXT_PUBLIC_SUPABASE_ANON_KEY}`,
    apikey: env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ action: "selfcheck" }),
});
const remote = await res.json().catch(() => null);
console.log(JSON.stringify({ status: res.status, local, localChars: text.length, remote }, null, 1));
if (!remote?.ok || remote.promptsSha256 !== local) {
  console.error("MISMATCH: the deployed prompts differ from this checkout");
  process.exit(1);
}
console.log("OK: deployed prompts match this checkout");
