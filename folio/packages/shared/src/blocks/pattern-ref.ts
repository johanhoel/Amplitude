// `core/pattern-ref` (PLAN 4.5): a synced pattern by its translation group. renderDocument renders the pattern's
// blocks in ctx.lang (else the default language) as the inner markup and stops past depth 8 and on cycles, so the
// block writes no element of its own.
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';

/** The block type name. */
export const blockType = 'core/pattern-ref';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const patternRefAttrs = z.strictObject({
  ref: z.union([z.literal(''), z.string().regex(UUID_RE)]).default(''),
});

export type PatternRefAttrs = z.infer<typeof patternRefAttrs>;

/** The block definition. */
export const definition: BlockDef<PatternRefAttrs> = {
  type: blockType,
  title: 'blocks.pattern-ref.title',
  description: 'blocks.pattern-ref.description',
  category: 'layout',
  icon: 'layout-template',
  keywords: ['pattern', 'synced', 'reusable'],
  version: 1,
  attrs: patternRefAttrs,
  defaults: () => patternRefAttrs.parse({}),
  supports: {},
  translatable: [],
  dynamic: true,
  inserter: false,
  render(_block, _ctx, inner) {
    return inner;
  },
};
