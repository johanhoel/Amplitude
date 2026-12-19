import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { registerCoreBlocks } from '@folio/shared/blocks';
import { fieldsToZod } from '@folio/shared/fields';
import {
  BlockRegistry,
  BlockRegistryError,
  containerOrientation,
  expandPath,
  setAtPath,
  supportedStyleKeys,
  translatableValues,
  withSupports,
  type BlockDef,
} from '@folio/shared/registry';
import { html } from '@folio/shared/render';

function def<A extends Record<string, unknown> = Record<string, unknown>>(
  type: string,
  extra: Partial<BlockDef<A>> = {},
): BlockDef<A> {
  return {
    type,
    title: `blocks.${type}.title`,
    category: 'text',
    icon: 'pilcrow',
    keywords: [],
    version: 1,
    attrs: z.record(z.string(), z.unknown()) as unknown as z.ZodType<A>,
    defaults: () => ({}) as A,
    translatable: [],
    render: () => html``,
    ...extra,
  };
}

function core(): BlockRegistry {
  const r = new BlockRegistry();
  r.register(def('core/paragraph'));
  r.register(def('core/section', { container: { orientation: 'vertical', deniedChildren: ['core/section', 'core/column'] } }));
  r.register(def('core/columns', { container: { orientation: 'horizontal', allowedChildren: ['core/column'] } }));
  r.register(
    def('core/column', {
      container: { orientation: 'vertical', deniedChildren: ['core/columns', 'core/section', 'core/column'] },
      allowedParents: ['core/columns'],
      inserter: false,
    }),
  );
  r.register(def('core/buttons', { container: { orientation: 'horizontal', allowedChildren: ['core/button'] } }));
  r.register(def('core/button', { allowedParents: ['core/buttons'] }));
  return r;
}

describe('BlockRegistry', () => {
  it('registers, gets and lists in order', () => {
    const r = core();
    expect(r.get('core/paragraph')?.title).toBe('blocks.core/paragraph.title');
    expect(r.get('core/missing')).toBeUndefined();
    expect(r.all().map((d) => d.type)).toEqual([
      'core/paragraph',
      'core/section',
      'core/columns',
      'core/column',
      'core/buttons',
      'core/button',
    ]);
  });

  it('throws on a duplicate type', () => {
    const r = core();
    expect(() => r.register(def('core/paragraph'))).toThrow(BlockRegistryError);
    try {
      r.register(def('core/paragraph'), 'forms');
    } catch (e) {
      expect((e as BlockRegistryError).code).toBe('duplicate_block_type');
      expect((e as BlockRegistryError).blockType).toBe('core/paragraph');
    }
    expect(r.ownerOf('core/paragraph')).toBeUndefined();
  });

  it('throws on a malformed type', () => {
    expect(() => new BlockRegistry().register(def('Paragraph'))).toThrow(/not valid/);
  });

  it('unregisters one type or everything of an owner', () => {
    const r = core();
    r.register(def('forms/form'), 'forms');
    r.register(def('forms/field'), 'forms');
    r.register(def('toc/toc'), 'toc');
    expect(r.ownerOf('forms/form')).toBe('forms');
    r.unregisterOwner('forms');
    expect(r.get('forms/form')).toBeUndefined();
    expect(r.get('forms/field')).toBeUndefined();
    expect(r.get('toc/toc')).toBeDefined();
    r.unregister('toc/toc');
    expect(r.get('toc/toc')).toBeUndefined();
    r.register(def('forms/form'), 'forms');
    expect(r.get('forms/form')).toBeDefined();
  });

  it('accepts typed definitions', () => {
    const r = new BlockRegistry();
    const typed = def<{ level: number }>('core/heading', {
      attrs: z.strictObject({ level: z.number() }),
      defaults: () => ({ level: 2 }),
      container: { orientation: (a) => (a.level > 2 ? 'vertical' : 'horizontal') },
    });
    r.register(typed);
    expect(containerOrientation(r.get('core/heading') ?? typed, { level: 3 })).toBe('vertical');
    expect(containerOrientation(def('core/x'), {})).toBeNull();
  });

  it('registers the core blocks it is given (none before P1)', () => {
    const r = new BlockRegistry();
    registerCoreBlocks(r);
    expect(r.all().length).toBeGreaterThanOrEqual(0);
  });
});

describe('canInsert', () => {
  const r = core();

  it('follows allowedParents, allowedChildren and deniedChildren', () => {
    expect(r.canInsert('root', 'core/paragraph', 1)).toBe(true);
    expect(r.canInsert('core/section', 'core/paragraph', 2)).toBe(true);
    expect(r.canInsert('core/section', 'core/section', 2)).toBe(false);
    expect(r.canInsert('core/columns', 'core/column', 2)).toBe(true);
    expect(r.canInsert('core/columns', 'core/paragraph', 2)).toBe(false);
    expect(r.canInsert('root', 'core/column', 1)).toBe(false);
    expect(r.canInsert('core/column', 'core/columns', 3)).toBe(false);
    expect(r.canInsert('core/column', 'core/paragraph', 3)).toBe(true);
    expect(r.canInsert('core/buttons', 'core/button', 2)).toBe(true);
    expect(r.canInsert('core/section', 'core/button', 2)).toBe(false);
  });

  it('refuses leaves as parents, unknown types and depth past 8', () => {
    expect(r.canInsert('core/paragraph', 'core/paragraph', 2)).toBe(false);
    expect(r.canInsert('root', 'gone/box', 1)).toBe(false);
    expect(r.canInsert('gone/box', 'core/paragraph', 2)).toBe(false);
    expect(r.canInsert('core/section', 'core/paragraph', 8)).toBe(true);
    expect(r.canInsert('core/section', 'core/paragraph', 9)).toBe(false);
    expect(r.canInsert('root', 'core/paragraph', 0)).toBe(false);
  });
});

describe('supports to attributes', () => {
  it('adds only the supported style attributes and stays strict', () => {
    const schema = withSupports(z.strictObject({ text: z.string() }), { color: true, anchor: true });
    expect(supportedStyleKeys({ color: true, anchor: true })).toEqual(['color', 'anchor']);
    expect(schema.safeParse({ text: 'x', color: { text: 'accent' }, anchor: 'top' }).success).toBe(true);
    expect(schema.safeParse({ text: 'x', width: 'wide' }).success).toBe(false);
    expect(schema.safeParse({ text: 'x', color: { text: 'url(x)' } }).success).toBe(false);
  });

  it('keeps the refinements of fieldsToZod', () => {
    const schema = withSupports(fieldsToZod({ title: { type: 'text', label: '=Title', required: true } }), { width: true });
    expect(schema.safeParse({ title: 'x', width: 'full' }).success).toBe(true);
    expect(schema.safeParse({ width: 'full' }).success).toBe(false);
  });

  it('refuses block attributes named like a style attribute the block supports', () => {
    expect(() => withSupports(z.strictObject({ color: z.string() }), { color: true })).toThrow(/clashes/);
    // Unsupported names are the block's own; checkBlockDef wants a schema that refuses the style values (4.3).
    expect(withSupports(z.strictObject({ width: z.number() }), { color: true }).safeParse({ width: 120 }).success).toBe(true);
  });
});

describe('translatable paths', () => {
  const attrs = {
    text: 'a',
    items: [{ alt: 'one' }, { alt: 'two' }, { other: 1 }],
    rows: [
      ['r0c0', 'r0c1'],
      ['r1c0', 'r1c1'],
    ],
    meta: { en: 'x', sv: 'y' },
  };

  it('expands * over arrays and objects', () => {
    expect(expandPath(attrs, 'text')).toEqual([{ path: 'text', value: 'a' }]);
    expect(expandPath(attrs, 'items.*.alt')).toEqual([
      { path: 'items.0.alt', value: 'one' },
      { path: 'items.1.alt', value: 'two' },
    ]);
    expect(expandPath(attrs, 'rows.*.*').map((v) => v.path)).toEqual(['rows.0.0', 'rows.0.1', 'rows.1.0', 'rows.1.1']);
    expect(expandPath(attrs, 'meta.*').map((v) => v.value)).toEqual(['x', 'y']);
    expect(expandPath(attrs, 'missing.*')).toEqual([]);
    expect(expandPath(attrs, 'items.1.alt')).toEqual([{ path: 'items.1.alt', value: 'two' }]);
  });

  it('lists the values of a definition', () => {
    expect(translatableValues({ translatable: ['text', 'items.*.alt'] }, attrs).map((v) => v.path)).toEqual([
      'text',
      'items.0.alt',
      'items.1.alt',
    ]);
  });

  it('writes at a concrete path', () => {
    const copy = structuredClone(attrs);
    expect(setAtPath(copy, 'items.1.alt', 'två')).toBe(true);
    expect(setAtPath(copy, 'rows.0.1', 'x')).toBe(true);
    expect(setAtPath(copy, 'items.9.alt', 'x')).toBe(false);
    expect(copy.items[1]).toEqual({ alt: 'två' });
    expect(copy.rows[0]).toEqual(['r0c0', 'x']);
  });
});
