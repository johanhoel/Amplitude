// Opening the database (PLAN 5): one SQLite file, one better-sqlite3 connection per process, these pragmas.
import BetterSqlite3, { type Database } from 'better-sqlite3';

export type { Database };

/** The pragmas of PLAN 5, in the order they are set. */
export const PRAGMAS = [
  'journal_mode = WAL',
  'synchronous = NORMAL',
  'foreign_keys = ON',
  'busy_timeout = 5000',
  'temp_store = MEMORY',
  'cache_size = -16000',
] as const;

/**
 * Opens (or creates) the database at `file` with the pragmas of PLAN 5. `:memory:` works for tests; its journal
 * stays in memory. The CLI uses the same function, so it waits up to 5 s for the running server's locks.
 */
export function openDatabase(file: string, opts: { readonly?: boolean; fileMustExist?: boolean } = {}): Database {
  const db = new BetterSqlite3(file, { readonly: opts.readonly ?? false, fileMustExist: opts.fileMustExist ?? false });
  for (const pragma of PRAGMAS) {
    if (opts.readonly && pragma.startsWith('journal_mode')) continue;
    db.pragma(pragma);
  }
  return db;
}

/** The schema version: `PRAGMA user_version`, which the migration runner sets after each migration (5.2). */
export function schemaVersion(db: Database): number {
  return Number(db.pragma('user_version', { simple: true }));
}

/** True when a table of that name exists. */
export function tableExists(db: Database, name: string): boolean {
  return db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !== undefined;
}
