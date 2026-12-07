/**
 * What any signed-in account may ask: who it is to the unit. The shell uses
 * it to decide which areas to offer; it grants nothing by itself, because
 * every action checks the caller's role again on the server.
 */
import { defineAction, type RegisteredAction } from "../api/registry.ts";
import { actorOf } from "../api/scope.ts";
import { nothing } from "../api/validate.ts";

export const ACCOUNT_ACTIONS: readonly RegisteredAction[] = [
  defineAction("account.whoami", {
    input: nothing,
    scope: async (ctx) => actorOf(ctx),
    handler: async (ctx, _input, actor) => {
      const student = await ctx.store.get("eu_students", actor.userId);
      return {
        name: actor.displayName,
        roles: [...actor.roles],
        has_school: actor.institutionId !== null,
        student: student ? { onboarded: student.onboarded_at !== null, unit_level: student.unit_level } : null,
      };
    },
  }),
];
