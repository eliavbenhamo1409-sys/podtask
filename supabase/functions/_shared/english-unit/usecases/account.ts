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
    handler: async (_ctx, _input, actor) => ({
      name: actor.displayName,
      roles: [...actor.roles],
      has_school: actor.institutionId !== null,
    }),
  }),
];
