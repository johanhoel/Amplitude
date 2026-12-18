// /_folio/theme.css (PLAN 8.6.4): the custom properties of the active theme's tokens and settings, its @font-face
// rules and the font size classes. Built when the theme or its settings change, served under a hash URL.
import { createHash } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import type { Request, Response } from 'express';
import { activeTheme, isFontStack, isThemeCssValue, themeFile, themeIdOfDir, themesGeneration, type MergedTheme } from './loader.js';
import { settingCssVars, themeSettingValues } from './settings.js';

const HEX_RE = /^#[0-9a-f]{6}$/i;
const MAX_CACHED = 50;

interface Built {
  css: string;
  hash: string;
}

const cache = new Map<string, Built>();

function decl(name: string, value: string): string {
  return `${name}:${value};`;
}

/** The first family of a stack, unquoted: the name an @font-face rule declares. */
function familyName(stack: string): string {
  const first = (stack.split(',')[0] ?? '').trim();
  return first.replace(/^["']|["']$/g, '');
}

/** The stylesheet text for a theme and its setting values. Values that fail the checks of 8.6.4 are left out. */
export function buildThemeCss(theme: MergedTheme, values: Record<string, unknown>): string {
  const t = theme.tokens;
  const root: string[] = [];
  for (const p of t.palette) if (HEX_RE.test(p.color)) root.push(decl(`--fo-color-${p.slug}`, p.color.toLowerCase()));
  for (const [key, value] of Object.entries(t.spacing)) if (isThemeCssValue(value)) root.push(decl(`--fo-space-${key}`, value));
  for (const s of t.fontSizes) if (isThemeCssValue(s.size)) root.push(decl(`--fo-size-${s.slug}`, s.size));
  for (const f of t.fontFamilies) if (isFontStack(f.stack)) root.push(decl(`--fo-font-${f.slug}`, f.stack));
  if (isThemeCssValue(t.layout.contentWidth)) root.push(decl('--fo-content-width', t.layout.contentWidth));
  if (isThemeCssValue(t.layout.wideWidth)) root.push(decl('--fo-wide-width', t.layout.wideWidth));
  for (const [name, value] of settingCssVars(theme, values)) root.push(decl(name, value));

  const out = [`:root{${root.join('')}}`];
  for (const f of t.fontFamilies) {
    const family = familyName(f.stack);
    if (!f.files || family === '' || !/^[A-Za-z0-9 ._-]+$/.test(family)) continue;
    for (const file of f.files) {
      const path = themeFile(theme, file.src);
      if (!path) continue;
      const url = `/themes/${themeIdOfDir(theme, path)}/${file.src}`;
      out.push(`@font-face{font-family:"${family}";src:url("${url}") format("woff2");font-weight:${file.weight};font-style:${file.style};font-display:swap}`);
    }
  }
  for (const s of t.fontSizes) out.push(`.fo-content .fo-fs-${s.slug}{font-size:var(--fo-size-${s.slug})}`);
  return `${out.join('\n')}\n`;
}

/** The current theme.css of the active theme (or the theme and values given, for previews), cached by content. */
export function themeCss(db: Database, theme: MergedTheme = activeTheme(), overrides?: Record<string, unknown>): Built {
  const values = themeSettingValues(db, theme, overrides);
  const key = `${themesGeneration()}\u0000${theme.id}\u0000${JSON.stringify(values)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const css = buildThemeCss(theme, values);
  const built = { css, hash: createHash('sha256').update(css).digest('hex').slice(0, 12) };
  if (cache.size >= MAX_CACHED) cache.clear();
  cache.set(key, built);
  return built;
}

/** `/_folio/theme.css?v=<hash>`: the URL pages link to. */
export function themeCssUrl(db: Database, theme?: MergedTheme, overrides?: Record<string, unknown>): string {
  return `/_folio/theme.css?v=${themeCss(db, theme, overrides).hash}`;
}

/** GET /_folio/theme.css: immutable when `v` is the current hash, else revalidated on every request. */
export function serveThemeCss(db: Database) {
  return (req: Request, res: Response): void => {
    const built = themeCss(db);
    const v = typeof req.query['v'] === 'string' ? req.query['v'] : '';
    res.setHeader('Cache-Control', v === built.hash ? 'public, max-age=31536000, immutable' : 'no-cache');
    res.type('text/css').send(built.css);
  };
}
