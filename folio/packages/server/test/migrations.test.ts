import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MigrationError, coreMigrations, migrate, migrationStatus, type Migration } from '../src/db/migrate.js';
import { openDatabase, schemaVersion, tableExists } from '../src/db/open.js';
import { memoryLogger } from '../src/log.js';
import { appPaths } from '../src/paths.js';
import { tempDir } from './support.js';

const dirs: string[] = [];
function freshDir(): string {
  const dir = tempDir();
  dirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('migrations', () => {
  it('creates the whole schema on a fresh database', async () => {
    const dir = freshDir();
    const db = openDatabase(join(dir, 'folio.sqlite'));
    const log = memoryLogger();
    const result = await migrate(db, { backupsDir: dir, folioVersion: '0.1.0', log });
    expect(result).toMatchObject({ from: 0, to: 1, applied: ['0001_init'], snapshot: null, changed: [] });
    expect(schemaVersion(db)).toBe(1);
    for (const table of ['options', 'users', 'sessions', 'posts', 'posts_fts', 'media', 'comments', 'tasks', 'jobs', 'webhooks']) {
      expect(tableExists(db, table), table).toBe(true);
    }
    expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(db.pragma('foreign_key_check')).toEqual([]);
    const row = db.prepare('SELECT name, sha256, folio_version FROM schema_migrations').get() as Record<string, string>;
    const checksums = JSON.parse(readFileSync(appPaths.dbChecksums, 'utf8')) as Record<string, string>;
    expect(row).toEqual({ name: '0001_init', sha256: checksums['0001_init.ts'], folio_version: '0.1.0' });

    const again = await migrate(db, { backupsDir: dir, folioVersion: '0.1.0', log });
    expect(again.applied).toEqual([]);
    db.close();
  });

  it('matches the committed schema.sql', async () => {
    const db = openDatabase(':memory:');
    await migrate(db, { backupsDir: null, folioVersion: 'test', log: memoryLogger() });
    const rows = db
      .prepare(
        `SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'
         ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 WHEN 'trigger' THEN 2 ELSE 3 END, name`,
      )
      .all() as { sql: string }[];
    const committed = readFileSync(join(appPaths.migrationSources, '..', 'schema.sql'), 'utf8');
    for (const { sql } of rows) expect(committed).toContain(`${sql};`);
    db.close();
  });

  it('detects a migration whose checksum changed after it was applied', async () => {
    const db = openDatabase(':memory:');
    const log = memoryLogger();
    await migrate(db, { backupsDir: null, folioVersion: 'test', log });
    const edited: Migration[] = coreMigrations().map((m) => ({ ...m, sha256: 'f'.repeat(64) }));
    expect(migrationStatus(db, edited).changed).toEqual(['0001_init']);
    const result = await migrate(db, { backupsDir: null, folioVersion: 'test', log, migrations: edited });
    expect(result.changed).toEqual(['0001_init']);
    expect(log.records.some((r) => r['level'] === 'warn' && r['migration'] === '0001_init')).toBe(true);
    db.close();
  });

  it('refuses a schema newer than the code with exit code 78', async () => {
    const db = openDatabase(':memory:');
    await migrate(db, { backupsDir: null, folioVersion: 'test', log: memoryLogger() });
    db.pragma('user_version = 99');
    const error = await migrate(db, { backupsDir: null, folioVersion: 'test', log: memoryLogger() }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MigrationError);
    expect((error as MigrationError).exitCode).toBe(78);
    expect((error as MigrationError).message).toBe(
      'This database was written by a newer Folio (schema 99). Restore a backup from before the upgrade, or run the newer image.',
    );
    db.close();
  });

  it('snapshots before migrating an existing database and keeps the last three', async () => {
    const dir = freshDir();
    const db = openDatabase(join(dir, 'folio.sqlite'));
    const log = memoryLogger();
    await migrate(db, { backupsDir: dir, folioVersion: 'test', log });
    let clock = Date.UTC(2026, 11, 18, 12, 0, 0);
    const extra = (version: number): Migration => ({
      version,
      name: `${String(version).padStart(4, '0')}_extra`,
      sha256: String(version).repeat(64).slice(0, 64),
      sql: `CREATE TABLE extra_${version} (id INTEGER PRIMARY KEY);`,
    });
    const list: Migration[] = [...coreMigrations()];
    for (let v = 2; v <= 5; v++) {
      list.push(extra(v));
      clock += 60_000;
      const result = await migrate(db, { backupsDir: dir, folioVersion: 'test', log, migrations: list, now: () => clock });
      expect(result.snapshot).toMatch(new RegExp(`pre-migration-${v - 1}-${v}-\\d{8}-\\d{6}\\.sqlite$`));
      expect(existsSync(result.snapshot ?? '')).toBe(true);
    }
    expect(readdirSync(dir).filter((n) => n.startsWith('pre-migration-'))).toHaveLength(3);
    expect(schemaVersion(db)).toBe(5);
    db.close();
  });

  it('rolls back a failing migration and names the snapshot', async () => {
    const dir = freshDir();
    const db = openDatabase(join(dir, 'folio.sqlite'));
    await migrate(db, { backupsDir: dir, folioVersion: 'test', log: memoryLogger() });
    const broken: Migration = { version: 2, name: '0002_broken', sha256: 'a'.repeat(64), sql: 'CREATE TABLE ok_part (id INTEGER); NOT SQL;' };
    const error = await migrate(db, {
      backupsDir: dir,
      folioVersion: 'test',
      log: memoryLogger(),
      migrations: [...coreMigrations(), broken],
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MigrationError);
    expect((error as MigrationError).exitCode).toBe(1);
    expect((error as MigrationError).snapshot).toMatch(/pre-migration-1-2-/);
    expect(schemaVersion(db)).toBe(1);
    expect(tableExists(db, 'ok_part')).toBe(false);
    db.close();
  });
});
