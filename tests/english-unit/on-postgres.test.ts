/**
 * The engine suites again, on Postgres. Every world of the account,
 * sessions, evaluation, teacher, teacher classes, teacher report, refusal, learning, feedback, content, project, voice and recorded voice tests gets a database of its
 * own with the real migration chain (sql-harness.ts); what passes in memory has to pass here,
 * with the same rows, the same order and the same refusals. A difference
 * between the two stores fails here and nowhere else.
 */
import { afterEach } from "node:test";
import { useWorldStore } from "../../supabase/functions/_shared/english-unit/testing/world.ts";
import { closeAll, sqlWorldStore } from "./sql-harness.ts";

useWorldStore(sqlWorldStore);
afterEach(closeAll);

await import("./account.test.ts");
await import("./sessions.test.ts");
await import("./evaluation.test.ts");
await import("./teacher.test.ts");
await import("./teacher-classes.test.ts");
await import("./teacher-report.test.ts");
await import("./api-authz.test.ts");
await import("./learning.test.ts");
await import("./feedback.test.ts");
await import("./content.test.ts");
await import("./content-analysis.test.ts");
await import("./project.test.ts");
await import("./voice.test.ts");
await import("./voice-recorded.test.ts");
