// The nunjucks environment of a theme (PLAN 8.3, 8.6.3, 8.6.7, 14.2). Autoescape is on and cannot be turned off
// from a view: `| safe` is a filter that changes nothing, so the only markup a view writes unescaped is a
// nunjucks SafeString that core made from SafeHtml. Views and layouts are looked up child first, then parent.
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import nunjucks, { type Environment, type ILoader, type LoaderSource } from 'nunjucks';
import { isSafeHtml, jsonScript, safeUrl, type SafeHtml } from '@folio/shared/render';
import { themesGeneration, type MergedTheme } from './loader.js';

const NAME_RE = /^[a-z0-9][a-z0-9_-]{0,100}(\/[a-z0-9][a-z0-9_-]{0,100})*\.njk$/;

export type NunjucksSafeString = InstanceType<typeof nunjucks.runtime.SafeString>;

/** A nunjucks SafeString of core's escaped HTML. */
export function safeString(html: SafeHtml | string): NunjucksSafeString {
  return new nunjucks.runtime.SafeString(String(html));
}

/** Turns every SafeHtml in a value (plain objects and arrays, any depth) into a SafeString (8.4 `ext`). */
export function toTemplateValue(value: unknown, depth = 0): unknown {
  if (isSafeHtml(value)) return safeString(value);
  if (depth > 20 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => toTemplateValue(v, depth + 1));
  if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = toTemplateValue(v, depth + 1);
  return out;
}

/** Where a template name lives in a theme folder: `layouts/*` in layouts/, everything else in views/. */
export function templatePath(name: string): string | null {
  if (!NAME_RE.test(name)) return null;
  return name.startsWith('layouts/') ? name : join('views', name);
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch (_e) {
    return false;
  }
}

/** The file of a template, child first, then parent; null when no folder has it. */
export function findTemplate(theme: Pick<MergedTheme, 'dirs'>, name: string): string | null {
  const rel = templatePath(name);
  if (rel === null) return null;
  for (const dir of theme.dirs) {
    const path = join(dir, rel);
    if (isFile(path)) return path;
  }
  return null;
}

/** True when the theme (or its parent) has `views/<view>.njk`. */
export function viewExists(theme: Pick<MergedTheme, 'dirs'>, view: string): boolean {
  return findTemplate(theme, `${view}.njk`) !== null;
}

/** A loader over the theme's folders that only serves names of the two template folders. */
class ThemeLoader implements ILoader {
  constructor(private readonly dirs: readonly string[]) {}

  getSource(name: string): LoaderSource {
    const path = findTemplate({ dirs: [...this.dirs] }, name);
    // nunjucks reads null as "not found" and reports the name.
    if (path === null) return null as unknown as LoaderSource;
    return { src: readFileSync(path, 'utf8'), path, noCache: false };
  }
}

const environments = new Map<string, { generation: number; env: Environment }>();

/** The environment of a merged theme, built once per theme set. */
export function themeEnvironment(theme: MergedTheme): Environment {
  const key = `${theme.id}\u0000${theme.dirs.join('\u0000')}`;
  const hit = environments.get(key);
  if (hit && hit.generation === themesGeneration()) return hit.env;
  const env = new nunjucks.Environment(new ThemeLoader(theme.dirs), {
    autoescape: true,
    throwOnUndefined: false,
    trimBlocks: true,
    lstripBlocks: true,
  });
  // 8.6.7: no `| safe`. The filter stays so a view that uses it still renders, escaped.
  env.addFilter('safe', (value: unknown) => value);
  env.addFilter('safe_url', (value: unknown) => safeUrl(typeof value === 'string' ? value : ''));
  env.addFilter('json_script', (value: unknown) => safeString(jsonScript(value)));
  environments.set(key, { generation: themesGeneration(), env });
  return env;
}

/** Renders a view or layout with the template context; throws when the template is missing or fails. */
export function renderTemplate(theme: MergedTheme, name: string, context: Record<string, unknown>): string {
  return themeEnvironment(theme).render(name, context);
}
