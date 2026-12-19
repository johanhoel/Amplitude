// The filter and action bus (PLAN 9.7, 3.5). Callbacks run by priority (default 10, lower first), then in
// registration order, one after another, and may be async. Render-time filters time out after 2 s, everything
// else after 10 s. A callback that throws or times out is logged (and, for a plugin, written to plugin_errors)
// and skipped, so the value passes through unchanged, except where 9.7 says the error rejects the operation.
import type { Database } from 'better-sqlite3';
import type {
  ActionFn,
  ActionMap,
  ActionName,
  FilterContextMap,
  FilterFn,
  FilterMap,
  FilterName,
  HookRegistrationOptions,
  PluginHookName,
} from '@folio/shared/hooks';
import type { Logger } from '../log.js';
import { isHttpErrorLike, isValidationErrorLike } from './errors.js';

/** Render-time filters (2 s). Every other hook gets 10 s (9.7). */
export const RENDER_FILTERS: ReadonlySet<string> = new Set([
  'content.blocks',
  'block.render',
  'content.html',
  'post.excerpt',
  'post.permalink',
  'document.title',
  'site.head',
  'site.body_open',
  'site.footer',
  'body.class',
  'template.hierarchy',
  'template.context',
  'part.blocks',
  'menu.items',
  'language_switcher.items',
  'feed.item',
  'sitemap.entries',
  'robots.txt',
  'http.headers',
  'csp.directives',
  'response.html',
  'media.image_sources',
]);

export const RENDER_TIMEOUT_MS = 2000;
export const SAVE_TIMEOUT_MS = 10_000;
/** plugin_errors rows kept per plugin (9.4). */
export const PLUGIN_ERRORS_KEPT = 50;

type AnyFn = (...args: never[]) => unknown;

interface Entry {
  fn: AnyFn;
  owner: string;
  priority: number;
  seq: number;
}

/** A callback that did not finish in time. */
export class HookTimeoutError extends Error {
  readonly hook: string;
  readonly owner: string;

  constructor(hook: string, owner: string, ms: number) {
    super(`${hook} callback of ${owner} took longer than ${ms} ms`);
    this.name = 'HookTimeoutError';
    this.hook = hook;
    this.owner = owner;
  }
}

const filters = new Map<string, Entry[]>();
const actions = new Map<string, Entry[]>();
let seq = 0;
let log: Logger | null = null;
let db: Database | null = null;

/** Where errors go: the server log, and plugin_errors for callbacks a plugin registered. */
export function initHooks(opts: { log: Logger; db: Database | null }): void {
  log = opts.log;
  db = opts.db;
}

function add(table: Map<string, Entry[]>, name: string, fn: AnyFn, opts: HookRegistrationOptions = {}): () => void {
  const priority = opts.priority ?? 10;
  if (!Number.isFinite(priority)) throw new TypeError(`Hook priority for ${name} must be a number`);
  const entry: Entry = { fn, owner: opts.owner ?? 'core', priority, seq: ++seq };
  const list = table.get(name) ?? [];
  list.push(entry);
  list.sort((a, b) => a.priority - b.priority || a.seq - b.seq);
  table.set(name, list);
  return () => {
    const current = table.get(name);
    if (!current) return;
    const i = current.indexOf(entry);
    if (i >= 0) current.splice(i, 1);
  };
}

/** Adds a filter callback; returns a function that removes it. */
export function addFilter<N extends FilterName>(name: N, fn: FilterFn<N>, opts?: HookRegistrationOptions): () => void;
export function addFilter(
  name: PluginHookName,
  fn: (value: unknown, ctx: unknown) => unknown,
  opts?: HookRegistrationOptions,
): () => void;
export function addFilter(name: string, fn: AnyFn, opts?: HookRegistrationOptions): () => void {
  return add(filters, name, fn, opts);
}

/** Adds an action callback; returns a function that removes it. */
export function addAction<N extends ActionName>(name: N, fn: ActionFn<N>, opts?: HookRegistrationOptions): () => void;
export function addAction(name: PluginHookName, fn: (payload: unknown) => unknown, opts?: HookRegistrationOptions): () => void;
export function addAction(name: string, fn: AnyFn, opts?: HookRegistrationOptions): () => void {
  return add(actions, name, fn, opts);
}

/** Removes every callback an owner registered (plugin deactivation, 9.4). */
export function removeOwner(owner: string): void {
  for (const table of [filters, actions]) {
    for (const [name, list] of table) {
      table.set(
        name,
        list.filter((e) => e.owner !== owner),
      );
    }
  }
}

/** True when anything listens on the hook, so callers can skip building an expensive payload. */
export function hasHook(name: string): boolean {
  return (filters.get(name)?.length ?? 0) > 0 || (actions.get(name)?.length ?? 0) > 0;
}

/** Drops every callback (tests). */
export function resetHooks(): void {
  filters.clear();
  actions.clear();
}

function timeoutFor(name: string): number {
  return RENDER_FILTERS.has(name) ? RENDER_TIMEOUT_MS : SAVE_TIMEOUT_MS;
}

async function withTimeout<T>(run: () => T | Promise<T>, name: string, owner: string): Promise<T> {
  const ms = timeoutFor(name);
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(run),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new HookTimeoutError(name, owner, ms)), ms);
        timer.unref();
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Logs a callback failure and, for a plugin, keeps it in plugin_errors (last 50 per plugin, 9.4). */
export function reportHookError(hook: string, owner: string, err: unknown): void {
  const message = err instanceof Error ? err.message : String(err);
  const stack = err instanceof Error ? (err.stack ?? null) : null;
  log?.error('hook callback failed', { hook, ...(owner === 'core' ? {} : { plugin: owner }), error: message });
  if (owner === 'core' || db === null || !db.open) return;
  try {
    db.prepare('INSERT INTO plugin_errors (plugin_id, hook, message, stack, at) VALUES (?, ?, ?, ?, ?)').run(
      owner,
      hook,
      message.slice(0, 4096),
      stack?.slice(0, 4096) ?? null,
      Date.now(),
    );
    db.prepare(
      `DELETE FROM plugin_errors WHERE plugin_id = ? AND id NOT IN
         (SELECT id FROM plugin_errors WHERE plugin_id = ? ORDER BY at DESC, id DESC LIMIT ?)`,
    ).run(owner, owner, PLUGIN_ERRORS_KEPT);
  } catch (e) {
    log?.error('could not record a plugin error', { plugin: owner, error: e instanceof Error ? e.message : String(e) });
  }
}

/** The errors that reject the operation instead of being skipped (9.7). */
function rethrows(name: string, err: unknown, strict: boolean): boolean {
  if (strict) return true;
  if (name === 'post.before_save' || name === 'comment.before_save') return isValidationErrorLike(err);
  if (name === 'media.before_store') return isValidationErrorLike(err) || isHttpErrorLike(err);
  return false;
}

export interface ApplyFiltersOptions {
  /**
   * Every error and timeout rejects the call. `media.before_store` sets it for a file whose type a plugin added,
   * which is then refused with 415 (9.7).
   */
  strict?: boolean;
}

/** A filter's result and the owner of the callback that produced it. */
export interface OwnedFilterResult<T> {
  value: T;
  /** The owner of the last callback that returned something other than what it was given; null when none did. */
  owner: string | null;
}

async function runFilters(name: string, value: unknown, ctx: unknown, opts: ApplyFiltersOptions): Promise<OwnedFilterResult<unknown>> {
  const list = filters.get(name);
  if (!list || list.length === 0) return { value, owner: null };
  let current = value;
  let owner: string | null = null;
  for (const entry of [...list]) {
    const fn = entry.fn as (value: unknown, ctx: unknown) => unknown;
    try {
      const next = await withTimeout(() => fn(current, ctx), name, entry.owner);
      if (next !== current) owner = entry.owner;
      current = next;
    } catch (err) {
      if (rethrows(name, err, opts.strict ?? false)) throw err;
      reportHookError(name, entry.owner, err);
    }
  }
  return { value: current, owner };
}

/** Runs the filter's callbacks over `value` in order and returns the result. */
export async function applyFilters<N extends FilterName>(
  name: N,
  value: FilterMap[N],
  ctx: FilterContextMap[N],
  opts?: ApplyFiltersOptions,
): Promise<FilterMap[N]>;
export async function applyFilters<T>(name: PluginHookName, value: T, ctx?: unknown, opts?: ApplyFiltersOptions): Promise<T>;
export async function applyFilters(name: string, value: unknown, ctx?: unknown, opts: ApplyFiltersOptions = {}): Promise<unknown> {
  return (await runFilters(name, value, ctx, opts)).value;
}

/**
 * applyFilters, also naming the owner of the callback that produced the result. Where a filter's value carries a
 * message key (`auth.before_login`), the key is in that owner's domain (9.7).
 */
export async function applyFiltersOwned<N extends FilterName>(
  name: N,
  value: FilterMap[N],
  ctx: FilterContextMap[N],
  opts: ApplyFiltersOptions = {},
): Promise<OwnedFilterResult<FilterMap[N]>> {
  return (await runFilters(name, value, ctx, opts)) as OwnedFilterResult<FilterMap[N]>;
}

/** Runs the action's callbacks in order; a failing callback is logged and the next one still runs. */
export async function doAction<N extends ActionName>(name: N, payload: ActionMap[N]): Promise<void>;
export async function doAction(name: PluginHookName, payload?: unknown): Promise<void>;
export async function doAction(name: string, payload?: unknown): Promise<void> {
  const list = actions.get(name);
  if (!list || list.length === 0) return;
  for (const entry of [...list]) {
    const fn = entry.fn as (payload: unknown) => unknown;
    try {
      await withTimeout(() => fn(payload), name, entry.owner);
    } catch (err) {
      reportHookError(name, entry.owner, err);
    }
  }
}
