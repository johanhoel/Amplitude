import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { BlockRegistry, type BlockDef } from '@folio/shared/registry';
import { html } from '@folio/shared/render';
import {
  BLOCK_ID_RE,
  LIMITS,
  MigrationError,
  cloneWithNewIds,
  collectMediaIds,
  collectPatternRefs,
  denormalize,
  diffDocs,
  findById,
  folioDocSchema,
  formatPath,
  isBlockId,
  isBlockType,
  migrate,
  migrateBlock,
  newBlockId,
  normalize,
  parseDocument,
  pathSegments,
  styleAttrsSchema,
  textToBlocks,
  translatableText,
  validateTree,
  walk,
  type Block,
  type FolioDoc,
} from '@folio/shared/schema';

const p = (id: string, text = 'x'): Block => ({ id, type: 'core/paragraph', attrs: { text: [{ type: 'text', text }] } });

function def(type: string, extra: Partial<BlockDef> = {}): BlockDef {
  return {
    type,
    title: 'x',
    category: 'text',
    icon: 'pilcrow',
    keywords: [],
    version: 1,
    attrs: z.record(z.string(), z.unknown()),
    defaults: () => ({}),
    translatable: [],
    render: () => html``,
    ...extra,
  };
}

function registry(): BlockRegistry {
  const r = new BlockRegistry();
  r.register(def('core/paragraph', { translatable: ['text'], defaults: () => ({ text: [], dropCap: false }) }));
  r.register(def('core/image', { translatable: ['alt', 'caption'] }));
  r.register(def('core/gallery', { translatable: ['items.*.alt', 'items.*.caption', 'caption'] }));
  r.register(def('core/columns', { container: { orientation: 'horizontal', allowedChildren: ['core/column'] } }));
  r.register(
    def('core/column', {
      container: { orientation: 'vertical', deniedChildren: ['core/columns', 'core/column'] },
      allowedParents: ['core/columns'],
    }),
  );
  r.register(def('core/group', { container: { orientation: 'vertical' } }));
  return r;
}

describe('ids', () => {
  it('makes and checks block ids and types', () => {
    const id = newBlockId();
    expect(id).toMatch(BLOCK_ID_RE);
    expect(isBlockId(id)).toBe(true);
    expect(isBlockId('b_SHORT')).toBe(false);
    expect(isBlockType('core/paragraph')).toBe(true);
    expect(isBlockType('forms/form')).toBe(true);
    expect(isBlockType('Core/Paragraph')).toBe(false);
    expect(isBlockType('paragraph')).toBe(false);
  });
});

describe('parseDocument', () => {
  it('accepts a valid document', () => {
    const doc = { v: 1, blocks: [p('b_aaaaaaaaa1'), { id: 'b_aaaaaaaaa2', type: 'core/group', attrs: {}, inner: [] }] };
    expect(parseDocument(doc)).toEqual({ ok: true, doc });
  });

  it('reports shapes, ids and types with paths and block ids', () => {
    const result = parseDocument({
      v: 2,
      extra: true,
      blocks: [
        { id: 'b_aaaaaaaaa1', type: 'core/group', attrs: {}, inner: [{ id: 'bad', type: 'core/paragraph', attrs: [] }] },
        { id: 'b_aaaaaaaaa1', type: 'Core/x', attrs: {}, style: 'x' },
      ],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues).toEqual(
      expect.arrayContaining([
        { path: 'doc', code: 'unrecognized_keys', vars: { keys: 'extra' } },
        { path: 'doc.v', code: 'invalid_version' },
        { path: 'doc.blocks[0].inner[0].id', code: 'invalid_block_id' },
        { path: 'doc.blocks[0].inner[0].attrs', code: 'invalid_type' },
        { path: 'doc.blocks[1].id', code: 'duplicate_block_id', blockId: 'b_aaaaaaaaa1' },
        { path: 'doc.blocks[1].type', code: 'invalid_block_type', blockId: 'b_aaaaaaaaa1' },
        { path: 'doc.blocks[1]', code: 'unrecognized_keys', blockId: 'b_aaaaaaaaa1', vars: { keys: 'style' } },
      ]),
    );
  });

  it('refuses depth 9 and accepts depth 8', () => {
    const nest = (depth: number): Block => {
      let b: Block = p('b_leaf000000');
      for (let i = 1; i < depth; i++) b = { id: `b_lvl${String(i).padStart(7, '0')}`, type: 'core/group', attrs: {}, inner: [b] };
      return b;
    };
    expect(parseDocument({ v: 1, blocks: [nest(8)] }).ok).toBe(true);
    const deep = parseDocument({ v: 1, blocks: [nest(9)] });
    expect(deep.ok).toBe(false);
    if (!deep.ok) expect(deep.issues[0]?.code).toBe('too_deep');
  });

  it('refuses 2,001 blocks and accepts 2,000', () => {
    const blocks = (n: number): Block[] => Array.from({ length: n }, (_, i) => p(`b_${String(i).padStart(10, '0')}`));
    expect(parseDocument({ v: 1, blocks: blocks(LIMITS.blocks) }).ok).toBe(true);
    const many = parseDocument({ v: 1, blocks: blocks(LIMITS.blocks + 1) });
    expect(many.ok).toBe(false);
    if (!many.ok) expect(many.issues).toEqual([{ path: 'doc.blocks', code: 'too_many_blocks', vars: { max: 2000 } }]);
  });

  it('refuses more than 2 MB', () => {
    const big = 'x'.repeat(19000);
    const blocks = Array.from({ length: 120 }, (_, i) => p(`b_${String(i).padStart(10, '0')}`, big));
    const result = parseDocument({ v: 1, blocks });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues[0]?.code).toBe('too_large');
  });

  it('survives a hostile depth without a stack overflow', () => {
    let b: Record<string, unknown> = { id: 'b_x', type: 'core/group', attrs: {} };
    for (let i = 0; i < 100000; i++) b = { id: 'b_x', type: 'core/group', attrs: {}, inner: [b] };
    const result = parseDocument({ v: 1, blocks: [b] });
    expect(result.ok).toBe(false);
  });

  it('works as a zod schema', () => {
    const r = folioDocSchema.safeParse({ v: 1, blocks: [{ id: 'nope', type: 'core/paragraph', attrs: {} }] });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]).toMatchObject({ path: ['blocks', 0, 'id'], params: { code: 'invalid_block_id' } });
    expect(folioDocSchema.safeParse({ v: 1, blocks: [] }).success).toBe(true);
  });

  it('converts paths', () => {
    expect(pathSegments('blocks[3].inner[1].attrs.level')).toEqual(['blocks', 3, 'inner', 1, 'attrs', 'level']);
    expect(formatPath(['blocks', 3, 'inner', 1, 'attrs', 'level'])).toBe('blocks[3].inner[1].attrs.level');
  });
});

describe('validateTree', () => {
  it('checks canInsert, leaves and the columns count', () => {
    const doc: FolioDoc = {
      v: 1,
      blocks: [
        { id: 'b_aaaaaaaaa1', type: 'core/column', attrs: {}, inner: [] },
        {
          id: 'b_aaaaaaaaa2',
          type: 'core/columns',
          attrs: { ratios: [1, 1, 1] },
          inner: [
            { id: 'b_aaaaaaaaa3', type: 'core/column', attrs: {}, inner: [p('b_aaaaaaaaa4')] },
            { id: 'b_aaaaaaaaa5', type: 'core/paragraph', attrs: {} },
          ],
        },
        { id: 'b_aaaaaaaaa6', type: 'core/paragraph', attrs: {}, inner: [p('b_aaaaaaaaa7')] },
        { id: 'b_aaaaaaaaa8', type: 'gone/box', attrs: {}, inner: [{ id: 'b_aaaaaaaaa9', type: 'core/column', attrs: {} }] },
      ],
    };
    const issues = validateTree(doc, registry());
    expect(issues.map((i) => [i.code, i.blockId])).toEqual([
      ['block_not_allowed', 'b_aaaaaaaaa1'],
      ['columns_count', 'b_aaaaaaaaa2'],
      ['block_not_allowed', 'b_aaaaaaaaa5'],
      ['inner_not_allowed', 'b_aaaaaaaaa6'],
    ]);
    expect(issues[0]?.path).toBe('doc.blocks[0]');
    expect(issues[2]?.path).toBe('doc.blocks[1].inner[1]');
  });
});

describe('tree helpers', () => {
  const doc: FolioDoc = {
    v: 1,
    blocks: [
      p('b_aaaaaaaaa1', 'One'),
      {
        id: 'b_aaaaaaaaa2',
        type: 'core/group',
        attrs: {},
        inner: [
          { id: 'b_aaaaaaaaa3', type: 'core/image', attrs: { mediaId: 7, alt: 'A cat', caption: [] } },
          { id: 'b_aaaaaaaaa4', type: 'core/group', attrs: {}, inner: [] },
        ],
      },
      {
        id: 'b_aaaaaaaaa5',
        type: 'core/gallery',
        attrs: {
          items: [
            { mediaId: 9, alt: 'one', caption: [{ type: 'text', text: 'Cap', marks: [{ type: 'link', attrs: { href: 'folio:media/12' } }] }] },
            { mediaId: 7, alt: '', caption: [] },
          ],
          caption: [],
        },
      },
      { id: 'b_aaaaaaaaa6', type: 'core/pattern-ref', attrs: { ref: 'f0e1d2c3-b4a5-4968-8776-655443322110' } },
      { id: 'b_aaaaaaaaa7', type: 'core/video', attrs: { mediaId: null, posterId: 3 } },
    ],
  };

  it('walks in document order with depth and path', () => {
    const seen: string[] = [];
    walk(doc, (b, info) => {
      seen.push(`${b.id}:${info.depth}:${info.path}`);
    });
    expect(seen.slice(0, 4)).toEqual([
      'b_aaaaaaaaa1:1:blocks[0]',
      'b_aaaaaaaaa2:1:blocks[1]',
      'b_aaaaaaaaa3:2:blocks[1].inner[0]',
      'b_aaaaaaaaa4:2:blocks[1].inner[1]',
    ]);
    const skipped: string[] = [];
    walk(doc, (b) => {
      skipped.push(b.id);
      return b.type === 'core/group' ? false : undefined;
    });
    expect(skipped).not.toContain('b_aaaaaaaaa3');
  });

  it('finds by id', () => {
    expect(findById(doc, 'b_aaaaaaaaa4')?.type).toBe('core/group');
    expect(findById(doc, 'b_zzzzzzzzzz')).toBeUndefined();
  });

  it('normalizes and rebuilds the same document', () => {
    const n = normalize(doc);
    expect(n.children['root']).toEqual(['b_aaaaaaaaa1', 'b_aaaaaaaaa2', 'b_aaaaaaaaa5', 'b_aaaaaaaaa6', 'b_aaaaaaaaa7']);
    expect(n.children['b_aaaaaaaaa2']).toEqual(['b_aaaaaaaaa3', 'b_aaaaaaaaa4']);
    expect(n.children['b_aaaaaaaaa4']).toEqual([]);
    expect(n.children['b_aaaaaaaaa1']).toBeUndefined();
    expect(n.parentOf['b_aaaaaaaaa3']).toBe('b_aaaaaaaaa2');
    expect(n.parentOf['b_aaaaaaaaa1']).toBe('root');
    expect(n.byId['b_aaaaaaaaa2']).not.toHaveProperty('inner');
    expect(denormalize(n)).toEqual(doc);
  });

  it('clones with new ids and leaves the source alone', () => {
    const source = doc.blocks.slice(0, 2);
    const copy = cloneWithNewIds(source);
    const ids = new Set<string>();
    walk(copy, (b) => {
      ids.add(b.id);
    });
    expect(ids.size).toBe(4);
    for (const id of ids) expect(id).toMatch(BLOCK_ID_RE);
    expect(ids.has('b_aaaaaaaaa1')).toBe(false);
    expect(source[0]?.id).toBe('b_aaaaaaaaa1');
    expect(copy[1]?.inner?.[0]?.attrs).toEqual(source[1]?.inner?.[0]?.attrs);
  });

  it('collects media ids and pattern refs', () => {
    expect(collectMediaIds(doc)).toEqual([3, 7, 9, 12]);
    expect(collectPatternRefs(doc)).toEqual(['f0e1d2c3-b4a5-4968-8776-655443322110']);
  });

  it('lists translatable text by block and path', () => {
    expect(translatableText(doc, registry())).toEqual([
      { blockId: 'b_aaaaaaaaa1', path: 'text', text: 'One' },
      { blockId: 'b_aaaaaaaaa3', path: 'alt', text: 'A cat' },
      { blockId: 'b_aaaaaaaaa5', path: 'items.0.alt', text: 'one' },
      { blockId: 'b_aaaaaaaaa5', path: 'items.0.caption', text: 'Cap' },
    ]);
  });
});

describe('migrations', () => {
  const heading = def('core/heading', {
    version: 3,
    migrations: [
      { from: 1, migrate: (a) => ({ ...(a as object), level: 2 }) },
      { from: 2, migrate: (a) => ({ ...(a as object), size: 'm' }) },
    ],
  });

  it('moves a block to the current version', () => {
    const b: Block = { id: 'b_aaaaaaaaa1', type: 'core/heading', attrs: { text: [] } };
    expect(migrateBlock(b, heading)).toEqual({ id: 'b_aaaaaaaaa1', type: 'core/heading', v: 3, attrs: { text: [], level: 2, size: 'm' } });
    const current: Block = { ...b, v: 3 };
    expect(migrateBlock(current, heading)).toBe(current);
  });

  it('throws when a step is missing', () => {
    const broken = def('core/heading', { version: 3, migrations: [{ from: 1, migrate: (a) => a }] });
    expect(() => migrateBlock({ id: 'b_aaaaaaaaa1', type: 'core/heading', attrs: {} }, broken)).toThrow(MigrationError);
  });

  it('migrates a document and reports whether anything changed', () => {
    const r = registry();
    r.register(heading);
    const doc: FolioDoc = {
      v: 1,
      blocks: [{ id: 'b_aaaaaaaaa1', type: 'core/group', attrs: {}, inner: [{ id: 'b_aaaaaaaaa2', type: 'core/heading', attrs: {} }] }],
    };
    const out = migrate(doc, r);
    expect(out.changed).toBe(true);
    expect(out.doc.blocks[0]?.inner?.[0]?.v).toBe(3);
    expect(doc.blocks[0]?.inner?.[0]?.v).toBeUndefined();
    expect(migrate(out.doc, r)).toEqual({ doc: out.doc, changed: false });
  });
});

describe('textToBlocks', () => {
  it('turns headings, lists and paragraphs into blocks', () => {
    const blocks = textToBlocks('## Title\n\nFirst line\nsecond line\n\n- a\n- b\n1. one\n3. two\n\nEnd', registry());
    expect(blocks.map((b) => b.type)).toEqual(['core/heading', 'core/paragraph', 'core/list', 'core/list', 'core/paragraph']);
    expect(blocks[0]?.attrs).toEqual({ text: [{ type: 'text', text: 'Title' }], level: 2 });
    expect(blocks[1]?.attrs).toEqual({
      text: [{ type: 'text', text: 'First line' }, { type: 'hardBreak' }, { type: 'text', text: 'second line' }],
      dropCap: false,
    });
    expect(blocks[2]?.attrs['items']).toEqual({
      type: 'bulletList',
      content: [
        { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a' }] }] },
        { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'b' }] }] },
      ],
    });
    expect((blocks[3]?.attrs['items'] as { type: string }).type).toBe('orderedList');
    for (const b of blocks) expect(b.id).toMatch(BLOCK_ID_RE);
  });

  it('leaves other markup as text and maps # to level 2', () => {
    const [h, para] = textToBlocks('# Big\n**bold** [x](y)');
    expect(h?.attrs['level']).toBe(2);
    expect(para?.attrs['text']).toEqual([{ type: 'text', text: '**bold** [x](y)' }]);
    expect(textToBlocks('### Small')[0]?.attrs['level']).toBe(3);
    expect(textToBlocks('  \n\n')).toEqual([]);
  });
});

describe('styleAttrsSchema', () => {
  it('accepts the attributes of PLAN 4.3', () => {
    expect(
      styleAttrsSchema.safeParse({
        color: { text: 'accent', background: '#ffffff' },
        spacing: { padding: ['0', 's', 'm', 'l'], margin: ['xl', '2xl'] },
        fontSize: 'x-large',
        width: 'full',
        textAlign: 'end',
        anchor: 'top',
        className: 'a b c d e',
        hideOn: ['mobile', 'desktop'],
      }).success,
    ).toBe(true);
  });

  it('refuses free CSS and malformed values', () => {
    for (const bad of [
      { color: { text: 'red; background:url(x)' } },
      { color: { text: '#fff' } },
      { spacing: { padding: ['m', 'm'] } },
      { spacing: { margin: ['m', '3xl'] } },
      { fontSize: 'Large' },
      { width: 'huge' },
      { anchor: '1st' },
      { className: 'a b c d e f' },
      { className: 'ok bad"' },
      { hideOn: ['mobile', 'mobile'] },
      { style: 'color:red' },
    ]) {
      expect(styleAttrsSchema.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });
});

describe('diffDocs', () => {
  it('names the phase that fills it in', () => {
    expect(() => diffDocs({ v: 1, blocks: [] }, { v: 1, blocks: [] }, registry(), (k) => k)).toThrow(/P2/);
  });
});
