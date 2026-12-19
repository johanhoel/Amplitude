// The local copy of unsaved changes (PLAN 12.10): `localStorage['folio:draft:<postId>:<userId>']` holds
// `{version, savedAt, title, doc, meta}` (and the excerpt) while the document is dirty, written at most once a
// second, and is removed after a successful save or autosave. A tab that is killed leaves it behind, and the
// next open offers to restore it.
import type { FolioDoc } from '@folio/shared/schema';

export interface LocalCopy {
  /** The post version the changes were made on. */
  version: number;
  /** When the copy was written (Unix ms). */
  savedAt: number;
  title: string;
  /** Not in the plan's list; kept so a restore brings a changed excerpt back too. Older copies may lack it. */
  excerpt?: string;
  doc: FolioDoc;
  meta: Record<string, unknown>;
}

export function localCopyKey(postId: number, userId: number): string {
  return `folio:draft:${postId}:${userId}`;
}

/** localStorage, or null where it cannot be used (private mode with storage off, a sandboxed frame). */
export function defaultStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isDoc(value: unknown): value is FolioDoc {
  return isRecord(value) && typeof value['v'] === 'number' && Array.isArray(value['blocks']);
}

/** The copy, or null when there is none or it is not in the expected shape. */
export function readLocalCopy(postId: number, userId: number, storage: Storage | null = defaultStorage()): LocalCopy | null {
  if (storage === null) return null;
  let raw: string | null;
  try {
    raw = storage.getItem(localCopyKey(postId, userId));
  } catch {
    return null;
  }
  if (raw === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value)) return null;
  const { version, savedAt, title, excerpt, doc, meta } = value;
  if (typeof version !== 'number' || typeof savedAt !== 'number' || typeof title !== 'string' || !isDoc(doc)) return null;
  const copy: LocalCopy = { version, savedAt, title, doc, meta: isRecord(meta) ? meta : {} };
  if (typeof excerpt === 'string') copy.excerpt = excerpt;
  return copy;
}

/** Writes the copy; false when the storage refused it (full, or switched off). */
export function writeLocalCopy(postId: number, userId: number, copy: LocalCopy, storage: Storage | null = defaultStorage()): boolean {
  if (storage === null) return false;
  try {
    storage.setItem(localCopyKey(postId, userId), JSON.stringify(copy));
    return true;
  } catch {
    return false;
  }
}

export function removeLocalCopy(postId: number, userId: number, storage: Storage | null = defaultStorage()): void {
  if (storage === null) return;
  try {
    storage.removeItem(localCopyKey(postId, userId));
  } catch {
    // Nothing to do: a storage that cannot be written to holds no copy either.
  }
}
