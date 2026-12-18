// Registered post meta fields (PLAN 3.5, 5.1 post_meta): the keys the posts API accepts in `meta`, each with its
// field schema. Plugins register theirs through api.content.registerMetaFields. W4 builds it with the posts API
// in P1.
import type { FieldSchema } from '@folio/shared/fields';
import { notImplementedError } from '../runtime/errors.js';

/** Registers `key` ('<plugin-id>.<name>') for a post type. */
export function registerMetaField(_postType: string, _key: string, _schema: FieldSchema, _owner?: string): void {
  throw notImplementedError('P1', 'meta fields');
}

/** The meta fields of a post type, by key. */
export function metaFieldsFor(_postType: string): Record<string, FieldSchema> {
  throw notImplementedError('P1', 'meta fields');
}
