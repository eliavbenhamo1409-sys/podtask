/**
 * Prints the numbers and the tables of `docs/english-unit/QUESTION-BANK.md`
 * from the built-in content, each under a `## <name>` line, so the document
 * can be checked against the code and refreshed when the content changes.
 * Not a test: it asserts nothing. Run from the repository root:
 *
 *   node tests/english-unit/bank-report.ts
 */
import { PART_A_SETS, PART_A_SETS_BY_OFFICIAL_TOPIC } from "../../supabase/functions/_shared/english-unit/content/part-a.ts";
import { PART_B_SETS, PART_B_SETS_BY_OFFICIAL_TOPIC } from "../../supabase/functions/_shared/english-unit/content/part-b.ts";
import { PART_C_SETS, PART_C_VIDEOS } from "../../supabase/functions/_shared/english-unit/content/part-c.ts";
import { OFFICIAL_PART_A_TOPICS, OFFICIAL_PART_B_TOPICS, PART_A_DOMAINS, PART_B_DOMAINS } from "../../supabase/functions/_shared/english-unit/content/taxonomy.ts";
import type { EuQuestionSetRow } from "../../supabase/functions/_shared/english-unit/tables.ts";

type Row = Pick<EuQuestionSetRow, "id" | "key" | "levels" | "skills" | "sensitive" | "bank" | "origin" | "review_status" | "publication_status">;

const print = (line = "") => console.log(line);
const tally = <T>(items: readonly T[], keyOf: (item: T) => string): string =>
  Object.entries(
    items.reduce<Record<string, number>>((acc, item) => {
      const key = keyOf(item);
      acc[key] = (acc[key] ?? 0) + 1;
      return acc;
    }, {}),
  )
    .map(([key, n]) => `${key} ${n}`)
    .join(", ");
const levels = (row: Pick<Row, "levels">) => row.levels.join(", ");
const fileOrder = (row: Pick<Row, "id">) => parseInt(row.id.slice(-12), 16);
const atLevel = (rows: readonly Row[], level: 4 | 5) => rows.filter((row) => row.levels.includes(level)).length;

function summary(part: string, rows: readonly Row[]): void {
  print(`Part ${part}: ${rows.length} sets`);
  print(`  levels: ${tally(rows, (row) => row.levels.join("+"))}`);
  print(`  bank: ${tally(rows, (row) => row.bank)}; origin: ${tally(rows, (row) => row.origin)}`);
  print(`  review: ${tally(rows, (row) => row.review_status)}; publication: ${tally(rows, (row) => row.publication_status)}`);
  print(`  personal topics (sensitive): ${rows.filter((row) => row.sensitive).length}`);
  print(`  skills: ${tally(rows.flatMap((row) => row.skills), (skill) => skill)}`);
}

function servedBy(map: Readonly<Record<string, readonly string[]>>): Map<string, string[]> {
  const served = new Map<string, string[]>();
  for (const [topic, keys] of Object.entries(map)) for (const key of keys) served.set(key, [...(served.get(key) ?? []), topic]);
  return served;
}

print("## summary");
summary("A", PART_A_SETS);
summary("B", PART_B_SETS);
summary("C", PART_C_SETS);

print();
print("## a-domains");
print("| Domain | Sets | At level 4 | At level 5 | Personal topics |");
print("| --- | --- | --- | --- | --- |");
for (const domain of PART_A_DOMAINS) {
  const rows = PART_A_SETS.filter((row) => row.topic === domain.id);
  print(`| \`${domain.id}\` | ${rows.length} | ${atLevel(rows, 4)} | ${atLevel(rows, 5)} | ${rows.filter((row) => row.sensitive).length} |`);
}
print();
print("## b-domains");
print("| Domain | Sets |");
print("| --- | --- |");
for (const domain of PART_B_DOMAINS) print(`| \`${domain.id}\` | ${PART_B_SETS.filter((row) => row.topic === domain.id).length} |`);

const servesA = servedBy(PART_A_SETS_BY_OFFICIAL_TOPIC);
print();
print("## a-list");
print("| No. | Key | Levels | Personal topic | Official topics it serves |");
print("| --- | --- | --- | --- | --- |");
for (const row of PART_A_SETS) print(`| ${fileOrder(row)} | \`${row.key}\` | ${levels(row)} | ${row.sensitive ? "yes" : ""} | ${(servesA.get(row.key) ?? ["none listed"]).join("; ")} |`);

const servesB = servedBy(PART_B_SETS_BY_OFFICIAL_TOPIC);
print();
print("## b-list");
print("| No. | Key | Levels | Official topics it serves |");
print("| --- | --- | --- | --- |");
for (const row of PART_B_SETS) print(`| ${fileOrder(row)} | \`${row.key}\` | ${levels(row)} | ${(servesB.get(row.key) ?? ["none listed"]).join("; ")} |`);

const byKey = new Map<string, Row>([...PART_A_SETS, ...PART_B_SETS].map((row) => [row.key, row]));
const rowsOf = (keys: readonly string[]) => keys.map((key) => byKey.get(key)).filter((row): row is Row => row !== undefined);
print();
print("## a-topics");
print("| Official topic (S1 p.4) | Sets | At level 4 | At level 5 |");
print("| --- | --- | --- | --- |");
for (const topic of OFFICIAL_PART_A_TOPICS) {
  const keys = PART_A_SETS_BY_OFFICIAL_TOPIC[topic];
  print(`| ${topic} | ${keys.map((key) => `\`${key}\``).join(", ")} | ${atLevel(rowsOf(keys), 4)} | ${atLevel(rowsOf(keys), 5)} |`);
}
print();
print("## b-topics");
print("| Official topic (S1 p.5) | Sets |");
print("| --- | --- |");
for (const topic of OFFICIAL_PART_B_TOPICS) {
  const keys = PART_B_SETS_BY_OFFICIAL_TOPIC[topic];
  print(`| ${topic} | ${keys.length > 0 ? keys.map((key) => `\`${key}\``).join(", ") : "none"} |`);
}
const mapped = new Set(Object.values(PART_A_SETS_BY_OFFICIAL_TOPIC).flat());
print();
print("## a-unlisted");
for (const row of PART_A_SETS.filter((set) => !mapped.has(set.key))) print(`- \`${row.key}\` (levels ${levels(row)})`);

print();
print("## c-clips");
print("| No. | Clip key | Levels | Rights | Publication | Review | Its sets |");
print("| --- | --- | --- | --- | --- | --- | --- |");
for (const video of PART_C_VIDEOS) {
  const own = PART_C_SETS.filter((set) => set.video_id === video.id);
  const sets = own.map((set) => `\`${set.key}\` (${set.publication_status}, ${set.review_status})`).join("; ");
  print(`| ${fileOrder(video)} | \`${video.key}\` | ${levels(video)} | ${video.rights_status} | ${video.publication_status} | ${video.review_status} | ${sets} |`);
}
