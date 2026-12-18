// The taxonomy registry (PLAN 3.5): core's `category` and `tag`, and the taxonomies plugins register with
// api.content.registerTaxonomy. W4 builds it with categories and tags in P2.
import type { TaxonomyDef } from '@folio/plugin-api';
import { notImplementedError } from '../runtime/errors.js';

export type RegisteredTaxonomy = TaxonomyDef & { owner: string };

/** Registers a taxonomy; the owner defaults to `core`. */
export function registerTaxonomy(_def: TaxonomyDef, _owner?: string): void {
  throw notImplementedError('P2', 'taxonomies');
}

export function getTaxonomy(_name: string): RegisteredTaxonomy | undefined {
  throw notImplementedError('P2', 'taxonomies');
}
