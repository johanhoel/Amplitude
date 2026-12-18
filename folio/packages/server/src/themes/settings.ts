// Theme settings (PLAN 8.6.3, 8.6.4): the values stored in `theme_settings:<id>` over the defaults of the merged
// manifest, each checked against its field, and what they turn into: custom properties and body classes.
import type { Database } from 'better-sqlite3';
import { emptyValueOf, fieldToZod } from '@folio/shared/fields';
import { getOption } from '../db/options.js';
import { isThemeCssValue, type MergedTheme, type ThemeSetting } from './loader.js';

const HEX_RE = /^#[0-9a-f]{6}$/i;
const PALETTE_SLUG_RE = /^[a-z][a-z0-9-]{0,31}$/;
const CLASS_VALUE_RE = /^[a-z0-9_-]{1,40}$/i;

/** The option that holds a theme's settings. */
export function settingsOption(themeId: string): string {
  return `theme_settings:${themeId}`;
}

function defaultOf(field: ThemeSetting): unknown {
  return field.default !== undefined ? field.default : emptyValueOf(field);
}

function valid(field: ThemeSetting, value: unknown): boolean {
  if (field.type === 'color') return value === '' || (typeof value === 'string' && (HEX_RE.test(value) || (field.palette !== false && PALETTE_SLUG_RE.test(value))));
  return fieldToZod(field).safeParse(value).success;
}

/**
 * Every setting of the theme: the stored value when it passes its field, else the default. `overrides` (the
 * Customize preview) win over the stored values and are checked the same way.
 */
export function themeSettingValues(db: Database, theme: MergedTheme, overrides?: Record<string, unknown>): Record<string, unknown> {
  const raw = getOption<unknown>(db, settingsOption(theme.id), {});
  const stored = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const values: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(theme.settings)) {
    const candidates = [overrides?.[key], stored[key]];
    const chosen = candidates.find((v) => v !== undefined && valid(field, v));
    values[key] = chosen !== undefined ? chosen : defaultOf(field);
  }
  return values;
}

/** The CSS value a setting writes, or null when it writes nothing ('' or null keeps the token, 8.6.4). */
export function cssValueOf(field: ThemeSetting, value: unknown): string | null {
  if (value === '' || value === null || value === undefined) return null;
  if (field.type === 'color') {
    if (typeof value !== 'string') return null;
    if (HEX_RE.test(value)) return value.toLowerCase();
    return field.palette !== false && PALETTE_SLUG_RE.test(value) ? `var(--fo-color-${value})` : null;
  }
  if (field.type === 'boolean') return value === true ? '1' : '0';
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value);
  if (field.type === 'select' || field.type === 'radio') {
    const options = Array.isArray(field.options) ? field.options : [];
    if (!options.some((o) => o.value === text)) return null;
  }
  return isThemeCssValue(text) ? text : null;
}

/** `--name:value` pairs of the settings with `output.cssVar`, in manifest order. */
export function settingCssVars(theme: MergedTheme, values: Record<string, unknown>): [string, string][] {
  const out: [string, string][] = [];
  for (const [key, field] of Object.entries(theme.settings)) {
    const name = field.output?.cssVar;
    if (!name) continue;
    const css = cssValueOf(field, values[key]);
    if (css !== null) out.push([name, css]);
  }
  return out;
}

/** The body classes of the settings with `output.bodyClass` (8.6.4); booleans add theirs only when true. */
export function settingBodyClasses(theme: MergedTheme, values: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const [key, field] of Object.entries(theme.settings)) {
    const pattern = field.output?.bodyClass;
    if (!pattern) continue;
    const value = values[key];
    if (field.type === 'boolean' || !pattern.includes('{value}')) {
      if (value === true) out.push(pattern.replace('{value}', ''));
      continue;
    }
    const text = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
    if (CLASS_VALUE_RE.test(text)) out.push(pattern.replace('{value}', text));
  }
  return out;
}
