// Domains, areas and key names of the UI strings (PLAN 3.3, 7.2, 9.5, 10.6, 11.1).

/** The language every key is written in first, and the last fallback. */
export const SOURCE_LANGUAGE = 'en';

/** The languages Folio ships complete; every shipped key exists in all five files. */
export const SHIPPED_LANGUAGES = ['en', 'sv', 'nb', 'da', 'fi'] as const;
export type ShippedLanguage = (typeof SHIPPED_LANGUAGES)[number];

/** Folders of `locales/admin/<area>/`. Admin keys start with their area name ('editor.toolbar.bold'). */
export const ADMIN_AREAS = [
  'shell', 'blocks', 'editor', 'content', 'media', 'comments', 'dashboard', 'appearance', 'templates',
  'plugins', 'users', 'settings', 'tools', 'translations', 'install', 'server',
] as const;
export type AdminArea = (typeof ADMIN_AREAS)[number];

/** The domains core ships; themes and plugins add `theme.<id>` and `plugin.<id>`. */
export const CORE_DOMAINS = ['admin', 'site', 'templates'] as const;
export type CoreDomain = (typeof CORE_DOMAINS)[number];

export type DomainInfo = { kind: CoreDomain } | { kind: 'theme' | 'plugin'; id: string };

export function themeDomain(id: string): string {
  return `theme.${id}`;
}

export function pluginDomain(id: string): string {
  return `plugin.${id}`;
}

/** What a domain name stands for, or null when it is not one. */
export function parseDomain(domain: string): DomainInfo | null {
  if ((CORE_DOMAINS as readonly string[]).includes(domain)) return { kind: domain as CoreDomain };
  const m = /^(theme|plugin)\.([a-z0-9][a-z0-9-]{0,63})$/.exec(domain);
  if (m?.[1] === undefined || m[2] === undefined) return null;
  return { kind: m[1] as 'theme' | 'plugin', id: m[2] };
}

/** The domains a theme's views look up, in order: the theme, its parent, then `site` (11.1, 8.6.3). */
export function themeDomains(id: string, parent?: string | null): string[] {
  return parent ? [themeDomain(id), themeDomain(parent), 'site'] : [themeDomain(id), 'site'];
}

/** The domains a plugin looks up, in order: the plugin, then `site` (11.1). */
export function pluginDomains(id: string): string[] {
  return [pluginDomain(id), 'site'];
}

/** The admin area an admin key belongs to (its first segment), or null when that is not an area. */
export function areaOfKey(key: string): AdminArea | null {
  const first = key.slice(0, key.includes('.') ? key.indexOf('.') : key.length);
  return (ADMIN_AREAS as readonly string[]).includes(first) ? (first as AdminArea) : null;
}

/** The admin key of an API error message: `server.errors.<code>` (7.2). */
export function serverErrorKey(code: string): string {
  return `server.errors.${code}`;
}

/** The admin key of a zod issue message: `server.validation.<code>` (7.2). */
export function validationKey(code: string): string {
  return `server.validation.${code}`;
}

/**
 * The file group of a key in the `templates` domain (10.6): `common.*` and `art.*` are in `common`,
 * `tpl.<slug>.*` in `page-<slug>`, `pattern.*` in `patterns`, `starter.<slug>.*` in `starter-<slug>`.
 * Null for a key outside these prefixes.
 */
export function templatesGroupOf(key: string): string | null {
  const [prefix, slug] = key.split('.');
  if (prefix === 'common' || prefix === 'art') return slug ? 'common' : null;
  if (prefix === 'pattern') return slug ? 'patterns' : null;
  if (prefix === 'tpl' && slug) return `page-${slug}`;
  if (prefix === 'starter' && slug) return `starter-${slug}`;
  return null;
}

/** A label that starts with this is literal text, shown as written without the prefix (9.5). */
export const LITERAL_PREFIX = '=';

/** True for literal label text ('=Client name') rather than a key. */
export function isLiteral(label: string): boolean {
  return label.startsWith(LITERAL_PREFIX);
}
