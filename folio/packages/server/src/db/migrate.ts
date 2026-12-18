// The core migration runner (PLAN 5.2, 15.5 steps 4 and 5). It runs at every start, before listen(): it refuses a
// database newer than the code, snapshots a database that has data before changing it, then applies each pending
// migration in its own transaction and records its checksum.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { Database } from 'better-sqlite3';
import type { Logger } from '../log.js';
import { appPaths } from '../paths.js';
import * as m0001 from './migrations/0001_init.js';
import { schemaVersion, tableExists } from './open.js';

/** A migration module (5.2): optional `sql`, then optional `up(db)` in the same transaction. */
export interface MigrationModule {
  sql?: string;
  up?: (db: Database) => void;
}

export interface Migration extends MigrationModule {
  version: number;
  /** The file name without `.ts`: `0001_init`. */
  name: string;
  /** The sha256 recorded in schema_migrations: the file's entry in db/checksums.json (5.2). */
  sha256: string;
}

export interface AppliedMigration {
  version: number;
  name: string;
  sha256: string;
  appliedAt: number;
  folioVersion: string;
}

export interface MigrationStatus {
  /** PRAGMA user_version. */
  current: number;
  /** The newest migration in the code. */
  latest: number;
  applied: AppliedMigration[];
  pending: Migration[];
  /** Names of applied migrations whose checksum differs from the code's. */
  changed: string[];
}

export interface MigrateResult {
  from: number;
  to: number;
  applied: string[];
  /** The pre-migration snapshot, or null when none was needed. */
  snapshot: string | null;
  changed: string[];
}

export type MigrationErrorCode = 'schema_too_new' | 'migration_failed';

/** Why the server must not start. index.ts exits with `exitCode` (78 for a newer schema, 15.5 step 4). */
export class MigrationError extends Error {
  readonly code: MigrationErrorCode;
  readonly exitCode: number;
  readonly migration: string | null;
  readonly snapshot: string | null;

  constructor(code: MigrationErrorCode, message: string, opts: { migration?: string; snapshot?: string | null } = {}) {
    super(message);
    this.name = 'MigrationError';
    this.code = code;
    this.exitCode = code === 'schema_too_new' ? 78 : 1;
    this.migration = opts.migration ?? null;
    this.snapshot = opts.snapshot ?? null;
  }
}

/** Every core migration module, in order. A new migration adds its import and a line here. */
const MODULES: readonly (readonly [string, MigrationModule])[] = [['0001_init', m0001]];

/** How many pre-migration snapshots core keeps (5.2). */
export const KEEP_SNAPSHOTS = 3;

function sha256Hex(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function readChecksums(file: string): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (typeof parsed !== 'object' || parsed === null) return {};
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) if (typeof value === 'string') out[key] = value;
    return out;
  } catch (_e) {
    return {};
  }
}

/**
 * The checksum of a migration: its entry in db/checksums.json, else the sha256 of its source file with Windows line
 * endings normalized (what `check-migrations.mjs --add-checksums` would write), else the sha256 of its SQL.
 */
function checksumOf(name: string, module: MigrationModule, checksums: Record<string, string>): string {
  const listed = checksums[`${name}.ts`];
  if (listed !== undefined) return listed;
  const source = join(appPaths.migrationSources, `${name}.ts`);
  if (existsSync(source)) return sha256Hex(readFileSync(source, 'utf8').replace(/\r\n/g, '\n'));
  return sha256Hex(module.sql ?? '');
}

/** The core migrations with their checksums. */
export function coreMigrations(checksumsFile: string = appPaths.dbChecksums): Migration[] {
  const checksums = readChecksums(checksumsFile);
  return MODULES.map(([name, module]) => ({
    version: Number(name.slice(0, 4)),
    name,
    sha256: checksumOf(name, module, checksums),
    ...(module.sql !== undefined ? { sql: module.sql } : {}),
    ...(module.up !== undefined ? { up: module.up } : {}),
  }));
}

interface AppliedRow {
  version: number;
  name: string;
  sha256: string;
  applied_at: number;
  folio_version: string;
}

function appliedMigrations(db: Database): AppliedMigration[] {
  if (!tableExists(db, 'schema_migrations')) return [];
  const rows = db
    .prepare('SELECT version, name, sha256, applied_at, folio_version FROM schema_migrations ORDER BY version')
    .all() as AppliedRow[];
  return rows.map((r) => ({
    version: r.version,
    name: r.name,
    sha256: r.sha256,
    appliedAt: r.applied_at,
    folioVersion: r.folio_version,
  }));
}

/** Applied and pending migrations, and applied ones whose checksum changed (`folio migrate --status`). */
export function migrationStatus(db: Database, migrations: readonly Migration[] = coreMigrations()): MigrationStatus {
  const applied = appliedMigrations(db);
  const byVersion = new Map(applied.map((a) => [a.version, a]));
  const current = schemaVersion(db);
  const pending = migrations.filter((m) => m.version > current && !byVersion.has(m.version));
  const changed = migrations
    .filter((m) => {
      const row = byVersion.get(m.version);
      return row !== undefined && row.sha256 !== m.sha256;
    })
    .map((m) => m.name);
  const latest = migrations.reduce((max, m) => Math.max(max, m.version), 0);
  return { current, latest, applied, pending, changed };
}

/** `20261218-171300`, UTC. */
function stamp(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
}

/** The pre-migration snapshots in `backupsDir`, newest first. */
export function preMigrationSnapshots(backupsDir: string): string[] {
  let names: string[];
  try {
    names = readdirSync(backupsDir);
  } catch (_e) {
    return [];
  }
  return names
    .filter((name) => /^pre-migration-\d+-\d+-[\d-]+\.sqlite$/.test(name))
    .map((name) => join(backupsDir, name))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs || b.localeCompare(a));
}

function pruneSnapshots(backupsDir: string, keep: number, log: Logger): void {
  for (const file of preMigrationSnapshots(backupsDir).slice(keep)) {
    try {
      unlinkSync(file);
    } catch (e) {
      log.warn('could not delete an old pre-migration snapshot', { file, error: e instanceof Error ? e.message : String(e) });
    }
  }
}

export interface MigrateOptions {
  /** Where the pre-migration snapshot goes (`/data/backups`); null skips it (tests, in-memory databases). */
  backupsDir: string | null;
  folioVersion: string;
  log: Logger;
  migrations?: readonly Migration[];
  now?: () => number;
}

/** Runs one migration as 5.2 step 3 says. Throws MigrationError; the database stays on the old schema. */
function applyOne(db: Database, m: Migration, folioVersion: string, now: number, snapshot: string | null): void {
  db.pragma('foreign_keys = OFF');
  try {
    db.exec('BEGIN');
    try {
      if (m.sql !== undefined) db.exec(m.sql);
      m.up?.(db);
      const problems = db.pragma('foreign_key_check') as unknown[];
      if (problems.length > 0) throw new Error(`foreign_key_check found ${problems.length} row(s) that break a foreign key`);
      db.prepare(
        'INSERT INTO schema_migrations (version, name, sha256, applied_at, folio_version) VALUES (?, ?, ?, ?, ?)',
      ).run(m.version, m.name, m.sha256, now, folioVersion);
      db.pragma(`user_version = ${m.version}`);
      db.exec('COMMIT');
    } catch (e) {
      if (db.inTransaction) db.exec('ROLLBACK');
      const reason = e instanceof Error ? e.message : String(e);
      const where = snapshot ? ` The snapshot taken before migrating is ${snapshot}.` : '';
      throw new MigrationError('migration_failed', `Migration ${m.name} failed: ${reason}.${where}`, {
        migration: m.name,
        snapshot,
      });
    }
  } finally {
    db.pragma('foreign_keys = ON');
  }
}

/**
 * Brings the database to the newest schema (5.2). Refuses a newer schema with MigrationError `schema_too_new`
 * (exit 78); a failed migration throws `migration_failed` with the snapshot path.
 */
export async function migrate(db: Database, opts: MigrateOptions): Promise<MigrateResult> {
  const migrations = [...(opts.migrations ?? coreMigrations())].sort((a, b) => a.version - b.version);
  const now = opts.now ?? Date.now;
  const status = migrationStatus(db, migrations);

  if (status.current > status.latest) {
    // The text of 15.5 step 4; compose restarts the container and the log says the same each time.
    throw new MigrationError(
      'schema_too_new',
      `This database was written by a newer Folio (schema ${status.current}). Restore a backup from before the upgrade, or run the newer image.`,
    );
  }

  for (const name of status.changed) {
    opts.log.warn('a core migration changed after it was applied; migrations must never be edited', { migration: name });
  }

  if (status.pending.length === 0) {
    return { from: status.current, to: status.current, applied: [], snapshot: null, changed: status.changed };
  }

  const to = status.pending[status.pending.length - 1]?.version ?? status.current;
  let snapshot: string | null = null;
  if (status.current > 0 && opts.backupsDir !== null) {
    snapshot = join(opts.backupsDir, `pre-migration-${status.current}-${to}-${stamp(now())}.sqlite`);
    opts.log.info('taking a snapshot before migrating', { from: status.current, to, file: snapshot });
    await db.backup(snapshot);
    pruneSnapshots(opts.backupsDir, KEEP_SNAPSHOTS, opts.log);
  }

  const applied: string[] = [];
  for (const m of status.pending) {
    applyOne(db, m, opts.folioVersion, now(), snapshot);
    applied.push(m.name);
    opts.log.info('applied migration', { migration: m.name, version: m.version });
  }
  return { from: status.current, to: schemaVersion(db), applied, snapshot, changed: status.changed };
}
