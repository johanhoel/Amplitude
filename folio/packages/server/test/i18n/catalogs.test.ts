import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CatalogError,
  getI18n,
  I18n,
  initI18n,
  loadShippedCatalogs,
  peekI18n,
  t,
  translatorFor,
} from '../../src/i18n/catalogs.js';
import { addOverride, makeDb, makeEmptyDb, makeTree, memoryLogger, SAMPLE_TREE, writeTree } from './helpers.js';

const NBSP = '\u00a0';
const trees: (() => void)[] = [];

function sample(extra: Record<string, unknown> = {}): string {
  const { root, cleanup } = makeTree({ ...SAMPLE_TREE, ...extra });
  trees.push(cleanup);
  return root;
}

function open(root: string, opts: Partial<ConstructorParameters<typeof I18n>[0]> = {}): I18n {
  return new I18n({
    localesDir: join(root, 'locales'),
    extensionRoots: [
      { kind: 'theme', dir: join(root, 'themes') },
      { kind: 'plugin', dir: join(root, 'plugins') },
    ],
    log: memoryLogger(),
    ...opts,
  });
}

afterEach(() => {
  for (const cleanup of trees.splice(0)) cleanup();
});

describe('loading the shipped catalogs', () => {
  it('merges every area file of a domain per language', () => {
    const i18n = open(sample());
    expect(i18n.t('admin', 'en', 'shell.title')).toBe('Dashboard');
    expect(i18n.t('admin', 'en', 'server.errors.not_found')).toBe('Not found.');
    expect(i18n.t('admin', 'fi', 'server.errors.not_found')).toBe('Ei löytynyt.');
    expect(i18n.t('templates', 'en', 'tpl.about.name')).toBe('About us');
    expect(i18n.t('site', 'sv', 'read_more')).toBe('Läs mer');
    expect(i18n.domains()).toEqual(['admin', 'plugin.forms', 'site', 'templates', 'theme.base', 'theme.fjord']);
    expect(i18n.shippedLanguages('admin')).toEqual(['en', 'fi', 'pt', 'pt-br', 'sv']);
  });

  it('fails on a key defined in two files of the same domain and language, naming both', () => {
    const root = sample({ 'locales/admin/shell/extra/en.json': { 'shell.title': 'Again' } });
    let error: unknown;
    try {
      loadShippedCatalogs(join(root, 'locales'));
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(CatalogError);
    const { problems } = error as CatalogError;
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('"shell.title" is defined twice');
    expect(problems[0]).toContain('admin/shell/en.json');
    expect(problems[0]).toContain('admin/shell/extra/en.json');
  });

  it('allows the same key in two languages and in two domains', () => {
    const root = sample({ 'locales/site/fi.json': { read_more: 'Lue lisää' } });
    expect(() => loadShippedCatalogs(join(root, 'locales'))).not.toThrow();
  });

  it('fails on a file that is not JSON or holds something other than texts', () => {
    const root = sample({
      'locales/site/da.json': '{ "read_more": ',
      'locales/site/nb.json': { read_more: ['Les', 'mer'] },
    });
    expect(() => open(root)).toThrow(CatalogError);
    try {
      open(root);
    } catch (e) {
      const problems = (e as CatalogError).problems.join('\n');
      expect(problems).toContain('site/da.json: not valid JSON');
      expect(problems).toContain('site/nb.json: key "read_more" must be a string or a plural object');
    }
  });

  it('ignores files whose name is not a language code', () => {
    const root = sample({ 'locales/site/README.json': { read_more: 'x' }, 'locales/site/notes.txt': 'x' });
    expect(open(root).t('site', 'en', 'read_more')).toBe('Read more');
  });

  it('starts with empty core domains when the locales folder is missing', () => {
    const i18n = new I18n({ localesDir: '/nonexistent/folio-locales', extensionRoots: [], log: memoryLogger() });
    expect(i18n.domains()).toEqual(['admin', 'site', 'templates']);
    expect(i18n.shippedLanguages('admin')).toEqual([]);
    expect(i18n.t('admin', 'en', 'shell.title')).toBe('shell.title');
  });
});

describe('lookups', () => {
  it('falls back from a language to English', () => {
    const i18n = open(sample());
    expect(i18n.t('admin', 'sv', 'shell.title')).toBe('Översikt');
    expect(i18n.t('admin', 'sv', 'shell.only_english')).toBe('Only in English');
  });

  it('falls back from pt-br to pt, then English', () => {
    const tr = open(sample()).translatorFor('admin', 'pt-br');
    expect([tr('shell.only_english'), tr('shell.title'), tr('server.errors.not_found')]).toEqual([
      'Só no Brasil',
      'Painel',
      'Not found.',
    ]);
  });

  it('picks plural forms and formats numbers for the language', () => {
    const i18n = open(sample());
    expect(i18n.t('admin', 'sv', 'shell.comments', { count: 1 })).toBe('1 kommentar');
    expect(i18n.t('admin', 'sv', 'shell.comments', { count: 1500 })).toBe(`1${NBSP}500 kommentarer`);
    expect(i18n.t('admin', 'en', 'shell.comments', { count: 1500 })).toBe('1,500 comments');
  });

  it('gives the key itself for a missing key and logs it once', () => {
    const log = memoryLogger();
    const i18n = open(sample(), { log });
    expect(i18n.t('admin', 'sv', 'shell.nowhere')).toBe('shell.nowhere');
    expect(i18n.t('admin', 'sv', 'shell.nowhere')).toBe('shell.nowhere');
    expect(i18n.t('admin', 'fi', 'shell.nowhere')).toBe('shell.nowhere');
    expect(log.lines.filter((l) => l.msg === 'i18n: no text for key')).toEqual([
      { level: 'warn', msg: 'i18n: no text for key', data: { key: 'shell.nowhere', lang: 'sv' } },
    ]);
  });

  it('treats a key starting with = as literal text', () => {
    expect(open(sample()).t('plugin.forms', 'sv', '=Client name')).toBe('Client name');
  });

  it('lets a plugin fall back to site', () => {
    const i18n = open(sample());
    expect(i18n.domainChain('plugin.forms')).toEqual(['plugin.forms', 'site']);
    const tr = i18n.translatorFor('plugin.forms', 'sv');
    expect([tr('fields.email'), tr('read_more')]).toEqual(['E-post', 'Läs mer']);
  });

  it('lets a child theme fall back to its parent, then site', () => {
    const i18n = open(sample());
    expect(i18n.domainChain('theme.fjord')).toEqual(['theme.fjord', 'theme.base', 'site']);
    expect(i18n.domainChain('theme.base')).toEqual(['theme.base', 'site']);
    const tr = i18n.translatorFor('theme.fjord', 'sv');
    expect([tr('manifest.name'), tr('menus.primary'), tr('search.label')]).toEqual(['Fjord', 'Main menu', 'Sök']);
  });

  it('keeps the parent in the chain of a child theme with no strings of its own', () => {
    const i18n = open(sample({ 'themes/plain/theme.json': { id: 'plain', parent: 'base' } }));
    expect(i18n.domainChain('theme.plain')).toEqual(['theme.plain', 'theme.base', 'site']);
    expect(i18n.t('theme.plain', 'en', 'menus.primary')).toBe('Main menu');
  });

  it('takes an explicit list of domains', () => {
    const tr = open(sample()).translatorFor(['site', 'admin'], 'sv');
    expect([tr('read_more'), tr('shell.title')]).toEqual(['Läs mer', 'Översikt']);
  });

  it('answers an unknown domain with the key', () => {
    expect(open(sample()).t('plugin.nothing', 'en', 'manifest.name')).toBe('manifest.name');
  });
});

describe('extension folders', () => {
  it('skips an installed folder that reuses a bundled id', () => {
    const root = sample({ 'data/plugins/forms/i18n/en.json': { 'manifest.name': 'Not this one' } });
    const log = memoryLogger();
    const i18n = open(root, {
      log,
      extensionRoots: [
        { kind: 'plugin', dir: join(root, 'plugins') },
        { kind: 'plugin', dir: join(root, 'data', 'plugins') },
      ],
    });
    expect(i18n.t('plugin.forms', 'en', 'manifest.name')).toBe('Forms');
    expect(log.lines.some((l) => l.msg === 'i18n: skipped a second folder with the same id')).toBe(true);
  });

  it('skips a broken extension file with a log line instead of failing', () => {
    const root = sample({ 'plugins/broken/i18n/en.json': '{ nope', 'plugins/broken/i18n/sv.json': { 'a.b': 'Hej' } });
    const log = memoryLogger();
    const i18n = open(root, { log });
    expect(i18n.t('plugin.broken', 'sv', 'a.b')).toBe('Hej');
    expect(log.lines.some((l) => l.msg === 'i18n: skipped part of an extension catalog')).toBe(true);
  });

  it('loads and removes an extension at run time', () => {
    const root = sample({ 'later/i18n/en.json': { 'manifest.name': 'Later' } });
    const i18n = open(root);
    const before = i18n.generation;
    i18n.loadExtension('plugin.later', join(root, 'later', 'i18n'));
    expect(i18n.generation).not.toBe(before);
    expect(i18n.t('plugin.later', 'en', 'manifest.name')).toBe('Later');
    i18n.removeExtension('plugin.later');
    expect(i18n.t('plugin.later', 'en', 'manifest.name')).toBe('manifest.name');
    expect(() => i18n.loadExtension('admin', join(root, 'later', 'i18n'))).toThrow('not a theme or plugin domain');
  });
});

describe('overrides from string_translations', () => {
  it('beat the shipped text, plurals included, and a reset brings the shipped text back', () => {
    const db = makeDb();
    addOverride(db, { domain: 'admin', lang: 'sv', key: 'shell.title', value: 'Start' });
    addOverride(db, { domain: 'admin', lang: 'sv', key: 'shell.comments', value: { one: 'en kommentar', other: '{count} st' } });
    const i18n = open(sample(), { db });
    expect(i18n.t('admin', 'sv', 'shell.title')).toBe('Start');
    expect(i18n.t('admin', 'sv', 'shell.comments', { count: 1 })).toBe('en kommentar');
    expect(i18n.t('admin', 'sv', 'shell.comments', { count: 3 })).toBe('3 st');
    expect(i18n.t('admin', 'en', 'shell.title')).toBe('Dashboard');

    db.prepare("DELETE FROM string_translations WHERE key = 'shell.title'").run();
    expect(i18n.t('admin', 'sv', 'shell.title')).toBe('Start');
    i18n.reloadOverrides();
    expect(i18n.t('admin', 'sv', 'shell.title')).toBe('Översikt');
  });

  it('add text for a language with no shipped file', () => {
    const db = makeDb();
    addOverride(db, { domain: 'admin', lang: 'de', key: 'shell.title', value: 'Übersicht' });
    const i18n = open(sample(), { db });
    expect(i18n.t('admin', 'de', 'shell.title')).toBe('Übersicht');
    expect(i18n.t('admin', 'de', 'shell.only_english')).toBe('Only in English');
  });

  it('ignore a plural row that is not a plural object', () => {
    const db = makeDb();
    db.prepare(
      `INSERT INTO string_translations (domain, lang, key, value, is_plural, source_hash, updated_at)
       VALUES ('admin', 'sv', 'shell.comments', '"nope"', 1, '', 0)`,
    ).run();
    const log = memoryLogger();
    const i18n = open(sample(), { db, log });
    expect(i18n.t('admin', 'sv', 'shell.comments', { count: 2 })).toBe('2 kommentarer');
    expect(log.lines.some((l) => l.msg.startsWith('i18n: ignored a plural override'))).toBe(true);
  });

  it('are skipped when the database has no string_translations table yet', () => {
    const i18n = open(sample(), { db: makeEmptyDb() });
    expect(i18n.t('admin', 'sv', 'shell.title')).toBe('Översikt');
  });
});

describe('the process catalog set (PLAN 3.5)', () => {
  it('t() and translatorFor() read what initI18n loaded', () => {
    const root = sample();
    const db = makeDb();
    const loaded = initI18n({
      db,
      localesDir: join(root, 'locales'),
      extensionRoots: [{ kind: 'plugin', dir: join(root, 'plugins') }],
      log: memoryLogger(),
    });
    expect(peekI18n()).toBe(loaded);
    expect(getI18n()).toBe(loaded);
    expect(loaded.db).toBe(db);
    expect(t('admin', 'sv', 'shell.title')).toBe('Översikt');
    expect(t('admin', 'sv', 'shell.comments', { count: 2 })).toBe('2 kommentarer');
    expect(translatorFor('plugin.forms', 'sv')('read_more')).toBe('Läs mer');
  });

  it('picks up files written after a reload of an extension', () => {
    const root = sample();
    const i18n = open(root);
    writeTree(root, { 'plugins/forms/i18n/fi.json': { 'manifest.name': 'Lomakkeet' } });
    expect(i18n.t('plugin.forms', 'fi', 'manifest.name')).toBe('Forms');
    i18n.loadExtension('plugin.forms', join(root, 'plugins', 'forms', 'i18n'));
    expect(i18n.t('plugin.forms', 'fi', 'manifest.name')).toBe('Lomakkeet');
  });
});
