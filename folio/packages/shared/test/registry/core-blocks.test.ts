// The core block definitions against PLAN 4.4 and the table of 4.5: checkBlockDef, the canInsert matrix, supports,
// translatable paths, dynamic and inserter flags. Blocks that are not registered yet are skipped, so these tests
// grow with the block files.
import { describe, expect, it } from 'vitest';
import { CORE_BLOCK_TYPES, registerCoreBlocks } from '@folio/shared/blocks';
import { BlockRegistry, checkBlockDef, containerOrientation, supportedStyleKeys } from '@folio/shared/registry';

const registry = new BlockRegistry();
registerCoreBlocks(registry);
const defs = registry.all();
const has = (type: string): boolean => registry.get(type) !== undefined;

type Row = { supports: string; translatable: string[]; container?: 'vertical' | 'horizontal' | 'by-layout'; dynamic?: true };

const ALL_TEXT = 'color spacing fontSize textAlign anchor className hideOn';
const LAYOUT = 'color spacing width anchor className hideOn';
const MEDIA = 'width spacing anchor className hideOn';
const PLAIN = 'spacing anchor className hideOn';

/** PLAN 4.5, one row per block: Supports, Translatable and Nesting. */
const TABLE: Record<string, Row> = {
  'core/paragraph': { supports: ALL_TEXT, translatable: ['text'] },
  'core/heading': { supports: ALL_TEXT, translatable: ['text'] },
  'core/list': { supports: 'color spacing fontSize anchor className hideOn', translatable: ['items'] },
  'core/quote': { supports: ALL_TEXT, translatable: ['body', 'cite'] },
  'core/code': { supports: 'spacing anchor className', translatable: [] },
  'core/table': { supports: LAYOUT, translatable: ['rows.*.*', 'caption'] },
  'core/html': { supports: 'className', translatable: [] },
  'core/section': { supports: LAYOUT, translatable: [], container: 'vertical' },
  'core/group': { supports: LAYOUT, translatable: [], container: 'by-layout' },
  'core/columns': { supports: LAYOUT, translatable: [], container: 'horizontal' },
  'core/column': { supports: 'color spacing anchor className', translatable: [], container: 'vertical' },
  'core/cover': { supports: MEDIA, translatable: [], container: 'vertical' },
  'core/buttons': { supports: PLAIN, translatable: [], container: 'horizontal' },
  'core/button': { supports: 'color className', translatable: ['label'] },
  'core/spacer': { supports: 'className hideOn', translatable: [] },
  'core/divider': { supports: 'color spacing className hideOn', translatable: [] },
  'core/image': { supports: MEDIA, translatable: ['alt', 'caption'] },
  'core/gallery': { supports: MEDIA, translatable: ['items.*.alt', 'items.*.caption', 'caption'] },
  'core/video': { supports: MEDIA, translatable: ['caption'] },
  'core/audio': { supports: PLAIN, translatable: ['caption'] },
  'core/file': { supports: PLAIN, translatable: ['label'] },
  'core/embed': { supports: MEDIA, translatable: ['title', 'caption'] },
  'core/post-list': { supports: 'spacing width anchor className hideOn', translatable: ['emptyText'], dynamic: true },
  'core/site-title': { supports: 'color fontSize textAlign className', translatable: [], dynamic: true },
  'core/site-tagline': { supports: 'color fontSize textAlign className', translatable: [], dynamic: true },
  'core/site-logo': { supports: 'className', translatable: [], dynamic: true },
  'core/navigation': { supports: 'color fontSize className', translatable: [], dynamic: true },
  'core/language-switcher': { supports: 'color fontSize className', translatable: [], dynamic: true },
  'core/search': { supports: 'spacing width className', translatable: ['label', 'placeholder', 'buttonText'] },
  'core/social-links': { supports: 'color spacing className', translatable: ['links.*.label'] },
  'core/pattern-ref': { supports: '', translatable: [], dynamic: true },
};

const SITE = ['core/site-title', 'core/site-tagline', 'core/site-logo', 'core/navigation', 'core/language-switcher', 'core/search', 'core/social-links'];

/** The Nesting column of 4.5 as canInsert should answer it. */
function allowed(parent: string, child: string): boolean {
  if (child === 'core/column') return parent === 'core/columns';
  if (child === 'core/button') return parent === 'core/buttons';
  switch (parent) {
    case 'root':
      return true;
    case 'core/columns':
      return false;
    case 'core/buttons':
      return false;
    case 'core/section':
      return child !== 'core/section';
    case 'core/group':
      return true;
    case 'core/column':
      return child !== 'core/columns' && child !== 'core/section';
    case 'core/cover':
      return child !== 'core/section' && child !== 'core/cover';
    default:
      return false;
  }
}

describe('the core blocks', () => {
  it('cover the 31 types of PLAN 4.5 and nothing else', () => {
    expect(CORE_BLOCK_TYPES).toHaveLength(31);
    expect(Object.keys(TABLE).sort()).toEqual([...CORE_BLOCK_TYPES].sort());
    for (const def of defs) expect(CORE_BLOCK_TYPES).toContain(def.type);
  });

  it('pass checkBlockDef: defaults, strict schemas, migrations and nesting rules that agree', () => {
    for (const def of defs) expect(checkBlockDef(def, registry), def.type).toEqual([]);
  });

  it('support the style attributes and translate the paths of the 4.5 table', () => {
    for (const def of defs) {
      const row = TABLE[def.type];
      if (row === undefined) continue;
      expect(supportedStyleKeys(def.supports).sort(), def.type).toEqual(row.supports.split(' ').filter(Boolean).sort());
      expect([...def.translatable].sort(), def.type).toEqual([...row.translatable].sort());
      expect(def.dynamic === true, `${def.type} dynamic`).toBe(row.dynamic === true);
      expect(def.inserter === false, `${def.type} inserter`).toBe(def.type === 'core/column' || def.type === 'core/pattern-ref');
      if (SITE.includes(def.type)) expect(def.category, def.type).toBe('site');
    }
  });

  it('are containers with the orientation of 4.5, and every other block is a leaf', () => {
    for (const def of defs) {
      const row = TABLE[def.type];
      if (row === undefined) continue;
      if (row.container === undefined) {
        expect(def.container, def.type).toBeUndefined();
        continue;
      }
      const attrs = def.defaults();
      if (row.container === 'by-layout') {
        expect(containerOrientation(def, { ...attrs, layout: 'stack' })).toBe('vertical');
        expect(containerOrientation(def, { ...attrs, layout: 'row' })).toBe('horizontal');
        expect(containerOrientation(def, { ...attrs, layout: 'grid' })).toBe('horizontal');
      } else {
        expect(containerOrientation(def, attrs), def.type).toBe(row.container);
      }
    }
  });

  it('follow the canInsert matrix of 4.5', () => {
    const parents = ['root', ...CORE_BLOCK_TYPES.filter((t) => TABLE[t]?.container !== undefined)];
    for (const parent of parents) {
      if (parent !== 'root' && !has(parent)) continue;
      for (const child of CORE_BLOCK_TYPES) {
        if (!has(child)) continue;
        expect(registry.canInsert(parent, child, 2), `${child} in ${parent}`).toBe(allowed(parent, child));
      }
    }
    for (const leaf of CORE_BLOCK_TYPES.filter((t) => TABLE[t]?.container === undefined)) {
      if (has(leaf) && has('core/paragraph')) expect(registry.canInsert(leaf, 'core/paragraph', 2), leaf).toBe(false);
    }
  });

  it('give core/columns two empty columns that match its ratios', () => {
    const columns = registry.get('core/columns');
    if (columns === undefined) return;
    const inner = columns.container?.defaultInner?.() ?? [];
    expect(inner.map((b) => b.type)).toEqual(['core/column', 'core/column']);
    expect((columns.defaults()['ratios'] as number[]).length).toBe(inner.length);
  });
});
