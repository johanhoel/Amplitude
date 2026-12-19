// Which blocks this browser inserts (PLAN 12.8): the quick inserter's six most used and the library's Recently
// used. Kept in localStorage per browser; nothing goes to the server.
import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';

export const USAGE_STORAGE_KEY = 'folio.editor.inserter';
/** Entries kept in Recently used. */
export const RECENT_LIMIT = 6;
/** The quick inserter's list before anything has been inserted, and its tie-break order. */
export const DEFAULT_MOST_USED = ['core/paragraph', 'core/heading', 'core/image', 'core/list', 'core/quote', 'core/columns'] as const;

export interface UsageState {
  /** Inserts per block type. */
  counts: Record<string, number>;
  /** Block types, the latest first. */
  recent: string[];
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** The stored state; anything unreadable counts as empty. */
export function readUsage(): UsageState {
  const empty: UsageState = { counts: {}, recent: [] };
  const raw = storage()?.getItem(USAGE_STORAGE_KEY);
  if (raw === null || raw === undefined) return empty;
  try {
    const parsed = JSON.parse(raw) as Partial<UsageState>;
    const counts: Record<string, number> = {};
    for (const [type, n] of Object.entries(parsed.counts ?? {})) if (typeof n === 'number' && n > 0) counts[type] = n;
    const recent = Array.isArray(parsed.recent) ? parsed.recent.filter((t): t is string => typeof t === 'string').slice(0, RECENT_LIMIT) : [];
    return { counts, recent };
  } catch {
    return empty;
  }
}

export const usageStore: StoreApi<UsageState> = createStore<UsageState>()(() => readUsage());

/** Counts one insert of `type` and puts it first in Recently used. */
export function recordUsage(type: string): void {
  usageStore.setState((s) => ({
    counts: { ...s.counts, [type]: (s.counts[type] ?? 0) + 1 },
    recent: [type, ...s.recent.filter((t) => t !== type)].slice(0, RECENT_LIMIT),
  }));
  try {
    storage()?.setItem(USAGE_STORAGE_KEY, JSON.stringify(usageStore.getState()));
  } catch {
    // A full or blocked storage only loses the ordering.
  }
}

/** The `limit` most inserted of `types`; ties and unused types follow DEFAULT_MOST_USED, then `types` order. */
export function mostUsed(types: readonly string[], counts: Readonly<Record<string, number>>, limit = 6): string[] {
  const rank = (type: string) => {
    const i = (DEFAULT_MOST_USED as readonly string[]).indexOf(type);
    return i === -1 ? DEFAULT_MOST_USED.length + types.indexOf(type) : i;
  };
  return [...types].sort((a, b) => (counts[b] ?? 0) - (counts[a] ?? 0) || rank(a) - rank(b)).slice(0, limit);
}

export function useUsage<T>(selector: (s: UsageState) => T): T {
  return useStore(usageStore, selector);
}
