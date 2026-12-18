// Helpers the core block files share (PLAN 4.3 to 4.8): attribute schemas with the supported style attributes,
// link and media id schemas, the class rules, and the language home URL.
import { z } from 'zod';
import { safeUrl } from '../render/url.js';
import type { RenderContext } from '../render/types.js';
import { inlineSchema } from '../richtext/schema.js';
import type { MarkType } from '../richtext/types.js';
import { CLASS_NAME_RE, styleAttrShapes, type Supports } from '../schema/style.js';
import { checkUrl, isAllowedUrl } from '../util/url.js';

export type StyleKey = keyof Supports;
type StyleShapes = typeof styleAttrShapes;

/** The zod shapes of the style attributes a block supports (4.3), to spread into its attribute schema. */
export function pickStyle<K extends StyleKey>(keys: readonly K[]): Pick<StyleShapes, K> {
  const out = {} as Pick<StyleShapes, K>;
  for (const k of keys) out[k] = styleAttrShapes[k];
  return out;
}

/** The `supports` object of a block from the style attribute names it takes. */
export function supportsOf(keys: readonly StyleKey[]): Supports {
  const out: Supports = {};
  for (const k of keys) out[k] = true;
  return out;
}

/** Rich text of kind `inline` with the marks a field allows; default `[]`. */
export function inlineAttr(marks?: readonly MarkType[]) {
  return inlineSchema(marks === undefined ? {} : { marks }).default(() => []);
}

/** A link value (4.6) or ''. A value the link check refuses fails with `link_not_allowed`. */
export const linkAttr = z
  .string()
  .max(2048)
  .refine((v) => v === '' || isAllowedUrl(v), { params: { code: 'link_not_allowed' } })
  .default('');

/** True for an `https:` URL with a host (the link check of 4.6, limited to https). */
export function isHttpsUrl(v: string): boolean {
  const checked = checkUrl(v);
  return checked !== null && checked.kind === 'http' && /^https:\/\//i.test(checked.url);
}

/** A media id or null; default null. */
export const mediaIdAttr = z.int().min(1).nullable().default(null);

/** An enum attribute with its default. */
export function enumAttr<const T extends readonly [string, ...string[]]>(values: T, fallback: T[number]) {
  return z.enum(values).default(fallback);
}

/** An integer attribute between `min` and `max` with its default. */
export function intAttr(min: number, max: number, fallback: number) {
  return z.int().min(min).max(max).default(fallback);
}

/** A boolean attribute with its default. */
export function boolAttr(fallback: boolean) {
  return z.boolean().default(fallback);
}

/** A plain text attribute of at most `max` characters; default ''. */
export function textAttr(max: number) {
  return z.string().max(max).default('');
}

/**
 * The class of an enum attribute, written only when the value differs from the default, so a block with default
 * attributes carries only its root class (and the classes PLAN 4.5 names for columns). `fo-<prefix>-<value>`.
 */
export function modifier(prefix: string, value: string, fallback: string): string | null {
  return value === fallback ? null : `fo-${prefix}-${value}`;
}

/** Classes a menu item or a link may carry from stored data: each must pass the className rule of 4.3. */
export function cleanClasses(s: string): string[] {
  return s
    .split(/\s+/)
    .filter((c) => CLASS_NAME_RE.test(c))
    .slice(0, 5);
}

/** A whole number as a percentage between 0 and 100, for object-position. */
export function percent(n: number): number {
  return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n * 100))) : 50;
}

const LANG_RE = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i;

/**
 * The home page of the language being rendered, for `core/site-title`, `core/site-logo` and the action of
 * `core/search`: `site.homeUrl` when the renderer sets it (the server does, 4.7), otherwise `/` for the default
 * language and `/<lang>/` for others.
 */
export function homeUrl(ctx: Pick<RenderContext, 'site' | 'lang' | 'resolveLink'>): string {
  const site = ctx.site;
  if (typeof site.homeUrl === 'string') {
    const url = safeUrl(site.homeUrl, ctx);
    if (url !== '#') return url;
  }
  if (ctx.lang === site.defaultLang || !LANG_RE.test(ctx.lang)) return '/';
  return `/${ctx.lang.toLowerCase()}/`;
}
