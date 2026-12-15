/**
 * The audit log: that something happened, who did it and to what. Never the
 * content itself (no words of a student, no grades, no file contents): the
 * rows stay when a student's data is erased.
 */
import type { EuStore } from "../store.ts";
import type { AuditAction, EuActor, EuRole } from "../tables.ts";

export async function audit(
  ctx: { store: EuStore; actor: EuActor | null },
  entry: { action: AuditAction; role: EuRole | "system"; target: string; id: string | null; details?: Record<string, unknown> },
): Promise<void> {
  await ctx.store.insert("eu_audit_log", {
    id: ctx.store.newId(),
    at: ctx.store.now(),
    actor_id: ctx.actor ? ctx.actor.userId : null,
    actor_role: entry.role,
    action: entry.action,
    target_type: entry.target,
    target_id: entry.id,
    details: entry.details ?? {},
  });
}
