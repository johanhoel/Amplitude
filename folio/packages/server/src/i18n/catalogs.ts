// UI string catalogs on the server (PLAN 11.1, 3.3, 3.5): the shipped files under locales/, the i18n/ folders of
// themes and plugins, and the overrides from the Translations screen (`string_translations`).
//
// The module keeps one catalog set for the process. `t(domain, lang, key, vars?)` and `translatorFor(domain, lang)`
// are the interface of PLAN 3.5; `initI18n()` loads everything at start (api/i18n.ts calls it when the app is
// built, and index.ts may call it earlier). Before that, the first lookup loads the shipped files without overrides.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Database } from 'better-sqlite3';
import {
  CORE_DOMAINS,
  createTranslator,
  isMessage,
  isPluralMessage,
  parseDomain,
  pluginDomain,
  themeDomain,
  type Catalog,
  type DomainCatalogs,
  type Message,
  type Translate,
  type TranslateVars,
} from '@folio/shared/i18n';
import { localeFor } from '@folio/shared/lang';
import type { Logger } from '../log.js';
import { appPaths, dataPaths } from '../paths.js';

/** A folder whose subfolders are themes or plugins, each with an optional `i18n/<lang>.json` set. */
export interface ExtensionRoot {
  kind: 'theme' | 'plugin';
  dir: string;
}

export interface I18nOptions {
  /** The folder holding `admin/`, `site/` and `templates/`. Default: `locales/` of the install. */
  localesDir?: string;
  /** Default: the bundled themes and plugins, then the installed ones under `dataDir`. */
  extensionRoots?: readonly ExtensionRoot[];
  /** Adds `<dataDir>/themes` and `<dataDir>/plugins` to the default extension roots. */
  dataDir?: string | null;
  /** The source of `string_translations`, `ui_languages`, `options` and `users.locale`. */
  db?: Database | null;
  log?: Logger | null;
}

/** The shipped catalogs could not be loaded: a file that is not a flat catalog, or a key defined twice. */
export class CatalogError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(`UI string catalogs have ${problems.length} problem(s):\n${problems.join('\n')}`);
    this.name = 'CatalogError';
    this.problems = problems;
  }
}

type MutableCatalog = Record<string, Message>;

interface DomainEntry {
  /** Shipped text by language, every file of the domain merged. */
  shipped: Map<string, MutableCatalog>;
  /** Where each key of each language came from, to name both files of a duplicate. */
  origin: Map<string, Map<string, string>>;
  /** The parent theme's domain, for `theme.<id>` domains of child themes. */
  parent: string | null;
}

const CATALOG_FILE_RE = /^([a-z]{2,3}(?:-[a-z0-9]{2,8})?)\.json$/;
const MAX_TRANSLATORS = 200;

/** Keeps caches honest across instances: every change to any catalog set takes a new number. */
let generationCounter = 0;

function newCatalog(): MutableCatalog {
  return Object.create(null) as MutableCatalog;
}

function newEntry(parent: string | null = null): DomainEntry {
  return { shipped: new Map(), origin: new Map(), parent };
}

/** Every `<lang>.json` under `dir`, at any depth, sorted so the load order (and its error text) is stable. */
function catalogFiles(dir: string): { file: string; lang: string }[] {
  const found: { file: string; lang: string }[] = [];
  const walk = (current: string): void => {
    let names: string[];
    try {
      names = readdirSync(current).sort();
    } catch (_e) {
      return;
    }
    for (const name of names) {
      if (name.startsWith('.')) continue;
      const path = join(current, name);
      let isDir: boolean;
      try {
        isDir = statSync(path).isDirectory();
      } catch (_e) {
        continue;
      }
      if (isDir) {
        walk(path);
        continue;
      }
      const m = CATALOG_FILE_RE.exec(name);
      if (m?.[1] !== undefined) found.push({ file: path, lang: m[1] });
    }
  };
  walk(dir);
  return found;
}

/** A flat catalog file: an object whose values are strings or plural objects. Problems are added to `problems`. */
function readCatalogFile(file: string, label: string, problems: string[]): MutableCatalog | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    problems.push(`${label}: not valid JSON (${e instanceof Error ? e.message : String(e)})`);
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    problems.push(`${label}: must be a JSON object of keys and texts`);
    return null;
  }
  const catalog = newCatalog();
  for (const [key, value] of Object.entries(parsed)) {
    if (!isMessage(value)) {
      problems.push(`${label}: key "${key}" must be a string or a plural object with "other"`);
      continue;
    }
    catalog[key] = value;
  }
  return catalog;
}

/** Adds one file's keys to a domain; a key that another file of the same domain and language has is a problem. */
function mergeInto(entry: DomainEntry, lang: string, catalog: MutableCatalog, label: string, problems: string[]): void {
  let target = entry.shipped.get(lang);
  let origin = entry.origin.get(lang);
  if (!target || !origin) {
    target = newCatalog();
    origin = new Map();
    entry.shipped.set(lang, target);
    entry.origin.set(lang, origin);
  }
  for (const [key, value] of Object.entries(catalog)) {
    const first = origin.get(key);
    if (first !== undefined) {
      problems.push(`${label}: key "${key}" is defined twice (also in ${first})`);
      continue;
    }
    target[key] = value;
    origin.set(key, label);
  }
}

/**
 * Reads `locales/<domain>/**\/<lang>.json` for the domains admin, site and templates and merges each domain's
 * files per language (PLAN 3.3, 11.1). Throws a CatalogError listing every bad file and every key defined twice.
 */
export function loadShippedCatalogs(localesDir: string): Map<string, Map<string, MutableCatalog>> {
  const problems: string[] = [];
  const domains = new Map<string, Map<string, MutableCatalog>>();
  for (const domain of CORE_DOMAINS) {
    const entry = newEntry();
    for (const { file, lang } of catalogFiles(join(localesDir, domain))) {
      const label = relative(localesDir, file).split('\\').join('/');
      const catalog = readCatalogFile(file, label, problems);
      if (catalog) mergeInto(entry, lang, catalog, label, problems);
    }
    domains.set(domain, entry.shipped);
  }
  if (problems.length > 0) throw new CatalogError(problems);
  return domains;
}

function readThemeParent(themeDir: string): string | null {
  try {
    const manifest: unknown = JSON.parse(readFileSync(join(themeDir, 'theme.json'), 'utf8'));
    if (typeof manifest !== 'object' || manifest === null) return null;
    const parent: unknown = (manifest as Record<string, unknown>)['parent'];
    return typeof parent === 'string' && parseDomain(themeDomain(parent)) !== null ? parent : null;
  } catch (_e) {
    return null;
  }
}

function tableExists(db: Database, name: string): boolean {
  return db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !== undefined;
}

interface OverrideRow {
  domain: string;
  lang: string;
  key: string;
  value: string;
  is_plural: number;
}

/** The catalogs of one process: shipped files, extension folders and database overrides. */
export class I18n {
  readonly db: Database | null;
  private readonly log: Logger | null;
  private readonly domainsByName = new Map<string, DomainEntry>();
  private overrides = new Map<string, Map<string, MutableCatalog>>();
  private translators = new Map<string, Translate>();
  private snapshots = new Map<string, DomainCatalogs>();
  private generationValue = ++generationCounter;
  private readonly onMissing: (key: string, lang: string) => void;

  constructor(opts: I18nOptions = {}) {
    this.db = opts.db ?? null;
    this.log = opts.log ?? null;
    const log = this.log;
    this.onMissing = log
      ? (key, lang) => log.warn('i18n: no text for key', { key, lang })
      : (key, lang) => console.warn(`i18n: no text for key "${key}" (language ${lang})`);

    for (const [domain, shipped] of loadShippedCatalogs(opts.localesDir ?? appPaths.locales)) {
      const entry = newEntry();
      for (const [lang, catalog] of shipped) entry.shipped.set(lang, catalog);
      this.domainsByName.set(domain, entry);
    }
    for (const root of opts.extensionRoots ?? defaultExtensionRoots(opts.dataDir ?? null)) this.loadExtensionRoot(root);
    this.reloadOverrides();
  }

  /** Changes on every reload, so callers can tell when a cached bundle or translator is stale. */
  get generation(): number {
    return this.generationValue;
  }

  /** The core domains, every theme and plugin found, and any domain with overrides, sorted. */
  domains(): string[] {
    return [...new Set([...this.domainsByName.keys(), ...this.overrides.keys()])].sort();
  }

  /** The languages with shipped files in a domain, sorted. */
  shippedLanguages(domain: string): string[] {
    return [...(this.domainsByName.get(domain)?.shipped.keys() ?? [])].sort();
  }

  /** One domain's shipped text and overrides, in the shape `createTranslator` and `resolveCatalog` take. */
  catalogsOf(domain: string): DomainCatalogs | undefined {
    const cached = this.snapshots.get(domain);
    if (cached) return cached;
    const entry = this.domainsByName.get(domain);
    const overrides = this.overrides.get(domain);
    if (!entry && !overrides) return undefined;
    const snapshot: DomainCatalogs = {
      shipped: Object.fromEntries(entry?.shipped ?? []) as Record<string, Catalog>,
      overrides: Object.fromEntries(overrides ?? []) as Record<string, Catalog>,
    };
    this.snapshots.set(domain, snapshot);
    return snapshot;
  }

  /**
   * The domains a lookup in `domain` reads, in order (11.1): `plugin.<id>` then `site`; `theme.<id>`, its parent
   * theme's domain, then `site`; any other domain alone.
   */
  domainChain(domain: string): string[] {
    const info = parseDomain(domain);
    if (info?.kind === 'plugin') return [domain, 'site'];
    if (info?.kind === 'theme') {
      const parent = this.domainsByName.get(domain)?.parent ?? null;
      return parent ? [domain, themeDomain(parent), 'site'] : [domain, 'site'];
    }
    return [domain];
  }

  /** `t(key, vars?)` for a domain (with its chain) or an explicit list of domains, in one language. */
  translatorFor(domain: string | readonly string[], lang: string): Translate {
    const chain = typeof domain === 'string' ? this.domainChain(domain) : [...domain];
    const id = `${chain.join(',')}\u0000${lang}`;
    const cached = this.translators.get(id);
    if (cached) return cached;
    const catalogs = chain.map((d) => this.catalogsOf(d) ?? { shipped: {} });
    const translate = createTranslator({ catalogs, lang, locale: localeFor(lang), onMissing: this.onMissing });
    if (this.translators.size >= MAX_TRANSLATORS) this.translators.clear();
    this.translators.set(id, translate);
    return translate;
  }

  /** The text for `key` in `domain` and `lang`, with the fallbacks of 11.1; the key itself when nothing has it. */
  t(domain: string, lang: string, key: string, vars?: TranslateVars): string {
    return this.translatorFor(domain, lang)(key, vars);
  }

  /**
   * Loads (or loads again) the `<lang>.json` files of one extension folder as `domain` (`theme.<id>` or
   * `plugin.<id>`). A bad file is logged and skipped, so one broken extension never stops the site (9.1).
   */
  loadExtension(domain: string, dir: string, opts: { parent?: string | null } = {}): void {
    const info = parseDomain(domain);
    if (info === null || (info.kind !== 'theme' && info.kind !== 'plugin')) {
      throw new Error(`i18n: "${domain}" is not a theme or plugin domain`);
    }
    const entry = newEntry(info.kind === 'theme' ? (opts.parent ?? null) : null);
    const problems: string[] = [];
    for (const { file, lang } of catalogFiles(dir)) {
      const label = file;
      const catalog = readCatalogFile(file, label, problems);
      if (catalog) mergeInto(entry, lang, catalog, label, problems);
    }
    for (const problem of problems) this.log?.warn('i18n: skipped part of an extension catalog', { domain, problem });
    this.domainsByName.set(domain, entry);
    this.changed();
  }

  /** Drops an extension's shipped text (its overrides stay in the database and come back with it). */
  removeExtension(domain: string): void {
    if (this.domainsByName.delete(domain)) this.changed();
  }

  /** Reads `string_translations` again; call it after the Translations screen saves, resets or imports. */
  reloadOverrides(): void {
    const next = new Map<string, Map<string, MutableCatalog>>();
    if (this.db && tableExists(this.db, 'string_translations')) {
      const rows = this.db
        .prepare('SELECT domain, lang, key, value, is_plural FROM string_translations')
        .all() as OverrideRow[];
      for (const row of rows) {
        const value = this.overrideValue(row);
        if (value === null) continue;
        let byLang = next.get(row.domain);
        if (!byLang) {
          byLang = new Map();
          next.set(row.domain, byLang);
        }
        let catalog = byLang.get(row.lang);
        if (!catalog) {
          catalog = newCatalog();
          byLang.set(row.lang, catalog);
        }
        catalog[row.key] = value;
      }
    }
    this.overrides = next;
    this.changed();
  }

  private overrideValue(row: OverrideRow): Message | null {
    if (row.is_plural !== 1) return row.value;
    try {
      const parsed: unknown = JSON.parse(row.value);
      if (isPluralMessage(parsed)) return parsed;
    } catch (_e) {
      // reported below
    }
    this.log?.warn('i18n: ignored a plural override that is not a plural object', {
      domain: row.domain,
      lang: row.lang,
      key: row.key,
    });
    return null;
  }

  private loadExtensionRoot(root: ExtensionRoot): void {
    let ids: string[];
    try {
      ids = readdirSync(root.dir).sort();
    } catch (_e) {
      return;
    }
    for (const id of ids) {
      if (id.startsWith('.')) continue;
      const domain = root.kind === 'theme' ? themeDomain(id) : pluginDomain(id);
      if (parseDomain(domain) === null) continue;
      const dir = join(root.dir, id);
      const i18nDir = join(dir, 'i18n');
      // A theme without strings of its own still counts, so its parent's strings stay in its chain.
      const manifest = root.kind === 'theme' ? 'theme.json' : 'plugin.json';
      if (!existsSync(i18nDir) && !existsSync(join(dir, manifest))) continue;
      if (this.domainsByName.has(domain)) {
        this.log?.warn('i18n: skipped a second folder with the same id', { domain, dir });
        continue;
      }
      this.loadExtension(domain, i18nDir, { parent: root.kind === 'theme' ? readThemeParent(dir) : null });
    }
  }

  private changed(): void {
    this.generationValue = ++generationCounter;
    this.translators = new Map();
    this.snapshots = new Map();
  }
}

/** The bundled themes and plugins under the install, then the installed ones on the data volume (9.2, 8.6.1). */
export function defaultExtensionRoots(dataDir: string | null): ExtensionRoot[] {
  const roots: ExtensionRoot[] = [
    { kind: 'theme', dir: appPaths.themes },
    { kind: 'plugin', dir: appPaths.plugins },
  ];
  if (dataDir) {
    const data = dataPaths(dataDir);
    roots.push({ kind: 'theme', dir: data.themes }, { kind: 'plugin', dir: data.plugins });
  }
  return roots;
}

let current: I18n | null = null;

/** Loads every catalog and makes it the process's catalog set. Throws a CatalogError on a bad shipped file. */
export function initI18n(opts: I18nOptions = {}): I18n {
  current = new I18n(opts);
  return current;
}

/** The process's catalog set; the shipped files alone (no overrides) until initI18n runs. */
export function getI18n(): I18n {
  current ??= new I18n();
  return current;
}

/** The catalog set if one is loaded, without loading one. */
export function peekI18n(): I18n | null {
  return current;
}

/**
 * The text for `key` in `domain` (`admin`, `site`, `templates`, `theme.<id>`, `plugin.<id>`) and language `lang`,
 * with `{name}` placeholders and plural objects filled from `vars` (PLAN 3.5, 11.1). Server messages, API errors,
 * validation messages and core mails use domain `admin`, area `server`.
 */
export function t(domain: string, lang: string, key: string, vars?: TranslateVars): string {
  return getI18n().t(domain, lang, key, vars);
}

/** `t(key, vars?)` bound to a domain and a language (PLAN 3.5); plugin and theme domains fall back to `site`. */
export function translatorFor(domain: string, lang: string): Translate {
  return getI18n().translatorFor(domain, lang);
}
