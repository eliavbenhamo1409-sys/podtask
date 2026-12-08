"use client";

/**
 * The English Unit's data layer for screens.
 *
 * `EuProvider` holds the transport the server chose and one small cache of
 * views. A screen reads a view with `useEuQuery`, changes something with
 * `useEuAction` (or `useEu().call`), and the cache keeps every place that
 * shows the same view in step.
 *
 * Speed rules this file implements:
 * - A view that was loaded once is shown at once the next time (and
 *   refreshed in the background when it is older than `staleMs`).
 * - On a full page load the server may have fetched the view already and
 *   hands it over as a promise (`initial`); it is used only when the cache
 *   has nothing, so older server data never replaces newer data in the tab.
 * - The same view is never requested twice at the same time.
 */
import { createContext, use, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import dynamic from "next/dynamic";
import type { EuActionName, EuInput, EuOutput } from "@/lib/english-unit/types";
import { EuClientError } from "./errors";
import { createTransport, type EuBackendKind, type EuCallOptions, type EuPrefetched, type EuTransport } from "./transport";

export type { EuPrefetched } from "./transport";

export interface QueryState<T> {
  data: T | undefined;
  error: EuClientError | null;
  /** A request is in flight (there may be older data on screen). */
  fetching: boolean;
  /** When the data was loaded, ms. 0 means "out of date". */
  at: number;
}

const EMPTY: QueryState<unknown> = Object.freeze({ data: undefined, error: null, fetching: false, at: 0 });

/** `at` of a view the server's render handed over: fresh, and stamped with the real time once the screen is mounted (a render reads no clock). */
const HANDED_OVER = -1;

class Entry {
  state: QueryState<unknown> = EMPTY;
  promise: Promise<unknown> | null = null;
  /** The server's promise this entry was filled from, read again by every render that holds it (see `useEuQuery`). */
  handed: unknown = null;
  readonly listeners = new Set<() => void>();

  constructor(
    readonly action: EuActionName,
    readonly input: unknown,
  ) {}

  /** Changes the state without telling anyone: only for seeding during a render. */
  seed(next: Partial<QueryState<unknown>>): void {
    this.state = { ...this.state, ...next };
  }

  set(next: Partial<QueryState<unknown>>): void {
    this.state = { ...this.state, ...next };
    for (const listener of [...this.listeners]) listener();
  }
}

/** JSON with sorted keys, so that the same input always makes the same cache key. */
function stable(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stable(record[key])}`).join(",")}}`;
}

export type ActionMatch = EuActionName | readonly EuActionName[] | ((action: EuActionName) => boolean);

function matches(match: ActionMatch, action: EuActionName): boolean {
  if (typeof match === "function") return match(action);
  if (typeof match === "string") return match === action;
  return match.includes(action);
}

export class EuCache {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly transport: EuTransport) {}

  entry<N extends EuActionName>(action: N, input: EuInput<N>): Entry {
    const key = `${action} ${stable(input ?? {})}`;
    let entry = this.entries.get(key);
    if (!entry) {
      entry = new Entry(action, input);
      this.entries.set(key, entry);
    }
    return entry;
  }

  /** The view as the cache has it, if it does. */
  read<N extends EuActionName>(action: N, input: EuInput<N>): EuOutput<N> | undefined {
    return this.entry(action, input).state.data as EuOutput<N> | undefined;
  }

  /** Puts a view that came back from a change (most changes answer with the new view). */
  write<N extends EuActionName>(action: N, input: EuInput<N>, data: EuOutput<N>): void {
    this.entry(action, input).set({ data, error: null, fetching: false, at: Date.now() });
  }

  /** Loads a view. A second call while one is in flight joins it. */
  fetch<N extends EuActionName>(action: N, input: EuInput<N>): Promise<EuOutput<N>> {
    const entry = this.entry(action, input);
    if (entry.promise) return entry.promise as Promise<EuOutput<N>>;
    const promise = this.transport.call(action, input).then(
      (data) => {
        entry.promise = null;
        entry.set({ data, error: null, fetching: false, at: Date.now() });
        return data;
      },
      (error: unknown) => {
        entry.promise = null;
        const known = error instanceof EuClientError ? error : new EuClientError("unknown", 0);
        entry.set({ error: known, fetching: false });
        throw known;
      },
    );
    entry.promise = promise;
    entry.set({ fetching: true });
    return promise;
  }

  /** Marks views as out of date. The ones on screen reload now; the others when they are next shown. */
  invalidate(match: ActionMatch): void {
    for (const entry of this.entries.values()) {
      if (!matches(match, entry.action)) continue;
      entry.seed({ at: 0 });
      if (entry.listeners.size > 0) void this.fetch(entry.action, entry.input as never).catch(() => {});
    }
  }

  /**
   * Drops views without loading them again, on screen or not: for a change after
   * which they no longer exist (her data was erased). A page that shows one says
   * what happened instead, and the next page to need one loads it fresh, never
   * showing the old one first.
   */
  forget(match: ActionMatch): void {
    for (const entry of this.entries.values()) {
      if (matches(match, entry.action)) entry.set({ data: undefined, error: null, fetching: false, at: 0 });
    }
  }

  /** Forgets everything (the account changed). */
  clear(): void {
    for (const entry of this.entries.values()) entry.set({ data: undefined, error: null, at: 0 });
  }
}

interface EuContextValue {
  backend: EuBackendKind;
  cache: EuCache;
  call<N extends EuActionName>(action: N, input: EuInput<N>, options?: EuCallOptions): Promise<EuOutput<N>>;
}

const EuContext = createContext<EuContextValue | null>(null);

// Development only: who the local gate treats as signed in. The condition is
// written out here (not in a helper) so that a production build drops the
// import, and with it the whole file, from its bundles.
const DevPersonaBar =
  process.env.NODE_ENV === "development"
    ? dynamic(() => import("./dev-persona-bar").then((module) => module.DevPersonaBar), { ssr: false })
    : null;

export function EuProvider({ backend, children }: { backend: EuBackendKind; children: ReactNode }) {
  const [value] = useState<EuContextValue>(() => {
    const transport = createTransport(backend);
    return { backend, cache: new EuCache(transport), call: (action, input, options) => transport.call(action, input, options) };
  });
  return (
    <EuContext.Provider value={value}>
      {children}
      {backend === "dev" && DevPersonaBar ? <DevPersonaBar /> : null}
    </EuContext.Provider>
  );
}

export function useEu(): EuContextValue {
  const value = useContext(EuContext);
  if (!value) throw new Error("useEu must be used below EuProvider (app/[locale]/englishunit/layout.tsx)");
  return value;
}

export interface EuQueryOptions<N extends EuActionName> {
  /** What the server's render fetched, as the page received it from `euPrefetch`. */
  initial?: Promise<EuPrefetched<N>> | EuPrefetched<N>;
  /** False keeps the query idle (an id that is not known yet). */
  enabled?: boolean;
  /** How old a view may be before it is refreshed in the background. Default 20 s. */
  staleMs?: number;
}

export interface EuQueryResult<N extends EuActionName> {
  data: EuOutput<N> | undefined;
  error: EuClientError | null;
  /** Nothing to show yet: the first load. */
  loading: boolean;
  /** A refresh is running behind data that is already on screen. */
  refreshing: boolean;
  /** Any request for this view is in flight (also a retry after an error). */
  fetching: boolean;
  refresh(): Promise<void>;
  /** Replaces the view (with the answer of a change). */
  set(data: EuOutput<N>): void;
}

function isThenable<T>(value: unknown): value is Promise<T> {
  return value !== null && typeof value === "object" && typeof (value as { then?: unknown }).then === "function";
}

export function useEuQuery<N extends EuActionName>(action: N, input: EuInput<N>, options: EuQueryOptions<N> = {}): EuQueryResult<N> {
  const { cache } = useEu();
  const enabled = options.enabled !== false;
  const staleMs = options.staleMs ?? 20_000;
  const entry = cache.entry(action, input);

  // The server's render already has the view: take it when the cache has nothing.
  // (Reading it suspends until the server's stream delivers it.)
  //
  // A promise this entry was already filled from is read again, settled, on every
  // render that holds it. React tells a component's `use` calls apart by their order:
  // when it replays a suspended render, a read skipped because the first try filled
  // the cache would hand this view to the next `use` in the component (the one inside
  // Next's `usePathname`, under `useRouter`). A different promise (a later navigation's)
  // is not read while the cache has the view, so a page the tab knows opens at once.
  const empty = entry.state.data === undefined && entry.state.error === null && entry.promise === null;
  if (options.initial !== undefined && options.initial !== null && (empty || (entry.handed !== null && entry.handed === options.initial))) {
    let handed: EuPrefetched<N>;
    if (isThenable<EuPrefetched<N>>(options.initial)) {
      entry.handed = options.initial;
      handed = use(options.initial);
    } else handed = options.initial;
    if (empty && handed && handed.ok) entry.seed({ data: handed.data, error: null, at: HANDED_OVER });
    else if (empty && handed && !handed.ok) entry.seed({ error: new EuClientError(handed.code, handed.status) });
  }

  const subscribe = useCallback(
    (listener: () => void) => {
      entry.listeners.add(listener);
      return () => {
        entry.listeners.delete(listener);
      };
    },
    [entry],
  );
  const snapshot = useCallback(() => entry.state, [entry]);
  const state = useSyncExternalStore(subscribe, snapshot, snapshot);

  useEffect(() => {
    if (!enabled) return;
    const current = entry.state;
    if (current.at === HANDED_OVER) {
      entry.seed({ at: Date.now() });
      return;
    }
    if (current.fetching) return;
    // A refusal that was handed over by the server is an answer, not a reason to ask again.
    if (current.data === undefined && current.error !== null) return;
    if (current.data === undefined || Date.now() - current.at > staleMs) void cache.fetch(entry.action as N, entry.input as EuInput<N>).catch(() => {});
  }, [cache, entry, enabled, staleMs]);

  const refresh = useCallback(async () => {
    try {
      await cache.fetch(entry.action as N, entry.input as EuInput<N>);
    } catch {
      // The error is in the query's state.
    }
  }, [cache, entry]);
  const set = useCallback((data: EuOutput<N>) => entry.set({ data, error: null, fetching: false, at: Date.now() }), [entry]);

  return {
    data: state.data as EuOutput<N> | undefined,
    error: state.data === undefined ? state.error : null,
    loading: enabled && state.data === undefined && state.error === null,
    refreshing: state.fetching && state.data !== undefined,
    fetching: state.fetching,
    refresh,
    set,
  };
}

export interface EuActionState<N extends EuActionName> {
  /** Runs the action. Resolves with its answer, or with null when it failed (the reason is in `error`). */
  run(input: EuInput<N>): Promise<EuOutput<N> | null>;
  pending: boolean;
  error: EuClientError | null;
  reset(): void;
}

/**
 * A change, with its pending and error state for the control that starts it.
 * `invalidates` names the views the change makes out of date.
 */
export function useEuAction<N extends EuActionName>(action: N, options: { invalidates?: ActionMatch; onDone?: (output: EuOutput<N>, input: EuInput<N>) => void } = {}): EuActionState<N> {
  const { call, cache } = useEu();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<EuClientError | null>(null);
  const running = useRef(false);
  const latest = useRef(options);
  useEffect(() => {
    latest.current = options;
  });

  const run = useCallback(
    async (input: EuInput<N>): Promise<EuOutput<N> | null> => {
      // One at a time: a second press while the first is on its way does nothing.
      if (running.current) return null;
      running.current = true;
      setPending(true);
      setError(null);
      try {
        const output = await call(action, input);
        if (latest.current.invalidates) cache.invalidate(latest.current.invalidates);
        latest.current.onDone?.(output, input);
        return output;
      } catch (caught) {
        setError(caught instanceof EuClientError ? caught : new EuClientError("unknown", 0));
        return null;
      } finally {
        running.current = false;
        setPending(false);
      }
    },
    [action, call, cache],
  );
  const reset = useCallback(() => setError(null), []);
  return useMemo(() => ({ run, pending, error, reset }), [run, pending, error, reset]);
}
