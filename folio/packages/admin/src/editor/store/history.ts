// Undo and redo (PLAN 12.3): a stack of immer patches, 200 steps deep. Typing coalesces: a step with the same
// coalesce key as the step before it, less than a second after it, merges into that step, so one undo removes a
// burst of typing. A transaction collects every change made inside it into one step (a drop, an Assist
// replace, a paste that splits a paragraph).
import type { Patch } from 'immer';
import { createStore, type StoreApi } from 'zustand/vanilla';

export const HISTORY_LIMIT = 200;
/** Typing steps further apart than this start a new undo step. */
export const COALESCE_MS = 1000;

export interface HistoryEntry {
  patches: Patch[];
  inverse: Patch[];
  /** 'text:<id>:<attr>' while typing; null for every other step. */
  coalesce: string | null;
  /** When the step last changed (ms). */
  time: number;
}

/** What components subscribe to: the undo and redo buttons. */
export interface HistoryCounts {
  undo: number;
  redo: number;
}

export interface History {
  /** Adds one change. Inside a transaction it joins the transaction's step. */
  record(patches: Patch[], inverse: Patch[], coalesce?: string | null): void;
  /**
   * Runs `fn` and records every change it makes as one step. Transactions nest; only the outermost one pushes.
   * When `fn` throws, `rollback` gets the inverse patches of what it changed so far, and the error goes on.
   */
  transaction<T>(fn: () => T, rollback: (inverse: Patch[]) => void): T;
  /** True while a transaction runs. */
  inTransaction(): boolean;
  /** Takes the newest step off the undo stack, for the caller to apply its inverse patches. */
  undo(): HistoryEntry | null;
  /** Takes the newest undone step, for the caller to apply its patches. */
  redo(): HistoryEntry | null;
  /** Ends the current coalescing burst, so the next typing starts a new step. */
  breakCoalescing(): void;
  clear(): void;
  canUndo(): boolean;
  canRedo(): boolean;
  /** Undo and redo counts for subscriptions. */
  counts: StoreApi<HistoryCounts>;
}

function samePaths(a: readonly Patch[], b: readonly Patch[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((p, i) => {
    const q = b[i];
    return q !== undefined && p.op === 'replace' && q.op === 'replace' && p.path.join('\u0000') === q.path.join('\u0000');
  });
}

/** Merges `next` into `prev`: forward patches in order, inverse patches in reverse order. */
function merge(prev: HistoryEntry, patches: Patch[], inverse: Patch[]): void {
  // Typing replaces the same attribute again and again: keep the newest value and the oldest inverse, so a long
  // burst stays two patches instead of growing with every key.
  if (samePaths(prev.patches, patches) && samePaths(prev.inverse, inverse)) {
    prev.patches = patches;
    return;
  }
  prev.patches = [...prev.patches, ...patches];
  prev.inverse = [...inverse, ...prev.inverse];
}

export function createHistory(opts: { limit?: number; now?: () => number } = {}): History {
  const limit = opts.limit ?? HISTORY_LIMIT;
  const now = opts.now ?? (() => Date.now());
  let past: HistoryEntry[] = [];
  let future: HistoryEntry[] = [];
  let pending: HistoryEntry | null = null;
  let depth = 0;
  let coalesceOpen = true;
  const counts = createStore<HistoryCounts>()(() => ({ undo: 0, redo: 0 }));
  const publish = () => {
    const c = counts.getState();
    if (c.undo !== past.length || c.redo !== future.length) counts.setState({ undo: past.length, redo: future.length });
  };

  const push = (entry: HistoryEntry) => {
    past.push(entry);
    if (past.length > limit) past = past.slice(past.length - limit);
    future = [];
    publish();
  };

  return {
    counts,

    record(patches, inverse, coalesce = null) {
      if (patches.length === 0) return;
      const time = now();
      if (pending !== null) {
        merge(pending, patches, inverse);
        pending.time = time;
        return;
      }
      const last = past[past.length - 1];
      if (
        coalesce !== null &&
        coalesceOpen &&
        future.length === 0 &&
        last !== undefined &&
        last.coalesce === coalesce &&
        time - last.time < COALESCE_MS
      ) {
        merge(last, patches, inverse);
        last.time = time;
        return;
      }
      coalesceOpen = true;
      push({ patches, inverse, coalesce, time });
    },

    transaction(fn, rollback) {
      if (depth === 0) pending = { patches: [], inverse: [], coalesce: null, time: now() };
      depth += 1;
      let ok = false;
      try {
        const result = fn();
        ok = true;
        return result;
      } finally {
        depth -= 1;
        if (depth === 0) {
          const entry = pending;
          pending = null;
          if (entry !== null) {
            if (!ok) rollback(entry.inverse);
            else if (entry.patches.length > 0) {
              coalesceOpen = true;
              push(entry);
            }
          }
        }
      }
    },

    inTransaction: () => depth > 0,

    undo() {
      const entry = past.pop() ?? null;
      if (entry !== null) {
        future.push(entry);
        coalesceOpen = false;
        publish();
      }
      return entry;
    },

    redo() {
      const entry = future.pop() ?? null;
      if (entry !== null) {
        past.push(entry);
        coalesceOpen = false;
        publish();
      }
      return entry;
    },

    breakCoalescing() {
      coalesceOpen = false;
    },

    clear() {
      past = [];
      future = [];
      pending = null;
      depth = 0;
      coalesceOpen = true;
      publish();
    },

    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
  };
}
