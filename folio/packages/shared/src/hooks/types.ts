// Hook names, callback types and ordering (PLAN 9.7, 3.5). Types only.
import type { ActionMap } from './actions.js';
import type { FilterContextMap, FilterMap } from './filters.js';

export type FilterName = keyof FilterMap;
export type ActionName = keyof ActionMap;
/** Every core hook name of 9.7. */
export type HookName = FilterName | ActionName;
/** A plugin's own hook: `<plugin id>.<name>` (9.6 `api.hooks.applyFilters` and `doAction`). */
export type PluginHookName = `${string}.${string}`;

export type FilterValue<K extends FilterName> = FilterMap[K];
export type FilterContext<K extends FilterName> = FilterContextMap[K];
export type ActionPayload<K extends ActionName> = ActionMap[K];

/** A filter callback returns the value, changed or not. It may be async. */
export type FilterFn<K extends FilterName> = (
  value: FilterValue<K>,
  ctx: FilterContext<K>,
) => FilterValue<K> | Promise<FilterValue<K>>;

/** An action callback. It may be async; core waits for it before the next callback runs. */
export type ActionFn<K extends ActionName> = (payload: ActionPayload<K>) => void | Promise<void>;

/**
 * Callbacks run by priority, lower first, then in registration order (9.7). A number; 10 when not given. Core
 * callbacks use the same scale.
 */
export type HookPriority = number;

/** The default priority. */
export type DefaultHookPriority = 10;

/** What a plugin passes to `api.hooks.addFilter` and `addAction`. */
export interface HookOptions {
  priority?: HookPriority;
}

/** What core passes to runtime/hooks.ts (3.5): the owner is `core` or a plugin id, so `removeOwner` can drop them. */
export interface HookRegistrationOptions extends HookOptions {
  owner?: string;
}

/**
 * A registered callback in the order runtime/hooks.ts keeps it: sorted by `priority`, then by `seq`, which counts
 * registrations across the whole process.
 */
export interface HookRegistration<F> {
  fn: F;
  owner: string;
  priority: HookPriority;
  seq: number;
}

/**
 * How long a callback may take: render-time filters 2 s, save-time hooks 10 s (9.7). A throw or a timeout is
 * logged to plugin_errors and the callback is skipped, except for the cases 9.7 lists (ValidationError from the
 * before_save filters, errors from media.before_store).
 */
export type HookTimeoutMs = 2000 | 10000;

type SameKeys<A, B> = [Exclude<keyof A, keyof B>, Exclude<keyof B, keyof A>] extends [never, never] ? true : false;
type AssertTrue<T extends true> = T;

/** Fails to compile when a filter has a value type and no context type, or the other way round. */
export type FilterMapsMatch = AssertTrue<SameKeys<FilterMap, FilterContextMap>>;
