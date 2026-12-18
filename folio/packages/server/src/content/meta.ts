// Registered post meta fields (PLAN 3.5, 5.1 post_meta): the keys the posts API accepts in `meta`, each with its
// field schema. Plugins register theirs through api.content.registerMetaFields, which calls registerMetaField once
// per post type (or '*' for every type).
import type { FieldSchema } from '@folio/shared/fields';
import { fieldToZod } from '@folio/shared/fields';
import type { ErrorDetail } from '../runtime/errors.js';

/** `<plugin id>.<name>` (5.1). */
const KEY_RE = /^[a-z0-9][a-z0-9-]{1,63}\.[a-zA-Z][a-zA-Z0-9_]{0,63}$/;

interface MetaEntry {
  schema: FieldSchema;
  owner: string;
}

/** Post type (or '*') to key to field. */
const fields = new Map<string, Map<string, MetaEntry>>();

/** Registers `key` ('<plugin-id>.<name>') for a post type, or for every type with '*'. */
export function registerMetaField(postType: string, key: string, schema: FieldSchema, owner = 'core'): void {
  if (!KEY_RE.test(key)) throw new Error(`Meta key "${key}" must be "<plugin id>.<name>"`);
  let byKey = fields.get(postType);
  if (!byKey) {
    byKey = new Map();
    fields.set(postType, byKey);
  }
  if (byKey.has(key)) throw new Error(`Meta key "${key}" is already registered for ${postType}`);
  byKey.set(key, { schema, owner });
}

/** The meta fields of a post type, by key: the ones for every type first, then the type's own. */
export function metaFieldsFor(postType: string): Record<string, FieldSchema> {
  const out: Record<string, FieldSchema> = {};
  for (const scope of ['*', postType]) {
    for (const [key, entry] of fields.get(scope) ?? []) out[key] = entry.schema;
  }
  return out;
}

/** Removes the fields a plugin registered (deactivation, 9.4). Stored values stay. */
export function unregisterMetaFields(owner: string): void {
  for (const byKey of fields.values()) {
    for (const [key, entry] of byKey) if (entry.owner === owner) byKey.delete(key);
  }
}

/**
 * Checks meta values against the registered fields of a post type. Unregistered keys and values the field schema
 * refuses give one detail each, at `meta.<key>`. Returns the parsed values.
 */
export function checkMeta(
  postType: string,
  meta: Record<string, unknown>,
): { values: Record<string, unknown>; details: ErrorDetail[] } {
  const known = metaFieldsFor(postType);
  const values: Record<string, unknown> = {};
  const details: ErrorDetail[] = [];
  for (const [key, value] of Object.entries(meta)) {
    const field = known[key];
    if (field === undefined) {
      // i18n-keys: content.validation.meta_not_registered
      details.push({ path: `meta.${key}`, key: 'content.validation.meta_not_registered' });
      continue;
    }
    const parsed = fieldToZod(field).safeParse(value, { reportInput: true });
    if (parsed.success) {
      values[key] = parsed.data;
      continue;
    }
    for (const issue of parsed.error.issues) {
      const rest = issue.path.map((p) => (typeof p === 'number' ? `[${p}]` : `.${String(p)}`)).join('');
      details.push({ path: `meta.${key}${rest}`, issue });
    }
  }
  return { values, details };
}

/** The values of translatable meta fields (11.7 content hash), by key, sorted. */
export function translatableMeta(postType: string, meta: Record<string, unknown>): Record<string, unknown> {
  const known = metaFieldsFor(postType);
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(meta).sort()) {
    if (known[key]?.translatable === true) out[key] = meta[key];
  }
  return out;
}
