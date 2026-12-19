// npm run i18n:check (PLAN 11.1, templates.md 9.3): checks the UI string catalogs and every key the code uses.
//
// Catalogs: locales/{admin,site,templates}/**/<lang>.json, themes/<id>/i18n/<lang>.json and
// plugins/<id>/i18n/<lang>.json. It fails on
//   - a file that is not a flat object of texts and plural objects, or a file name that is not a language code;
//   - a key defined twice, in one file or in two files of the same domain and language;
//   - an admin key outside its area folder ("editor.x" in admin/shell/) or a templates key outside its group;
//   - a translation that lacks a key of the English file next to it, or has one English does not;
//   - a placeholder present in English but missing in a translation;
//   - a plural missing a category of Intl.PluralRules(lang).resolvedOptions().pluralCategories;
//   - a `.slug` key whose value slugify() would change;
//   - with --complete, an English file without its sv, nb, da and fi siblings.
//
// Code: packages/**/*.{ts,tsx} (tests left out), packages/server/src/install/views/*.njk, themes/**/*.njk,
// themes/**/theme.json, themes/**/{parts,patterns,page-templates}/*.json, plugins/**/src/**/*.ts,
// plugins/**/plugin.json, plugins/**/{templates,patterns}/*.json and templates/**/*.json. It reads t('...') calls
// (also api.t, ctx.t and the server's t('<domain>', lang, '<key>')), {"$t": "..."} markers, the label keys of
// theme.json and plugin.json, and keys declared for dynamic calls in a comment:
//   // i18n-keys: content.status.draft content.status.published
// Each file maps to a domain by its path; a comment `i18n-domain: site` overrides that for one file. A key that
// is not in the English catalogs of the domain (or its fallbacks: a plugin falls back to `site`, a theme to its
// parent and `site`) fails with `file:line missing key "x" in admin/editor/en.json`.
//
// Usage: node scripts/i18n-check.mjs [--root <folio folder>] [--complete]
// It imports the built @folio/shared, so run `npm run build` first.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

let shared;
let lang;
try {
  shared = await import('@folio/shared/i18n');
  lang = await import('@folio/shared/lang');
} catch (e) {
  console.error(`i18n-check: cannot load the built @folio/shared (run npm run build first): ${e.message}`);
  process.exit(2);
}
const {
  ADMIN_AREAS, CORE_DOMAINS, SHIPPED_LANGUAGES, SOURCE_LANGUAGE, isMessage, isPluralMessage, missingPlaceholders,
  missingPluralCategories, parseDomain, templatesGroupOf,
} = shared;
const { LANGUAGE_CODE_RE, localeFor, slugify } = lang;

// ---------------------------------------------------------------------------------------------------------------
// Arguments

const args = process.argv.slice(2);
let root = fileURLToPath(new URL('..', import.meta.url));
let complete = false;
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === '--complete') complete = true;
  else if (arg === '--root' && args[i + 1] !== undefined) root = resolve(args[++i]);
  else if (arg.startsWith('--root=')) root = resolve(arg.slice('--root='.length));
  else {
    console.error(`i18n-check: unknown argument ${arg}`);
    process.exit(2);
  }
}

const problems = [];
const toPosix = (path) => path.split(sep).join('/');
const rel = (path) => toPosix(relative(root, path));
function problem(file, line, text) {
  problems.push({ file, line, text });
}

// ---------------------------------------------------------------------------------------------------------------
// Files

const SKIP_DIRS = new Set(['node_modules', 'dist', 'coverage', '.git', 'test', 'tests', 'test-results']);

/** Every file under `dir` (recursively) whose name passes `accept`, sorted; skips build, test and hidden folders. */
function walk(dir, accept) {
  const found = [];
  const visit = (current) => {
    let names;
    try {
      names = readdirSync(current).sort();
    } catch {
      return;
    }
    for (const name of names) {
      if (name.startsWith('.')) continue;
      const path = join(current, name);
      let stat;
      try {
        stat = statSync(path);
      } catch {
        continue;
      }
      if (stat.isDirectory()) {
        if (!SKIP_DIRS.has(name)) visit(path);
      } else if (accept(path, name)) {
        found.push(path);
      }
    }
  };
  visit(dir);
  return found;
}

function subdirs(dir) {
  try {
    return readdirSync(dir)
      .filter((name) => !name.startsWith('.') && statSync(join(dir, name)).isDirectory())
      .sort();
  } catch {
    return [];
  }
}

function lineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  return starts;
}

function lineAt(starts, index) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= index) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

// ---------------------------------------------------------------------------------------------------------------
// Catalogs

/**
 * The top-level keys of a JSON object text with their lines, in file order (duplicates included). The text has
 * already passed JSON.parse.
 */
function topLevelKeys(text) {
  const keys = [];
  const starts = lineStarts(text);
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      if (depth === 1) {
        let k = j + 1;
        while (k < text.length && /\s/.test(text[k])) k++;
        if (text[k] === ':') keys.push({ key: JSON.parse(text.slice(i, j + 1)), line: lineAt(starts, i) });
      }
      i = j;
    } else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') depth--;
  }
  return keys;
}

/** One catalog file: {domain, lang, file, dir, group, entries: Map<key, {value, line}>}, or null when unreadable. */
function readCatalog(path, domain, group) {
  const name = path.slice(path.lastIndexOf(sep) + 1);
  const code = name.slice(0, -'.json'.length);
  const file = rel(path);
  if (!LANGUAGE_CODE_RE.test(code)) {
    problem(file, 1, `file name "${name}" is not <language code>.json`);
    return null;
  }
  const text = readFileSync(path, 'utf8');
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    problem(file, 1, `not valid JSON: ${e.message}`);
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    problem(file, 1, 'must be a JSON object of keys and texts');
    return null;
  }
  const entries = new Map();
  for (const { key, line } of topLevelKeys(text)) {
    const first = entries.get(key);
    if (first) {
      problem(file, line, `key "${key}" is defined twice (first at line ${first.line})`);
      continue;
    }
    const value = parsed[key];
    if (!isMessage(value)) {
      problem(file, line, `key "${key}" must be a string or a plural object with "other"`);
      continue;
    }
    entries.set(key, { value, line });
  }
  return { domain, lang: code, file, dir: toPosix(relative(root, join(path, '..'))), group, entries };
}

const catalogs = [];
const localesDir = join(root, 'locales');
for (const name of existsSync(localesDir) ? readdirSync(localesDir).sort() : []) {
  if (name.startsWith('.')) continue;
  if (!statSync(join(localesDir, name)).isDirectory() || !CORE_DOMAINS.includes(name)) {
    problem(`locales/${name}`, 1, `locales/ holds only the domain folders ${CORE_DOMAINS.join(', ')}`);
  }
}
for (const domain of CORE_DOMAINS) {
  const domainDir = join(localesDir, domain);
  for (const path of walk(domainDir, (_p, name) => name.endsWith('.json'))) {
    const folder = toPosix(relative(domainDir, join(path, '..')));
    const group = folder === '' ? null : folder.split('/')[0];
    const catalog = readCatalog(path, domain, group);
    if (catalog) catalogs.push(catalog);
  }
}

/** The extension folders: {domain, id, dir, parent}. */
const extensions = [];
for (const kind of ['theme', 'plugin']) {
  const base = join(root, `${kind}s`);
  for (const id of subdirs(base)) {
    const domain = `${kind}.${id}`;
    if (parseDomain(domain) === null) continue;
    let parent = null;
    if (kind === 'theme') {
      try {
        const manifest = JSON.parse(readFileSync(join(base, id, 'theme.json'), 'utf8'));
        if (typeof manifest?.parent === 'string') parent = manifest.parent;
      } catch {
        // theme.json problems are W6's check; the label scan below reports what it can
      }
    }
    extensions.push({ kind, id, domain, dir: join(base, id), parent });
    const i18nDir = join(base, id, 'i18n');
    if (!existsSync(i18nDir)) continue;
    for (const path of walk(i18nDir, (_p, name) => name.endsWith('.json'))) {
      const catalog = readCatalog(path, domain, null);
      if (catalog) catalogs.push(catalog);
    }
  }
}

// Keys defined twice across files of one domain and language.
/** domain -> lang -> Map<key, {value, catalog, line}> */
const merged = new Map();
for (const catalog of catalogs) {
  if (!merged.has(catalog.domain)) merged.set(catalog.domain, new Map());
  const byLang = merged.get(catalog.domain);
  if (!byLang.has(catalog.lang)) byLang.set(catalog.lang, new Map());
  const keys = byLang.get(catalog.lang);
  for (const [key, { value, line }] of catalog.entries) {
    const first = keys.get(key);
    if (first) {
      problem(catalog.file, line, `key "${key}" is defined twice (also in ${first.catalog.file}:${first.line})`);
      continue;
    }
    keys.set(key, { value, catalog, line });
  }
}

// Keys in the right file: admin keys start with their area, templates keys belong to their group.
for (const catalog of catalogs) {
  for (const [key, { line }] of catalog.entries) {
    if (catalog.domain === 'admin') {
      if (catalog.group === null || !ADMIN_AREAS.includes(catalog.group)) {
        problem(catalog.file, line, `admin catalogs live in locales/admin/<area>/ with an area of ${ADMIN_AREAS.join(', ')}`);
        break;
      }
      if (!key.startsWith(`${catalog.group}.`)) {
        problem(catalog.file, line, `key "${key}" must start with "${catalog.group}." in this folder`);
      }
    } else if (catalog.domain === 'templates') {
      const group = templatesGroupOf(key);
      if (group === null) {
        problem(catalog.file, line, `key "${key}" has no templates group (common.*, art.*, tpl.<slug>.*, pattern.*, starter.<slug>.*)`);
      } else if (group !== catalog.group) {
        problem(catalog.file, line, `key "${key}" belongs in locales/templates/${group}/`);
      }
    }
  }
}

// Plurals have every category of their language; slugs are what slugify() makes.
for (const catalog of catalogs) {
  const locale = localeFor(catalog.lang);
  for (const [key, { value, line }] of catalog.entries) {
    if (isPluralMessage(value)) {
      const missing = missingPluralCategories(value, locale);
      if (missing.length > 0) {
        problem(catalog.file, line, `key "${key}" lacks plural ${missing.length === 1 ? 'category' : 'categories'} ${missing.map((c) => `"${c}"`).join(', ')} (Intl.PluralRules("${locale}"))`);
      }
    }
    if ((key === 'slug' || key.endsWith('.slug')) && typeof value === 'string' && slugify(value, catalog.lang) !== value) {
      problem(catalog.file, line, `key "${key}" is "${value}", but slugify gives "${slugify(value, catalog.lang)}"`);
    }
  }
}

// Translations against the English file next to them.
const byDir = new Map();
for (const catalog of catalogs) {
  if (!byDir.has(catalog.dir)) byDir.set(catalog.dir, new Map());
  byDir.get(catalog.dir).set(catalog.lang, catalog);
}
for (const [dir, files] of byDir) {
  const english = files.get(SOURCE_LANGUAGE);
  if (!english) {
    for (const catalog of files.values()) problem(catalog.file, 1, `no ${SOURCE_LANGUAGE}.json next to it in ${dir}/`);
    continue;
  }
  if (complete) {
    for (const code of SHIPPED_LANGUAGES) {
      if (!files.has(code)) problem(english.file, 1, `${dir}/${code}.json is missing (every shipped language has every file)`);
    }
  }
  for (const catalog of files.values()) {
    if (catalog === english) continue;
    for (const [key, { line }] of english.entries) {
      if (!catalog.entries.has(key)) problem(catalog.file, 1, `missing key "${key}" (${english.file}:${line})`);
    }
    for (const [key, { value, line }] of catalog.entries) {
      const source = english.entries.get(key);
      if (!source) {
        problem(catalog.file, line, `key "${key}" is not in ${english.file}`);
        continue;
      }
      const sourcePlural = isPluralMessage(source.value);
      if (sourcePlural && !isPluralMessage(value)) problem(catalog.file, line, `key "${key}" must be a plural object, as in ${english.file}`);
      if (!sourcePlural && isPluralMessage(value)) problem(catalog.file, line, `key "${key}" must be a string, as in ${english.file}`);
      for (const name of missingPlaceholders(source.value, value)) {
        problem(catalog.file, line, `key "${key}" lacks the placeholder {${name}} that ${english.file} has`);
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Key usage in code and files

/** The English keys of a domain. */
function englishKeys(domain) {
  return merged.get(domain)?.get(SOURCE_LANGUAGE) ?? new Map();
}

const themeParents = new Map(extensions.filter((e) => e.kind === 'theme').map((e) => [e.domain, e.parent]));

/** The domains a lookup in `domain` reads (11.1): a plugin then site; a theme, its parent, then site. */
function domainChain(domain) {
  const info = parseDomain(domain);
  if (info?.kind === 'plugin') return [domain, 'site'];
  if (info?.kind === 'theme') {
    const parent = themeParents.get(domain);
    return parent ? [domain, `theme.${parent}`, 'site'] : [domain, 'site'];
  }
  return [domain];
}

/** The catalog file that should hold `key` in `domain`, for the message. */
function catalogFor(domain, key) {
  const info = parseDomain(domain);
  if (info?.kind === 'theme') return `themes/${info.id}/i18n/${SOURCE_LANGUAGE}.json`;
  if (info?.kind === 'plugin') return `plugins/${info.id}/i18n/${SOURCE_LANGUAGE}.json`;
  if (domain === 'admin') {
    const area = key.includes('.') ? key.slice(0, key.indexOf('.')) : key;
    return ADMIN_AREAS.includes(area)
      ? `admin/${area}/${SOURCE_LANGUAGE}.json`
      : `admin/<area>/${SOURCE_LANGUAGE}.json (no admin area "${area}")`;
  }
  if (domain === 'templates') {
    const group = templatesGroupOf(key);
    return group ? `templates/${group}/${SOURCE_LANGUAGE}.json` : `templates/<group>/${SOURCE_LANGUAGE}.json (no templates group)`;
  }
  return `${domain}/${SOURCE_LANGUAGE}.json`;
}

let usageCount = 0;
const scannedFiles = new Set();

function useKey(file, line, domain, key) {
  usageCount++;
  scannedFiles.add(file);
  if (key.startsWith('=')) return; // literal text (9.5)
  const chain = domainChain(domain);
  if (chain.some((d) => englishKeys(d).has(key))) return;
  problem(file, line, `missing key "${key}" in ${catalogFor(chain[0], key)}`);
}

/** The domain of a file by its path (11.1), before an `i18n-domain:` comment. */
function domainOfPath(file) {
  const parts = file.split('/');
  if (parts[0] === 'plugins' && parts[1]) return `plugin.${parts[1]}`;
  if (parts[0] === 'themes' && parts[1]) return `theme.${parts[1]}`;
  if (parts[0] === 'templates') return 'templates';
  if (file.startsWith('packages/server/src/site/') || file.startsWith('packages/server/src/themes/')) return 'site';
  if (file.startsWith('packages/shared/src/blocks/') || file.startsWith('packages/shared/src/render/')) return 'site';
  return 'admin';
}

function domainOf(file, text) {
  const m = /i18n-domain:\s*([a-z0-9.-]+)/.exec(text);
  if (m) {
    if (parseDomain(m[1]) !== null) return m[1];
    problem(file, lineAt(lineStarts(text), m.index), `"${m[1]}" in i18n-domain is not a domain`);
  }
  return domainOfPath(file);
}

/** The end of a quoted string starting at `i` (the index after its closing quote, or the end of the line). */
function stringEnd(text, i, quote) {
  let j = i + 1;
  while (j < text.length) {
    const c = text[j];
    if (c === '\\') j += 2;
    else if (c === quote) return j + 1;
    else if (c === '\n') return j;
    else j++;
  }
  return j;
}

/** The end of a template literal starting at `i`, `${...}` parts included. */
function templateEnd(text, i) {
  let j = i + 1;
  while (j < text.length) {
    const c = text[j];
    if (c === '\\') j += 2;
    else if (c === '`') return j + 1;
    else if (c === '$' && text[j + 1] === '{') j = codeEnd(text, j + 2, '}');
    else j++;
  }
  return j;
}

/** Skips code up to and past the bracket `close` that matches at depth 0. */
function codeEnd(text, i, close) {
  let depth = 0;
  let j = i;
  while (j < text.length) {
    const c = text[j];
    if (c === '"' || c === "'") j = stringEnd(text, j, c);
    else if (c === '`') j = templateEnd(text, j);
    else if (c === '(' || c === '[' || c === '{') {
      depth++;
      j++;
    } else if (c === ')' || c === ']' || c === '}') {
      if (depth === 0) return c === close ? j + 1 : j;
      depth--;
      j++;
    } else j++;
  }
  return j;
}

const REGEX_BEFORE = new Set(['', '(', ',', '=', ':', '[', '!', '&', '|', '?', ';', '{', '+', '-', '*', '%', '~', '^']);

/** The end of a regex literal starting at `i`, or -1 when it is not one (a division). */
function regexEnd(text, i) {
  let j = i + 1;
  let inClass = false;
  while (j < text.length) {
    const c = text[j];
    if (c === '\n') return -1;
    if (c === '\\') j += 2;
    else if (c === '[') {
      inClass = true;
      j++;
    } else if (c === ']') {
      inClass = false;
      j++;
    } else if (c === '/' && !inClass) {
      j++;
      while (j < text.length && /[a-z]/i.test(text[j])) j++;
      return j;
    } else j++;
  }
  return -1;
}

/** TypeScript source with comments blanked (newlines kept), so commented-out calls do not count. */
function stripComments(text) {
  let out = '';
  let i = 0;
  let last = '';
  const templates = [];
  let depth = 0;
  let inTemplate = false;
  while (i < text.length) {
    const c = text[i];
    if (inTemplate) {
      if (c === '\\') {
        out += text.slice(i, i + 2);
        i += 2;
      } else if (c === '`') {
        out += c;
        i++;
        inTemplate = false;
        last = c;
      } else if (c === '$' && text[i + 1] === '{') {
        out += '${';
        i += 2;
        templates.push(depth);
        depth++;
        inTemplate = false;
        last = '{';
      } else {
        out += c;
        i++;
      }
      continue;
    }
    const d = text[i + 1];
    if (c === '/' && d === '/') {
      const end = text.indexOf('\n', i);
      const stop = end === -1 ? text.length : end;
      out += ' '.repeat(stop - i);
      i = stop;
      continue;
    }
    if (c === '/' && d === '*') {
      const end = text.indexOf('*/', i + 2);
      const stop = end === -1 ? text.length : end + 2;
      out += text.slice(i, stop).replace(/[^\n]/g, ' ');
      i = stop;
      continue;
    }
    if (c === '/' && REGEX_BEFORE.has(last)) {
      const stop = regexEnd(text, i);
      if (stop !== -1) {
        out += text.slice(i, stop);
        i = stop;
        last = '/';
        continue;
      }
    }
    if (c === '"' || c === "'") {
      const stop = stringEnd(text, i, c);
      out += text.slice(i, stop);
      i = stop;
      last = c;
      continue;
    }
    if (c === '`') {
      out += c;
      i++;
      inTemplate = true;
      continue;
    }
    if (c === '{') depth++;
    if (c === '}') {
      depth--;
      if (templates.length > 0 && templates[templates.length - 1] === depth) {
        templates.pop();
        out += c;
        i++;
        inTemplate = true;
        continue;
      }
    }
    out += c;
    i++;
    if (!/\s/.test(c)) last = c;
  }
  return out;
}

/** The top-level arguments of a call whose `(` is just before `start`, as {text, index}; null when unbalanced. */
function callArgs(text, start) {
  const args = [];
  let argStart = start;
  let j = start;
  let depth = 0;
  const limit = Math.min(text.length, start + 4000);
  while (j < limit) {
    const c = text[j];
    if (c === '"' || c === "'") {
      j = stringEnd(text, j, c);
      continue;
    }
    if (c === '`') {
      j = templateEnd(text, j);
      continue;
    }
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') {
      if (depth === 0) {
        if (c !== ')') return null;
        args.push({ text: text.slice(argStart, j), index: argStart });
        return args;
      }
      depth--;
    } else if (c === ',' && depth === 0) {
      args.push({ text: text.slice(argStart, j), index: argStart });
      argStart = j + 1;
    }
    j++;
  }
  return null;
}

/** The value of a plain string literal argument ('x', "x" or `x` without ${}), with its index; else null. */
function literal(arg) {
  const trimmed = arg.text.trim();
  const m = /^(['"`])((?:\\.|(?!\1)[^\\\n])*)\1$/.exec(trimmed);
  if (!m || (m[1] === '`' && m[2].includes('${'))) return null;
  return { value: m[2].replace(/\\(.)/g, '$1'), index: arg.index + arg.text.indexOf(trimmed) };
}

/** Keys declared in `i18n-keys:` comments, with their lines. */
function declaredKeys(text) {
  const found = [];
  const starts = lineStarts(text);
  for (const m of text.matchAll(/i18n-keys:([^\n]*)/g)) {
    const list = m[1].replace(/\*\/.*$|#}.*$/, '');
    for (const key of list.split(/\s+/).filter(Boolean)) found.push({ key, line: lineAt(starts, m.index) });
  }
  return found;
}

/** t() calls in code or nunjucks: {domain (explicit or null), key, line}. */
function calls(text) {
  const found = [];
  const starts = lineStarts(text);
  for (const m of text.matchAll(/(^|[^A-Za-z0-9_$])t\s*\(/g)) {
    const args = callArgs(text, m.index + m[0].length);
    if (!args || args.length === 0) continue;
    const first = literal(args[0]);
    if (!first) continue;
    const third = args.length >= 3 ? literal(args[2]) : null;
    if (third && parseDomain(first.value) !== null) {
      found.push({ domain: first.value, key: third.value, line: lineAt(starts, third.index) });
    } else {
      found.push({ domain: null, key: first.value, line: lineAt(starts, first.index) });
    }
  }
  return found;
}

function scanSource(path, kind) {
  const file = rel(path);
  const raw = readFileSync(path, 'utf8');
  const domain = domainOf(file, raw);
  const code = kind === 'njk' ? raw.replace(/\{#[\s\S]*?#\}/g, (c) => c.replace(/[^\n]/g, ' ')) : stripComments(raw);
  scannedFiles.add(file);
  for (const { key, line } of declaredKeys(raw)) useKey(file, line, domain, key);
  for (const call of calls(code)) useKey(file, call.line, call.domain ?? domain, call.key);
}

/** {"$t": "key"} markers in a JSON file. */
function scanMarkers(path, domain) {
  const file = rel(path);
  const text = readFileSync(path, 'utf8');
  const starts = lineStarts(text);
  scannedFiles.add(file);
  for (const m of text.matchAll(/"\$t"\s*:\s*("(?:[^"\\]|\\.)*")/g)) {
    let key;
    try {
      key = JSON.parse(m[1]);
    } catch {
      continue;
    }
    useKey(file, lineAt(starts, m.index), domain, key);
  }
}

function readJson(path) {
  const text = readFileSync(path, 'utf8');
  try {
    return { text, value: JSON.parse(text) };
  } catch (e) {
    problem(rel(path), 1, `not valid JSON: ${e.message}`);
    return null;
  }
}

/** The line of the first `"<value>"` in a JSON text, for label keys found by walking the parsed value. */
function lineOfString(text, value) {
  const index = text.indexOf(JSON.stringify(value));
  return index === -1 ? 1 : lineAt(lineStarts(text), index);
}

const isRecord = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Label keys of a FieldSchema record (9.5): label, help, option labels, nested fields. */
function fieldLabels(fields, out) {
  if (!isRecord(fields)) return;
  for (const field of Object.values(fields)) {
    if (!isRecord(field)) continue;
    for (const name of ['label', 'help']) if (typeof field[name] === 'string') out.push(field[name]);
    if (Array.isArray(field.options)) {
      for (const option of field.options) if (isRecord(option) && typeof option.label === 'string') out.push(option.label);
    }
    fieldLabels(field.fields, out);
  }
}

/** theme.json (8.6.2): name, description, token names, settings, sections, layouts, areas and menus are keys. */
function themeLabels(manifest) {
  const out = [];
  for (const name of ['name', 'description']) if (typeof manifest[name] === 'string') out.push(manifest[name]);
  const tokens = isRecord(manifest.tokens) ? manifest.tokens : {};
  for (const list of ['palette', 'fontFamilies', 'fontSizes']) {
    if (Array.isArray(tokens[list])) for (const item of tokens[list]) if (isRecord(item) && typeof item.name === 'string') out.push(item.name);
  }
  fieldLabels(manifest.settings, out);
  if (Array.isArray(manifest.sections)) for (const s of manifest.sections) if (isRecord(s) && typeof s.title === 'string') out.push(s.title);
  for (const group of ['layouts', 'areas']) {
    if (isRecord(manifest[group])) for (const item of Object.values(manifest[group])) if (isRecord(item) && typeof item.label === 'string') out.push(item.label);
  }
  if (isRecord(manifest.menus)) for (const label of Object.values(manifest.menus)) if (typeof label === 'string') out.push(label);
  return out.filter((key) => key !== '');
}

/** plugin.json (9.3): name and description are English, shown through manifest.name and manifest.description. */
function pluginLabels(manifest) {
  const out = ['manifest.name', 'manifest.description'];
  fieldLabels(manifest.settings, out);
  if (Array.isArray(manifest.settingsSections)) {
    for (const s of manifest.settingsSections) if (isRecord(s) && typeof s.title === 'string') out.push(s.title);
  }
  return out.filter((key) => key !== '');
}

function scanManifest(path, domain, labels) {
  const json = readJson(path);
  if (!json || !isRecord(json.value)) return;
  const file = rel(path);
  scannedFiles.add(file);
  for (const key of labels(json.value)) {
    const shown = key === 'manifest.name' ? 'name' : key === 'manifest.description' ? 'description' : key;
    const line = shown === key ? lineOfString(json.text, key) : lineOfString(json.text, shown);
    useKey(file, line, domain, key);
  }
}

const isTs = (_p, name) => /\.tsx?$/.test(name) && !/\.d\.ts$/.test(name) && !/\.test\.tsx?$/.test(name);
const isJson = (_p, name) => name.endsWith('.json');

for (const path of walk(join(root, 'packages'), isTs)) scanSource(path, 'ts');
for (const path of walk(join(root, 'packages', 'server', 'src', 'install', 'views'), (_p, n) => n.endsWith('.njk'))) {
  scanSource(path, 'njk');
}

for (const ext of extensions) {
  if (ext.kind === 'theme') {
    for (const path of walk(ext.dir, (_p, n) => n.endsWith('.njk'))) scanSource(path, 'njk');
    const manifest = join(ext.dir, 'theme.json');
    if (existsSync(manifest)) scanManifest(manifest, ext.domain, themeLabels);
    for (const folder of ['parts', 'patterns', 'page-templates']) {
      for (const path of walk(join(ext.dir, folder), isJson)) scanMarkers(path, ext.domain);
    }
  } else {
    for (const path of walk(join(ext.dir, 'src'), (_p, n) => n.endsWith('.ts') && !n.endsWith('.d.ts') && !/\.test\.ts$/.test(n))) {
      scanSource(path, 'ts');
    }
    const manifest = join(ext.dir, 'plugin.json');
    if (existsSync(manifest)) scanManifest(manifest, ext.domain, pluginLabels);
    for (const folder of ['templates', 'patterns']) {
      for (const path of walk(join(ext.dir, folder), isJson)) scanMarkers(path, ext.domain);
    }
  }
}

for (const path of walk(join(root, 'templates'), isJson)) scanMarkers(path, 'templates');

// ---------------------------------------------------------------------------------------------------------------
// Report

problems.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.text.localeCompare(b.text));
for (const p of problems) console.log(`${p.file}:${p.line} ${p.text}`);
const keyCount = catalogs.reduce((n, c) => n + (c.lang === SOURCE_LANGUAGE ? c.entries.size : 0), 0);
const summary = `${catalogs.length} catalog files, ${keyCount} English keys, ${usageCount} key uses in ${scannedFiles.size} files`;
if (problems.length > 0) {
  console.log(`i18n-check: ${problems.length} problem${problems.length === 1 ? '' : 's'} (${summary})`);
  process.exit(1);
}
console.log(`i18n-check: ok (${summary})`);
