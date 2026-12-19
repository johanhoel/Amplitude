// Block definitions for the editor tests: the shapes of PLAN 4.5 for the blocks the store and keymap care about,
// with render left out (the canvas tests use their own edit modules). The real definitions live in
// @folio/shared/blocks; these keep the tests independent of them.
import { BlockRegistry, type BlockDef } from '@folio/shared/registry';
import { EMPTY } from '@folio/shared/render';
import type { Inline, ListJSON } from '@folio/shared/richtext';
import type { Block, FolioDoc } from '@folio/shared/schema';
import { createEditor, type Editor, type EditorOptions } from '../../../src/editor/store';

const anyAttrs = { parse: (x: unknown) => x, safeParse: (x: unknown) => ({ success: true, data: x }) } as unknown as BlockDef['attrs'];

function def(over: Partial<BlockDef> & Pick<BlockDef, 'type'>): BlockDef {
  const name = over.type.split('/')[1] ?? over.type;
  return {
    title: `blocks.${name}.title`,
    category: 'text',
    icon: 'file-text',
    keywords: [],
    version: 1,
    attrs: anyAttrs,
    defaults: () => ({}),
    translatable: [],
    render: () => EMPTY,
    ...over,
  };
}

export const emptyItems = (): ListJSON => ({ type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] });

export function testDefs(): BlockDef[] {
  return [
    def({
      type: 'core/paragraph',
      keywords: ['text'],
      defaults: () => ({ text: [], dropCap: false }),
      richText: { text: { kind: 'inline', placeholder: 'blocks.paragraph.placeholder' } },
      transforms: [{ to: 'core/heading', convert: (b) => [{ ...b, type: 'core/heading', attrs: { text: b.attrs['text'], level: 2 } }] }],
    }),
    def({
      type: 'core/heading',
      keywords: ['title', 'subtitle'],
      icon: 'heading',
      defaults: () => ({ text: [], level: 2 }),
      richText: { text: { kind: 'inline', placeholder: 'blocks.heading.placeholder' } },
      transforms: [{ to: 'core/paragraph', convert: (b) => [{ ...b, type: 'core/paragraph', attrs: { text: b.attrs['text'], dropCap: false } }] }],
    }),
    def({
      type: 'core/list',
      keywords: ['bullet', 'numbered'],
      icon: 'list',
      defaults: () => ({ items: emptyItems() }),
      richText: { items: { kind: 'list', placeholder: 'blocks.list.placeholder' } },
    }),
    def({
      type: 'core/quote',
      icon: 'quote',
      defaults: () => ({ body: [{ type: 'paragraph' }], cite: [], variant: 'default' }),
      richText: {
        body: { kind: 'paragraphs', placeholder: 'blocks.quote.placeholder' },
        cite: { kind: 'inline', placeholder: 'blocks.quote.cite_placeholder' },
      },
    }),
    def({ type: 'core/code', icon: 'code', defaults: () => ({ code: '', language: '', wrap: false }) }),
    def({ type: 'core/table', icon: 'table', defaults: () => ({ rows: [[[], []], [[], []]], headRow: true }) }),
    def({
      type: 'core/image',
      category: 'media',
      icon: 'image',
      defaults: () => ({ mediaId: null, alt: '', caption: [] }),
      richText: { caption: { kind: 'inline', placeholder: 'blocks.image.caption_placeholder' } },
    }),
    def({ type: 'core/divider', category: 'layout', icon: 'minus', defaults: () => ({ style: 'line' }) }),
    def({ type: 'core/embed', category: 'embed', icon: 'square-play', defaults: () => ({ url: '', provider: null, embedId: '' }) }),
    def({
      type: 'core/group',
      category: 'layout',
      icon: 'group',
      defaults: () => ({ layout: 'stack' }),
      container: {
        orientation: (a: Record<string, unknown>) => (a['layout'] === 'stack' ? 'vertical' : 'horizontal'),
        deniedChildren: ['core/column'],
      },
    }),
    def({
      type: 'core/section',
      category: 'layout',
      icon: 'square',
      defaults: () => ({ tag: 'section' }),
      container: { orientation: 'vertical', deniedChildren: ['core/section', 'core/column'] },
    }),
    def({
      type: 'core/columns',
      category: 'layout',
      icon: 'columns-2',
      defaults: () => ({ ratios: [1, 1] }),
      container: {
        orientation: 'horizontal',
        allowedChildren: ['core/column'],
        minChildren: 2,
        maxChildren: 4,
        defaultInner: () => [
          { id: 'b_column0001', type: 'core/column', attrs: { vAlign: 'inherit' }, inner: [] },
          { id: 'b_column0002', type: 'core/column', attrs: { vAlign: 'inherit' }, inner: [] },
        ],
      },
    }),
    def({
      type: 'core/column',
      category: 'layout',
      icon: 'rectangle-vertical',
      inserter: false,
      allowedParents: ['core/columns'],
      defaults: () => ({ vAlign: 'inherit' }),
      container: { orientation: 'vertical', deniedChildren: ['core/columns', 'core/section', 'core/column'] },
    }),
    def({
      type: 'core/buttons',
      category: 'layout',
      icon: 'square',
      defaults: () => ({ justify: 'start' }),
      container: { orientation: 'horizontal', allowedChildren: ['core/button'] },
    }),
    def({
      type: 'core/button',
      category: 'layout',
      icon: 'mouse-pointer-click',
      allowedParents: ['core/buttons'],
      defaults: () => ({ label: [], href: '' }),
      richText: { label: { kind: 'inline', marks: ['bold', 'italic'], placeholder: 'blocks.button.placeholder' } },
    }),
  ];
}

export function testRegistry(): BlockRegistry {
  const registry = new BlockRegistry();
  for (const d of testDefs()) registry.register(d);
  return registry;
}

/** A block id that passes BLOCK_ID_RE: b_ and ten characters. */
export function bid(name: string): string {
  return `b_${(name + 'xxxxxxxxxx').slice(0, 10).replace(/[^a-z0-9]/g, 'x')}`;
}

export function text(s: string, marks?: ('bold' | 'italic')[]): Inline {
  if (s === '') return [];
  return [marks ? { type: 'text', text: s, marks: marks.map((type) => ({ type })) } : { type: 'text', text: s }];
}

export function para(id: string, s = ''): Block {
  return { id, type: 'core/paragraph', attrs: { text: text(s), dropCap: false } };
}

export function heading(id: string, s = '', level = 2): Block {
  return { id, type: 'core/heading', attrs: { text: text(s), level } };
}

export function list(id: string, items: string[], type: ListJSON['type'] = 'bulletList'): Block {
  return {
    id,
    type: 'core/list',
    attrs: {
      items: {
        type,
        content: items.map((s) => ({
          type: 'listItem',
          content: [s === '' ? { type: 'paragraph' } : { type: 'paragraph', content: text(s) }],
        })),
      } satisfies ListJSON,
    },
  };
}

export function image(id: string): Block {
  return { id, type: 'core/image', attrs: { mediaId: null, alt: '', caption: [] } };
}

export function columns(id: string, cols: Block[][]): Block {
  return {
    id,
    type: 'core/columns',
    attrs: { ratios: cols.map(() => 1) },
    inner: cols.map((inner, i) => ({ id: bid(`${id.slice(2, 8)}c${i}`), type: 'core/column', attrs: { vAlign: 'inherit' }, inner })),
  };
}

export function group(id: string, inner: Block[]): Block {
  return { id, type: 'core/group', attrs: { layout: 'stack' }, inner };
}

export function doc(...blocks: Block[]): FolioDoc {
  return { v: 1, blocks };
}

/** A test editor over `blocks` with a fake clock. */
export function makeEditor(blocks: Block[] = [], opts: Partial<EditorOptions> = {}) {
  let time = 1_000_000;
  const clock = {
    now: () => time,
    advance: (ms: number) => {
      time += ms;
    },
  };
  const editor: Editor = createEditor({
    registry: testRegistry(),
    modules: {},
    load: { doc: doc(...blocks), postId: 7, postType: 'page', lang: 'en' },
    now: clock.now,
    can: () => true,
    ...opts,
  });
  return { editor, clock, a: editor.actions, s: () => editor.doc.getState(), ui: () => editor.ui.getState() };
}

/** The plain text of an inline value. */
export function plain(value: unknown): string {
  return ((value as Inline | undefined) ?? []).map((n) => (n.type === 'text' ? n.text : n.type === 'hardBreak' ? '\n' : '#')).join('');
}
