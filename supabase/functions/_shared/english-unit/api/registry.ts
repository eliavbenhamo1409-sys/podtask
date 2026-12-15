/**
 * The action registry and the one dispatcher.
 *
 * In production an action runs in an edge function with the service role,
 * so the database's row level security does not stand between a caller and
 * the data: THIS is where access is decided. An action cannot exist without
 * the three things that decide it:
 *
 *   roles    from the one table in `roles.ts`
 *   input    a validator that turns raw JSON into the typed input
 *   scope    a resolver that proves the caller may touch what the input
 *            names, and hands the handler the rows it loaded
 *
 * `defineAction` refuses a definition that lacks any of them, the registry
 * refuses a name that is not in the role table, and the dispatcher runs
 * them in that order before the handler sees anything.
 * `tests/english-unit/api-authz.test.ts` calls every action as the wrong
 * person and expects a refusal each time.
 */
import type { EuHooks, EuServices } from "../services.ts";
import { EuError, forbidden, notFound, type EuStore } from "../store.ts";
import type { EuActor } from "../tables.ts";
import { ACTION_ROLES, EU_ACTION_NAMES, type ActionRoles } from "./roles.ts";
import type { EuActionName, EuInput, EuOutput } from "./types.ts";

export interface ActionContext {
  store: EuStore;
  services: EuServices;
  hooks: EuHooks;
  /** The signed-in caller. Null only inside a public action. */
  actor: EuActor | null;
}

export interface ActionSpec<N extends EuActionName, S> {
  /** Raw JSON in, typed input out. Throws `invalid(...)`. Never reads a user id or a role from the input. */
  input: (raw: unknown) => EuInput<N>;
  /** Proves the caller may touch what the input names. Throws `forbidden()` or `notFound()`. */
  scope: (ctx: ActionContext, input: EuInput<N>) => Promise<S>;
  handler: (ctx: ActionContext, input: EuInput<N>, scope: S) => Promise<EuOutput<N>>;
}

export interface RegisteredAction {
  name: EuActionName;
  roles: ActionRoles;
  input: (raw: unknown) => unknown;
  scope: (ctx: ActionContext, input: never) => Promise<unknown>;
  handler: (ctx: ActionContext, input: never, scope: never) => Promise<unknown>;
}

export function defineAction<N extends EuActionName, S>(name: N, spec: ActionSpec<N, S>): RegisteredAction {
  const roles = ACTION_ROLES[name];
  if (roles === undefined) throw new Error(`action ${name} has no entry in the role table`);
  if (roles !== "public" && roles.length === 0) throw new Error(`action ${name} allows no role`);
  if (typeof spec.input !== "function") throw new Error(`action ${name} has no input validator`);
  if (typeof spec.scope !== "function") throw new Error(`action ${name} has no scope check`);
  if (typeof spec.handler !== "function") throw new Error(`action ${name} has no handler`);
  return { name, roles, input: spec.input, scope: spec.scope as RegisteredAction["scope"], handler: spec.handler as RegisteredAction["handler"] };
}

export type ActionRegistry = ReadonlyMap<string, RegisteredAction>;

/**
 * Builds the registry from groups of actions. With `complete`, every action
 * of the API must be present: the production composition uses that, so a
 * missing action is a build-time failure and not a 404 at runtime.
 */
export function buildRegistry(groups: ReadonlyArray<readonly RegisteredAction[]>, options: { complete: boolean }): ActionRegistry {
  const registry = new Map<string, RegisteredAction>();
  for (const group of groups) {
    for (const action of group) {
      if (registry.has(action.name)) throw new Error(`action ${action.name} is defined twice`);
      registry.set(action.name, action);
    }
  }
  if (options.complete) {
    const missing = EU_ACTION_NAMES.filter((name) => !registry.has(name));
    if (missing.length > 0) throw new Error(`actions without an implementation: ${missing.join(", ")}`);
  }
  return registry;
}

export interface DispatchContext {
  store: EuStore;
  services: EuServices;
  hooks: EuHooks;
  /** The id of the signed-in user, as the server verified it. Null when nobody is signed in. */
  userId: string | null;
}

/** Runs one action: role, then input, then scope, then the handler. */
export async function dispatch(registry: ActionRegistry, ctx: DispatchContext, name: string, raw: unknown): Promise<unknown> {
  const action = registry.get(name);
  if (!action) throw notFound("unknown_action");
  let actor: EuActor | null = null;
  if (action.roles !== "public") {
    if (!ctx.userId) throw new EuError("not_signed_in", 401);
    actor = await ctx.store.actor(ctx.userId);
    const allowed = action.roles;
    if (!actor.roles.some((role) => allowed.includes(role))) throw forbidden();
  }
  const input = action.input(raw);
  const full: ActionContext = { store: ctx.store, services: ctx.services, hooks: ctx.hooks, actor };
  const scope = await action.scope(full, input as never);
  return await action.handler(full, input as never, scope as never);
}

/** A typed call, for tests and for the in-process gateway. */
export async function call<N extends EuActionName>(registry: ActionRegistry, ctx: DispatchContext, name: N, input: EuInput<N>): Promise<EuOutput<N>> {
  return (await dispatch(registry, ctx, name, input)) as EuOutput<N>;
}

/** What an error looks like on the wire. Unknown errors never leak their message. */
export function errorBody(error: unknown): { status: number; body: { error: string } } {
  if (error instanceof EuError) return { status: error.status, body: { error: error.code } };
  return { status: 500, body: { error: "internal_error" } };
}
