// Template and pattern ids (PLAN 10.2, 10.3).

/** A slug of a template, pattern or starter file, and a theme or plugin id. */
export const TEMPLATE_SLUG_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type TemplateIdParts =
  | { source: 'core'; slug: string }
  | { source: 'theme' | 'plugin'; owner: string; slug: string }
  | { source: 'user'; uuid: string }
  | { source: 'synced'; group: string };

/**
 * Splits an id: `core:<slug>`, `theme:<id>:<slug>`, `plugin:<id>:<slug>`, `user:<uuid>`, and for patterns
 * `synced:<group>`. Null when the id has none of these forms.
 */
export function parseTemplateId(id: string): TemplateIdParts | null {
  const parts = id.split(':');
  const [source, a, b] = parts;
  if (parts.length === 2 && a !== undefined) {
    if (source === 'core' && TEMPLATE_SLUG_RE.test(a)) return { source, slug: a };
    if (source === 'user' && UUID_RE.test(a)) return { source, uuid: a };
    if (source === 'synced' && UUID_RE.test(a)) return { source, group: a };
  }
  if (parts.length === 3 && a !== undefined && b !== undefined && (source === 'theme' || source === 'plugin')) {
    if (TEMPLATE_SLUG_RE.test(a) && TEMPLATE_SLUG_RE.test(b)) return { source, owner: a, slug: b };
  }
  return null;
}

/** True for an id that names a file (core, theme or plugin): built-ins cannot be edited or deleted, only
 * duplicated (10.2). */
export function isBuiltinTemplateId(id: string): boolean {
  const parts = parseTemplateId(id);
  return parts !== null && (parts.source === 'core' || parts.source === 'theme' || parts.source === 'plugin');
}
