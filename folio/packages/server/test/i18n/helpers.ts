// Fixtures for the i18n tests: catalog trees in a temp folder and an in-memory database with the tables the
// i18n code reads (PLAN 5.1).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import Database from 'better-sqlite3';
import type { Logger } from '../../src/log.js';

/** Writes `files` (path relative to the root -> JSON value or raw text) under a new temp folder. */
export function makeTree(files: Record<string, unknown>): { root: string; cleanup: () => void } {
  const root = mkdtempSync(join(tmpdir(), 'folio-i18n-'));
  writeTree(root, files);
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

export function writeTree(root: string, files: Record<string, unknown>): void {
  for (const [path, content] of Object.entries(files)) {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n`);
  }
}

/** The tables of 0001_init that the i18n code reads, with the columns of PLAN 5.1. */
export function makeDb(): Database.Database {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE options (name TEXT PRIMARY KEY, value TEXT NOT NULL, autoload INTEGER NOT NULL DEFAULT 1) WITHOUT ROWID;
    CREATE TABLE ui_languages (code TEXT PRIMARY KEY, added_at INTEGER NOT NULL) WITHOUT ROWID;
    CREATE TABLE string_translations (
      domain TEXT NOT NULL, lang TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL,
      is_plural INTEGER NOT NULL DEFAULT 0, source_hash TEXT NOT NULL,
      updated_by INTEGER, updated_at INTEGER NOT NULL,
      PRIMARY KEY (domain, lang, key)) WITHOUT ROWID;
  `);
  return db;
}

/** A database from before the migrations ran: none of the tables above. */
export function makeEmptyDb(): Database.Database {
  return new Database(':memory:');
}

export function setOption(db: Database.Database, name: string, value: unknown): void {
  db.prepare('INSERT OR REPLACE INTO options (name, value) VALUES (?, ?)').run(name, JSON.stringify(value));
}

export function addOverride(
  db: Database.Database,
  row: { domain: string; lang: string; key: string; value: string | Record<string, string> },
): void {
  const plural = typeof row.value !== 'string';
  db.prepare(
    `INSERT OR REPLACE INTO string_translations (domain, lang, key, value, is_plural, source_hash, updated_at)
     VALUES (?, ?, ?, ?, ?, '', 0)`,
  ).run(row.domain, row.lang, row.key, plural ? JSON.stringify(row.value) : row.value, plural ? 1 : 0);
}

export interface LogLine {
  level: string;
  msg: string;
  data?: object;
}

/** A Logger (PLAN 3.5) that keeps its lines. */
export function memoryLogger(lines: LogLine[] = []): Logger & { lines: LogLine[] } {
  const at =
    (level: string) =>
    (msg: string, data?: object): void => {
      lines.push(data === undefined ? { level, msg } : { level, msg, data });
    };
  const log = {
    lines,
    debug: at('debug'),
    info: at('info'),
    warn: at('warn'),
    error: at('error'),
    child: () => log,
  };
  return log;
}

/** A small shipped tree: admin areas shell and server, site, templates, a plugin and a parent and child theme. */
export const SAMPLE_TREE: Record<string, unknown> = {
  'locales/admin/shell/en.json': {
    'shell.title': 'Dashboard',
    'shell.only_english': 'Only in English',
    'shell.comments': { one: '{count} comment', other: '{count} comments' },
  },
  'locales/admin/shell/sv.json': {
    'shell.title': 'Översikt',
    'shell.comments': { one: '{count} kommentar', other: '{count} kommentarer' },
  },
  'locales/admin/shell/pt.json': { 'shell.title': 'Painel' },
  'locales/admin/shell/pt-br.json': { 'shell.only_english': 'Só no Brasil' },
  'locales/admin/server/en.json': {
    'server.errors.not_found': 'Not found.',
    'server.errors.validation_failed': 'Check the fields.',
  },
  'locales/admin/server/fi.json': { 'server.errors.not_found': 'Ei löytynyt.' },
  'locales/site/en.json': { read_more: 'Read more', 'search.label': 'Search' },
  'locales/site/sv.json': { read_more: 'Läs mer', 'search.label': 'Sök' },
  'locales/templates/common/en.json': { 'common.name.1': 'Anna' },
  'locales/templates/page-about/en.json': { 'tpl.about.name': 'About us' },
  'plugins/forms/i18n/en.json': { 'manifest.name': 'Forms', 'fields.email': 'Email' },
  'plugins/forms/i18n/sv.json': { 'manifest.name': 'Formulär', 'fields.email': 'E-post' },
  'themes/base/theme.json': { id: 'base', name: 'manifest.name' },
  'themes/base/i18n/en.json': { 'manifest.name': 'Base', 'menus.primary': 'Main menu' },
  'themes/fjord/theme.json': { id: 'fjord', parent: 'base', name: 'manifest.name' },
  'themes/fjord/i18n/en.json': { 'manifest.name': 'Fjord' },
};
