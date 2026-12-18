// Checks the core migrations (PLAN 5.2):
// 1. files in packages/server/src/db/migrations/ are named NNNN_name.ts, numbered 0001 up with no gap or duplicate;
// 2. every migration is listed in packages/server/src/db/checksums.json with the sha256 of its file, and every
//    listed migration still exists, so a merged migration never changes;
// 3. a fresh database migrated with the built migrations (packages/server/dist/db/migrations/*.js) matches the
//    committed packages/server/src/db/schema.sql. Run after `npm run build`.
//
//   node scripts/check-migrations.mjs                  check
//   node scripts/check-migrations.mjs --add-checksums  list new migrations in checksums.json (never changes one)
//   node scripts/check-migrations.mjs --write-schema   write schema.sql from the built migrations
//
// checksums.json is {"0001_init.ts": "<sha256 hex>", ...}. schema.sql holds every CREATE statement of
// sqlite_master after migrating, tables first, then indexes, triggers and views, each sorted by name.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dbDir = join(root, 'packages', 'server', 'src', 'db');
const migrationsDir = join(dbDir, 'migrations');
const builtDir = join(root, 'packages', 'server', 'dist', 'db', 'migrations');
const checksumsFile = join(dbDir, 'checksums.json');
const schemaFile = join(dbDir, 'schema.sql');
const NAME = /^(\d{4})_[a-z0-9_]+\.ts$/;

const args = new Set(process.argv.slice(2));
const problems = [];

const files = existsSync(migrationsDir)
  ? readdirSync(migrationsDir)
      .filter((name) => name.endsWith('.ts') && !name.endsWith('.d.ts'))
      .sort()
  : [];
if (files.length === 0) {
  console.log('check-migrations: no migrations yet');
  process.exit(0);
}

// 1. names and numbering
files.forEach((name, i) => {
  const match = NAME.exec(name);
  if (!match) {
    problems.push(`${name}: name must be NNNN_name.ts in lowercase`);
    return;
  }
  const expected = String(i + 1).padStart(4, '0');
  if (match[1] !== expected) problems.push(`${name}: expected number ${expected} (a gap or a duplicate)`);
});

// 2. checksums
// Line endings are normalized, so a Windows checkout hashes the same.
const sha256 = (name) =>
  createHash('sha256').update(readFileSync(join(migrationsDir, name), 'utf8').replace(/\r\n/g, '\n')).digest('hex');
let checksums = {};
if (existsSync(checksumsFile)) checksums = JSON.parse(readFileSync(checksumsFile, 'utf8'));
if (args.has('--add-checksums')) {
  for (const name of files) checksums[name] ??= sha256(name);
  const sorted = Object.fromEntries(Object.entries(checksums).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(checksumsFile, `${JSON.stringify(sorted, null, 2)}\n`);
  console.log(`check-migrations: wrote ${Object.keys(sorted).length} checksum(s) to checksums.json`);
}
for (const name of files) {
  if (!(name in checksums)) problems.push(`${name}: not in db/checksums.json (run with --add-checksums)`);
  else if (checksums[name] !== sha256(name)) problems.push(`${name}: changed after it was merged; add a new migration instead`);
}
for (const name of Object.keys(checksums)) {
  if (!files.includes(name)) problems.push(`${name}: listed in db/checksums.json but the file is gone`);
}

// 3. schema.sql against a fresh database
async function freshSchema() {
  const built = files.map((name) => join(builtDir, name.replace(/\.ts$/, '.js')));
  const missing = built.filter((file) => !existsSync(file));
  if (missing.length > 0) {
    problems.push(`packages/server/dist/db/migrations: ${missing.length} migration(s) not built; run npm run build first`);
    return null;
  }
  const require = createRequire(join(root, 'packages', 'server', 'package.json'));
  const Database = require('better-sqlite3');
  const db = new Database(':memory:');
  for (const file of built) {
    const migration = await import(pathToFileURL(file).href);
    db.pragma('foreign_keys = OFF');
    db.exec('BEGIN');
    if (typeof migration.sql === 'string') db.exec(migration.sql);
    if (typeof migration.up === 'function') migration.up(db);
    db.exec('COMMIT');
  }
  const rows = db
    .prepare(
      `SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'
       ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 WHEN 'trigger' THEN 2 ELSE 3 END, name`,
    )
    .all();
  db.close();
  const header = '-- Folio schema after every core migration. Written by scripts/check-migrations.mjs --write-schema.\n';
  return header + rows.map((row) => `${row.sql};\n`).join('');
}

const schema = await freshSchema();
if (schema !== null) {
  if (args.has('--write-schema')) {
    writeFileSync(schemaFile, schema);
    console.log('check-migrations: wrote db/schema.sql');
  } else if (!existsSync(schemaFile)) {
    problems.push('db/schema.sql: missing (run with --write-schema)');
  } else if (readFileSync(schemaFile, 'utf8') !== schema) {
    problems.push('db/schema.sql: differs from a fresh database migrated to the newest version');
  }
}

if (problems.length > 0) {
  console.error(problems.join('\n'));
  console.error(`check-migrations: ${problems.length} problem(s)`);
  process.exit(1);
}
console.log(`check-migrations: ${files.length} migration(s) ok`);
