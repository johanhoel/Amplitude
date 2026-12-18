// The theme loader (PLAN 8.6, 3.5): reads theme.json from the bundled and installed themes, checks it, merges a
// child over its parent (8.6.3) and answers for the active theme. Theme files hold no server code, so a theme is
// its manifest, its folder and the files looked up child first, then parent.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join, normalize, sep } from 'node:path';
import semver from 'semver';
import { z } from 'zod';
import { FIELD_TYPES, type FieldSchema } from '@folio/shared/fields';
import type { ThemeTokens } from '@folio/shared/render';
import { getOption } from '../db/options.js';
import type { Logger } from '../log.js';
import { appPaths, dataPaths } from '../paths.js';
import { runtimeDb } from '../runtime/context.js';

/** theme.json (8.6.2). Names, labels and descriptions are keys in the `theme.<id>` domain. */
export interface ThemeManifest {
  id: string;
  name: string;
  version: string;
  description: string;
  author: string;
  /** Child themes only; one level of inheritance. */
  parent?: string;
  /** A semver range. */
  requires: { folio: string };
  screenshot: string;
  tokens: ThemeTokens;
  settings: Record<string, ThemeSetting>;
  /** Grouping on the Customize screen. */
  sections?: { id: string; title: string; fields: string[] }[];
  layouts: Record<string, ThemeLayout>;
  /** The layout of archives, search and 404; default 'default'. */
  archiveLayout?: string;
  areas: Record<string, ThemeArea>;
  /** Location to label key. */
  menus: Record<string, string>;
  /** Default 3. */
  menuDepth?: number;
  styles: { content: string[]; site: string[] };
  /** Progressive enhancement only. */
  scripts?: string[];
  editor?: { canvasBackground?: string };
}

export type ThemeSetting = FieldSchema & { output?: { cssVar?: string; bodyClass?: string } };
export interface ThemeLayout {
  label: string;
  file: string;
  parts: Record<string, boolean>;
  postTypes?: string[];
}
export interface ThemeArea {
  label: string;
  default: string;
  tag?: 'header' | 'footer' | 'aside' | 'div';
}

/** A child's manifest merged over its parent's (8.6.3), and the folders its files are looked up in. */
export interface MergedTheme extends ThemeManifest {
  /** The child's folder first, then the parent's. */
  dirs: string[];
}

/** One theme folder as found on disk. */
export interface ThemeRecord {
  id: string;
  dir: string;
  origin: 'bundled' | 'installed';
  /** null when theme.json is missing or fails its checks. */
  manifest: ThemeManifest | null;
  /** What is wrong with the theme (an English line for the log and the themes list), or null. */
  error: string | null;
}

export const THEME_ID_RE = /^[a-z0-9][a-z0-9-]{1,63}$/;
const SLUG_RE = /^[a-z][a-z0-9-]{0,31}$/;
const KEY_RE = /^[A-Za-z0-9_.-]{1,120}$/;
const AREA_RE = /^[a-z][a-z0-9_-]{0,31}$/;
const HEX_RE = /^#[0-9a-f]{6}$/i;
/** Lengths, clamp() and calc() expressions, var() references: no quotes, braces, semicolons or url(). */
const CSS_VALUE_RE = /^[A-Za-z0-9 .,()+*/%#-]{1,120}$/;
const FONT_STACK_RE = /^[A-Za-z0-9 ,"'._-]{1,300}$/;
const CSS_VAR_RE = /^--[a-z][a-z0-9-]{0,63}$/;
const BODY_CLASS_RE = /^[a-z][a-z0-9_-]{0,40}(\{value\})?[a-z0-9_-]{0,20}$/;
const ASSET_CSS_RE = /^assets\/[a-z0-9][a-z0-9_/-]{0,100}\.css$/i;
const ASSET_JS_RE = /^assets\/[a-z0-9][a-z0-9_/-]{0,100}\.js$/i;
const FONT_FILE_RE = /^assets\/fonts\/[a-z0-9][a-z0-9._-]{0,100}\.woff2$/i;
const LAYOUT_FILE_RE = /^layouts\/[a-z0-9][a-z0-9_-]{0,63}\.njk$/;

/** True for a CSS value core may write into theme.css: a length, an expression or a var() (8.6.4, 14.2). */
export function isThemeCssValue(value: string): boolean {
  if (!CSS_VALUE_RE.test(value) || /url\s*\(|expression|javascript|\/\*/i.test(value)) return false;
  let depth = 0;
  for (const c of value) {
    if (c === '(') depth += 1;
    if (c === ')') depth -= 1;
    if (depth < 0) return false;
  }
  return depth === 0;
}

export function isFontStack(value: string): boolean {
  return FONT_STACK_RE.test(value) && (value.match(/"/g)?.length ?? 0) % 2 === 0 && (value.match(/'/g)?.length ?? 0) % 2 === 0;
}

const labelKey = z.string().regex(KEY_RE);
const cssValue = z.string().refine(isThemeCssValue, { message: 'not a safe CSS value' });
const noDotDot = (s: string): boolean => !s.split('/').includes('..');

const settingSchema = z
  .looseObject({
    type: z.enum(FIELD_TYPES),
    label: labelKey,
    options: z.unknown().optional(),
    output: z
      .strictObject({ cssVar: z.string().regex(CSS_VAR_RE).optional(), bodyClass: z.string().regex(BODY_CLASS_RE).optional() })
      .optional(),
  })
  .superRefine((field, ctx) => {
    if (field.output?.cssVar === undefined) return;
    // A setting that writes a custom property takes only values that are safe in CSS (8.6.4).
    if (field.type === 'select' || field.type === 'radio') {
      const options = field.options;
      if (!Array.isArray(options)) {
        ctx.addIssue({ code: 'custom', message: 'a cssVar select needs an options list' });
        return;
      }
      for (const o of options as unknown[]) {
        const value = typeof o === 'object' && o !== null ? (o as { value?: unknown }).value : undefined;
        if (typeof value !== 'string' || (value !== '' && !isThemeCssValue(value))) {
          ctx.addIssue({ code: 'custom', message: `option value ${JSON.stringify(value)} is not a safe CSS value` });
        }
      }
    } else if (field.type !== 'color' && field.type !== 'boolean') {
      ctx.addIssue({ code: 'custom', message: `a ${field.type} setting cannot write a CSS custom property` });
    }
  });

const tokensSchema = z.strictObject({
  palette: z.array(z.strictObject({ slug: z.string().regex(SLUG_RE), name: labelKey, color: z.string().regex(HEX_RE) })).optional(),
  spacing: z
    .strictObject({ xs: cssValue, s: cssValue, m: cssValue, l: cssValue, xl: cssValue, '2xl': cssValue })
    .partial()
    .optional(),
  fontFamilies: z
    .array(
      z.strictObject({
        slug: z.string().regex(SLUG_RE),
        name: labelKey,
        stack: z.string().refine(isFontStack, { message: 'not a safe font stack' }),
        files: z
          .array(
            z.strictObject({
              src: z.string().regex(FONT_FILE_RE),
              weight: z.string().regex(/^\d{3}( \d{3})?$/),
              style: z.enum(['normal', 'italic']),
            }),
          )
          .max(20)
          .optional(),
      }),
    )
    .optional(),
  fontSizes: z.array(z.strictObject({ slug: z.string().regex(SLUG_RE), name: labelKey, size: cssValue })).optional(),
  layout: z.strictObject({ contentWidth: cssValue, wideWidth: cssValue }).partial().optional(),
});

const manifestSchema = z.strictObject({
  id: z.string().regex(THEME_ID_RE),
  name: labelKey,
  version: z.string().refine((v) => semver.valid(v) !== null, { message: 'not a semver version' }),
  description: labelKey,
  author: z.string().min(1).max(200),
  parent: z.string().regex(THEME_ID_RE).optional(),
  requires: z.strictObject({ folio: z.string().refine((r) => semver.validRange(r) !== null, { message: 'not a semver range' }) }),
  screenshot: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}\.(jpg|jpeg|png|webp)$/i),
  tokens: tokensSchema.optional(),
  settings: z.record(z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/), settingSchema).optional(),
  sections: z
    .array(z.strictObject({ id: z.string().regex(AREA_RE), title: labelKey, fields: z.array(z.string()) }))
    .optional(),
  layouts: z
    .record(
      z.string().regex(AREA_RE),
      z.strictObject({
        label: labelKey,
        file: z.string().regex(LAYOUT_FILE_RE),
        parts: z.record(z.string().regex(AREA_RE), z.boolean()),
        postTypes: z.array(z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/)).optional(),
      }),
    )
    .optional(),
  archiveLayout: z.string().regex(AREA_RE).optional(),
  areas: z
    .record(
      z.string().regex(AREA_RE),
      z.strictObject({ label: labelKey, default: z.string().regex(AREA_RE), tag: z.enum(['header', 'footer', 'aside', 'div']).optional() }),
    )
    .optional(),
  menus: z.record(z.string().regex(AREA_RE), labelKey).optional(),
  menuDepth: z.int().min(1).max(6).optional(),
  styles: z
    .strictObject({
      content: z.array(z.string().regex(ASSET_CSS_RE).refine(noDotDot)).max(20).optional(),
      site: z.array(z.string().regex(ASSET_CSS_RE).refine(noDotDot)).max(20).optional(),
    })
    .optional(),
  scripts: z.array(z.string().regex(ASSET_JS_RE).refine(noDotDot)).max(10).optional(),
  editor: z.strictObject({ canvasBackground: cssValue.optional() }).optional(),
});

type ParsedManifest = z.infer<typeof manifestSchema>;

/** Tokens and settings every merged theme has (8.6.2). */
export const REQUIRED_PALETTE = ['base', 'surface', 'contrast', 'muted', 'border', 'accent', 'accent-contrast', 'accent-2'] as const;
export const REQUIRED_FONTS = ['system-sans', 'system-serif', 'mono'] as const;
export const REQUIRED_SIZES = ['small', 'medium', 'large', 'x-large', 'xx-large', 'huge'] as const;
export const REQUIRED_SETTINGS = ['fontBody', 'fontHeading', 'radius'] as const;

function toManifest(p: ParsedManifest): ThemeManifest {
  const empty = { xs: '', s: '', m: '', l: '', xl: '', '2xl': '' };
  const m: ThemeManifest = {
    id: p.id,
    name: p.name,
    version: p.version,
    description: p.description,
    author: p.author,
    requires: p.requires,
    screenshot: p.screenshot,
    tokens: {
      palette: p.tokens?.palette ?? [],
      spacing: { ...empty, ...(p.tokens?.spacing ?? {}) },
      fontFamilies: p.tokens?.fontFamilies ?? [],
      fontSizes: p.tokens?.fontSizes ?? [],
      layout: { contentWidth: p.tokens?.layout?.contentWidth ?? '', wideWidth: p.tokens?.layout?.wideWidth ?? '' },
    },
    settings: (p.settings ?? {}) as Record<string, ThemeSetting>,
    layouts: p.layouts ?? {},
    areas: p.areas ?? {},
    menus: p.menus ?? {},
    styles: { content: p.styles?.content ?? [], site: p.styles?.site ?? [] },
  };
  // Spacing and widths a child leaves out stay '' here and come from the parent in mergeManifests.
  if (p.parent !== undefined) m.parent = p.parent;
  if (p.sections !== undefined) m.sections = p.sections;
  if (p.archiveLayout !== undefined) m.archiveLayout = p.archiveLayout;
  if (p.menuDepth !== undefined) m.menuDepth = p.menuDepth;
  if (p.scripts !== undefined) m.scripts = p.scripts;
  if (p.editor !== undefined) {
    m.editor = {};
    if (p.editor.canvasBackground !== undefined) m.editor.canvasBackground = p.editor.canvasBackground;
  }
  return m;
}

/** Reads and checks `<dir>/theme.json`. */
export function readManifest(dir: string, expectedId: string): { manifest: ThemeManifest | null; error: string | null } {
  const file = join(dir, 'theme.json');
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    return { manifest: null, error: `theme.json cannot be read: ${e instanceof Error ? e.message : String(e)}` };
  }
  const parsed = manifestSchema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const where = first ? first.path.join('.') : '';
    return { manifest: null, error: `theme.json is not valid at ${where || 'the top level'}: ${first?.message ?? 'unknown problem'}` };
  }
  if (parsed.data.id !== expectedId) return { manifest: null, error: `theme.json id "${parsed.data.id}" differs from the folder name` };
  if (parsed.data.parent === parsed.data.id) return { manifest: null, error: 'a theme cannot be its own parent' };
  return { manifest: toManifest(parsed.data), error: null };
}

function bySlug<T extends { slug: string }>(parent: readonly T[], child: readonly T[]): T[] {
  const out = parent.map((p) => child.find((c) => c.slug === p.slug) ?? p);
  for (const c of child) if (!out.some((o) => o.slug === c.slug)) out.push(c);
  return out;
}

function byKey<T>(parent: Record<string, T>, child: Record<string, T>): Record<string, T> {
  return { ...parent, ...child };
}

function nonEmpty<T extends Record<string, string>>(parent: T, child: T): T {
  const out = { ...parent };
  for (const [k, v] of Object.entries(child)) if (v !== '') (out as Record<string, string>)[k] = v;
  return out;
}

/** 8.6.3: tokens by slug or key, settings, layouts, areas and menus by key, styles parent first; else the child's. */
export function mergeManifests(parent: ThemeManifest, child: ThemeManifest): ThemeManifest {
  const merged: ThemeManifest = {
    ...parent,
    id: child.id,
    name: child.name,
    version: child.version,
    description: child.description,
    author: child.author,
    requires: child.requires,
    screenshot: child.screenshot,
    tokens: {
      palette: bySlug(parent.tokens.palette, child.tokens.palette),
      spacing: nonEmpty(parent.tokens.spacing, child.tokens.spacing),
      fontFamilies: bySlug(parent.tokens.fontFamilies, child.tokens.fontFamilies),
      fontSizes: bySlug(parent.tokens.fontSizes, child.tokens.fontSizes),
      layout: nonEmpty(parent.tokens.layout, child.tokens.layout),
    },
    settings: byKey(parent.settings, child.settings),
    layouts: byKey(parent.layouts, child.layouts),
    areas: byKey(parent.areas, child.areas),
    menus: byKey(parent.menus, child.menus),
    styles: {
      content: [...parent.styles.content, ...child.styles.content],
      site: [...parent.styles.site, ...child.styles.site],
    },
  };
  if (child.parent !== undefined) merged.parent = child.parent;
  for (const key of ['sections', 'archiveLayout', 'menuDepth', 'scripts', 'editor'] as const) {
    if (child[key] !== undefined) (merged as unknown as Record<string, unknown>)[key] = child[key];
  }
  return merged;
}

/** What a merged theme lacks of the tokens, settings and layouts every theme has (8.6.2, 8.6.5), or null. */
export function missingRequired(m: ThemeManifest): string | null {
  const palette = new Set(m.tokens.palette.map((p) => p.slug));
  const fonts = new Set(m.tokens.fontFamilies.map((f) => f.slug));
  const sizes = new Set(m.tokens.fontSizes.map((s) => s.slug));
  const missing = [
    ...REQUIRED_PALETTE.filter((s) => !palette.has(s)).map((s) => `palette ${s}`),
    ...REQUIRED_FONTS.filter((s) => !fonts.has(s)).map((s) => `font ${s}`),
    ...REQUIRED_SIZES.filter((s) => !sizes.has(s)).map((s) => `font size ${s}`),
    ...REQUIRED_SETTINGS.filter((s) => m.settings[s] === undefined).map((s) => `setting ${s}`),
    ...Object.entries(m.tokens.spacing).filter(([, v]) => v === '').map(([k]) => `spacing ${k}`),
    ...Object.entries(m.tokens.layout).filter(([, v]) => v === '').map(([k]) => `layout ${k}`),
  ];
  if (m.layouts['default'] === undefined) missing.push('layout default');
  return missing.length > 0 ? `missing ${missing.join(', ')}` : null;
}

// ---------------------------------------------------------------------------------------------------------------
// The theme set of the process

interface LoaderState {
  roots: { dir: string; origin: 'bundled' | 'installed' }[];
  log: Logger | null;
  version: string | null;
}

const state: LoaderState = { roots: [{ dir: appPaths.themes, origin: 'bundled' }], log: null, version: null };
let records: Map<string, ThemeRecord> | null = null;
const merged = new Map<string, MergedTheme | null>();
let generation = 0;

/**
 * Sets where themes are found: the bundled folder, then `<dataDir>/themes` (8.6.1). The site router calls it when
 * the app is built; before that only the bundled themes are known. `version` is Folio's, for `requires.folio`.
 */
export function initThemes(opts: { dataDir?: string | null; log?: Logger | null; version?: string | null; bundledDir?: string } = {}): void {
  state.roots = [{ dir: opts.bundledDir ?? appPaths.themes, origin: 'bundled' }];
  if (opts.dataDir) state.roots.push({ dir: dataPaths(opts.dataDir).themes, origin: 'installed' });
  state.log = opts.log ?? null;
  state.version = opts.version ?? null;
  reloadThemes();
}

/** Forgets every manifest read, so the next call reads the folders again (install, delete, tests). */
export function reloadThemes(): void {
  records = null;
  merged.clear();
  generation += 1;
}

/** Changes on every reload: a key for caches built from themes. */
export function themesGeneration(): number {
  return generation;
}

function subfolders(dir: string): string[] {
  try {
    return readdirSync(dir)
      .filter((name) => !name.startsWith('.'))
      .filter((name) => {
        try {
          return statSync(join(dir, name)).isDirectory();
        } catch (_e) {
          return false;
        }
      })
      .sort();
  } catch (_e) {
    return [];
  }
}

function loadRecords(): Map<string, ThemeRecord> {
  if (records) return records;
  const found = new Map<string, ThemeRecord>();
  for (const root of state.roots) {
    for (const name of subfolders(root.dir)) {
      const dir = join(root.dir, name);
      if (!existsSync(join(dir, 'theme.json'))) continue;
      if (!THEME_ID_RE.test(name)) {
        state.log?.warn('theme folder name is not a theme id', { dir });
        continue;
      }
      if (found.has(name)) {
        // 8.6.1: an installed theme may not use the id of a bundled one.
        state.log?.warn('installed theme refused: a bundled theme has its id', { id: name, dir });
        continue;
      }
      const { manifest, error } = readManifest(dir, name);
      let problem = error;
      if (manifest && root.origin === 'installed' && state.version && !semver.satisfies(state.version, manifest.requires.folio, { includePrerelease: true })) {
        problem = `needs Folio ${manifest.requires.folio}`;
      }
      if (problem) state.log?.warn('theme not usable', { id: name, error: problem });
      found.set(name, { id: name, dir, origin: root.origin, manifest: problem ? null : manifest, error: problem });
    }
  }
  records = found;
  return found;
}

/** Every theme folder found, bundled first, each with its manifest or the reason it cannot be used. */
export function listThemes(): ThemeRecord[] {
  return [...loadRecords().values()];
}

/** A theme merged over its parent, or null when it, or its parent, cannot be used (8.6.3). */
export function themeById(id: string): MergedTheme | null {
  if (merged.has(id)) return merged.get(id) ?? null;
  const result = buildMerged(id);
  merged.set(id, result.theme);
  return result.theme;
}

/** Why a theme cannot be used, or null when it can. */
export function themeError(id: string): string | null {
  return buildMerged(id).error;
}

function buildMerged(id: string): { theme: MergedTheme | null; error: string | null } {
  const record = loadRecords().get(id);
  if (!record) return { theme: null, error: 'not installed' };
  if (!record.manifest) return { theme: null, error: record.error };
  let manifest = record.manifest;
  const dirs = [record.dir];
  if (manifest.parent !== undefined) {
    const parent = loadRecords().get(manifest.parent);
    if (!parent?.manifest) return { theme: null, error: `parent theme "${manifest.parent}" is not installed or not usable` };
    if (parent.manifest.parent !== undefined) return { theme: null, error: 'a child theme cannot be a parent' };
    manifest = mergeManifests(parent.manifest, manifest);
    dirs.push(parent.dir);
  }
  const missing = missingRequired(manifest);
  if (missing) return { theme: null, error: missing };
  return { theme: { ...manifest, dirs }, error: null };
}

/** The `active_theme` option, merged; `base` when the option names a theme that cannot be used. */
export function activeTheme(): MergedTheme {
  const id = getOption<string>(runtimeDb(), 'active_theme', 'base');
  const theme = (typeof id === 'string' ? themeById(id) : null) ?? themeById('base');
  if (!theme) throw new Error(`themes: neither "${String(id)}" nor the base theme can be used (${themeError('base') ?? 'unknown'})`);
  return theme;
}

export function themeTokens(): ThemeTokens {
  return activeTheme().tokens;
}

/**
 * The absolute path of a theme file, child first, then parent (8.6.3), or null. `rel` is relative to the theme
 * folder ('parts/header.json', 'assets/site.css'); absolute paths and `..` never resolve.
 */
export function themeFile(theme: Pick<MergedTheme, 'dirs'>, rel: string): string | null {
  if (rel === '' || isAbsolute(rel) || rel.includes('\0')) return null;
  const clean = normalize(rel);
  if (clean.startsWith('..') || clean.split(sep).includes('..')) return null;
  for (const dir of theme.dirs) {
    const path = join(dir, clean);
    if (!path.startsWith(dir + sep)) continue;
    try {
      if (statSync(path).isFile()) return path;
    } catch (_e) {
      // not in this folder
    }
  }
  return null;
}

/** The id of the theme folder that holds `path` (one of theme.dirs), for asset URLs. */
export function themeIdOfDir(theme: MergedTheme, path: string): string {
  const index = theme.dirs.findIndex((dir) => path.startsWith(dir + sep));
  return index <= 0 ? theme.id : (theme.parent ?? theme.id);
}
