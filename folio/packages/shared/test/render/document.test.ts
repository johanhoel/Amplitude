import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { BlockRegistry, type BlockDef } from '@folio/shared/registry';
import {
  EMPTY,
  html,
  renderBlockStatic,
  renderDocument,
  type RenderContext,
  type RenderError,
  type SafeHtml,
} from '@folio/shared/render';
import type { Block, FolioDoc } from '@folio/shared/schema';

function leaf(type: string, render: BlockDef['render'], extra: Partial<BlockDef> = {}): BlockDef {
  return {
    type,
    title: `blocks.${type}.title`,
    category: 'text',
    icon: 'pilcrow',
    keywords: [],
    version: 1,
    attrs: z.strictObject({ text: z.string().optional() }),
    defaults: () => ({}),
    translatable: [],
    render,
    ...extra,
  };
}

function makeRegistry(): BlockRegistry {
  const r = new BlockRegistry();
  r.register(leaf('core/paragraph', (b) => html`<p>${String(b.attrs['text'] ?? '')}</p>`));
  r.register(
    leaf('core/group', (_b, _ctx, inner) => html`<div class="fo-group">${inner}</div>`, {
      container: { orientation: 'vertical' },
      attrs: z.strictObject({}),
    }),
  );
  r.register(
    leaf('core/pattern-ref', (_b, _ctx, inner) => inner, {
      attrs: z.strictObject({ ref: z.string() }),
      dynamic: true,
    }),
  );
  r.register(
    leaf('core/heading', (b) => html`<h2>${String(b.attrs['text'] ?? '')}</h2>`, {
      version: 2,
      attrs: z.strictObject({ text: z.string() }),
      migrations: [{ from: 1, migrate: (a) => ({ text: String((a as { title?: string }).title ?? '') }) }],
    }),
  );
  r.register(leaf('demo/plain', () => '<b>not safe</b>' as unknown as SafeHtml), 'demo');
  r.register(leaf('demo/slow', () => new Promise<SafeHtml>((res) => setTimeout(() => res(html`late`), 200))), 'demo');
  r.register(
    leaf('demo/throws', () => {
      throw new Error('boom');
    }),
    'demo',
  );
  r.register(leaf('demo/async', async (b) => html`<span>${String(b.attrs['text'])}</span>`), 'demo');
  return r;
}

function makeCtx(mode: RenderContext['mode'] = 'site', patterns: Record<string, FolioDoc> = {}): RenderContext {
  return {
    mode,
    lang: 'en',
    locale: 'en-GB',
    site: { title: 'Demo', tagline: '', url: 'https://example.com', logoMediaId: null, defaultLang: 'en' },
    post: null,
    root: [],
    page: null,
    tokens: {
      palette: [],
      spacing: { xs: '4px', s: '8px', m: '16px', l: '24px', xl: '32px', '2xl': '48px' },
      fontFamilies: [],
      fontSizes: [],
      layout: { contentWidth: '40rem', wideWidth: '64rem' },
    },
    registry: makeRegistry(),
    media: () => undefined,
    imageSources: () => ({ src: '', srcset: '', sizes: '', width: 0, height: 0, sources: [] }),
    resolveLink: (href) => href,
    pattern: (ref) => patterns[ref],
    data: {
      posts: () => ({ items: [], total: 0 }),
      menu: () => [],
      languageLinks: () => [],
      option: <T,>() => undefined as T,
    },
    t: (key) => key,
    token: () => '',
    formatDate: (ms) => String(ms),
    depth: 0,
    seenPatterns: new Set(),
    scriptHashes: new Set(),
    assets: new Set(),
    head: [],
    cache: {},
    firstImageDone: false,
    embedPlaceholder: () => EMPTY,
  };
}

const p = (id: string, text: string): Block => ({ id, type: 'core/paragraph', attrs: { text } });

describe('renderDocument', () => {
  it('renders blocks in order, children inside their container', async () => {
    const doc: FolioDoc = {
      v: 1,
      blocks: [p('b_aaaaaaaaa1', 'One'), { id: 'b_aaaaaaaaa2', type: 'core/group', attrs: {}, inner: [p('b_aaaaaaaaa3', '<Two>')] }],
    };
    const ctx = makeCtx();
    expect((await renderDocument(doc, ctx)).value).toBe('<p>One</p><div class="fo-group"><p>&lt;Two&gt;</p></div>');
    expect(ctx.depth).toBe(0);
  });

  it('renders unknown types as nothing on the site and a placeholder in the editor', async () => {
    const blocks: Block[] = [{ id: 'b_aaaaaaaaa1', type: 'gone/widget', attrs: {} }];
    expect((await renderDocument(blocks, makeCtx('site'))).value).toBe('');
    expect((await renderDocument(blocks, makeCtx('editor'))).value).toBe(
      '<div class="fo-unknown-block" data-folio-type="gone/widget"></div>',
    );
  });

  it('runs migrations, then the attribute check', async () => {
    const errors: RenderError[] = [];
    const blocks: Block[] = [
      { id: 'b_aaaaaaaaa1', type: 'core/heading', attrs: { title: 'Old' } },
      { id: 'b_aaaaaaaaa2', type: 'core/paragraph', attrs: { text: 5 } },
    ];
    const out = await renderDocument(blocks, makeCtx(), { onError: (e) => errors.push(e) });
    expect(out.value).toBe('<h2>Old</h2>');
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ blockId: 'b_aaaaaaaaa2', kind: 'invalid' });
    const editor = await renderDocument(blocks, makeCtx('editor'));
    expect(editor.value).toContain('data-folio-block="b_aaaaaaaaa2"');
  });

  it('escapes a plugin result that is not SafeHtml', async () => {
    const out = await renderDocument([{ id: 'b_aaaaaaaaa1', type: 'demo/plain', attrs: {} }], makeCtx());
    expect(out.value).toBe('&lt;b&gt;not safe&lt;/b&gt;');
  });

  it('awaits async renders and gives EMPTY for throws and timeouts', async () => {
    const errors: RenderError[] = [];
    const blocks: Block[] = [
      { id: 'b_aaaaaaaaa1', type: 'demo/async', attrs: { text: 'a' } },
      { id: 'b_aaaaaaaaa2', type: 'demo/throws', attrs: {} },
      { id: 'b_aaaaaaaaa3', type: 'demo/slow', attrs: {} },
    ];
    const out = await renderDocument(blocks, makeCtx(), { timeoutMs: 20, onError: (e) => errors.push(e) });
    expect(out.value).toBe('<span>a</span>');
    expect(errors.map((e) => e.kind)).toEqual(['failed', 'timeout']);
  });

  it('applies the content.blocks and block.render hooks', async () => {
    const out = await renderDocument([p('b_aaaaaaaaa1', 'x')], makeCtx(), {
      blocks: async (bs) => [...bs, p('b_aaaaaaaaa2', 'added')],
      block: async (h, b) => html`<section data-id="${b.id}">${h}</section>`,
    });
    expect(out.value).toBe(
      '<section data-id="b_aaaaaaaaa1"><p>x</p></section><section data-id="b_aaaaaaaaa2"><p>added</p></section>',
    );
  });

  it('expands pattern refs and stops on a cycle', async () => {
    const patterns: Record<string, FolioDoc> = {
      a: { v: 1, blocks: [p('b_aaaaaaaaa1', 'A'), { id: 'b_aaaaaaaaa2', type: 'core/pattern-ref', attrs: { ref: 'b' } }] },
      b: { v: 1, blocks: [p('b_aaaaaaaaa3', 'B'), { id: 'b_aaaaaaaaa4', type: 'core/pattern-ref', attrs: { ref: 'a' } }] },
    };
    const ctx = makeCtx('site', patterns);
    const blocks: Block[] = [
      { id: 'b_aaaaaaaaa5', type: 'core/pattern-ref', attrs: { ref: 'a' } },
      { id: 'b_aaaaaaaaa6', type: 'core/pattern-ref', attrs: { ref: 'a' } },
    ];
    expect((await renderDocument(blocks, ctx)).value).toBe('<p>A</p><p>B</p><p>A</p><p>B</p>');
    expect(ctx.seenPatterns.size).toBe(0);
  });

  it('stops containers past depth 8', async () => {
    let block: Block = p('b_deep000000', 'deep');
    for (let i = 0; i < 9; i++) block = { id: `b_level0000${i}`, type: 'core/group', attrs: {}, inner: [block] };
    const out = (await renderDocument([block], makeCtx())).value;
    expect(out).not.toContain('deep');
    expect(out.match(/fo-group/g)).toHaveLength(8);
  });
});

describe('renderBlockStatic', () => {
  it('renders synchronous blocks with their children', () => {
    const block: Block = { id: 'b_aaaaaaaaa1', type: 'core/group', attrs: {}, inner: [p('b_aaaaaaaaa2', 'x')] };
    expect(renderBlockStatic(block, makeCtx()).value).toBe('<div class="fo-group"><p>x</p></div>');
  });

  it('gives EMPTY for async renders', () => {
    expect(renderBlockStatic({ id: 'b_aaaaaaaaa1', type: 'demo/async', attrs: { text: 'a' } }, makeCtx())).toBe(EMPTY);
  });
});

describe('the renderer contract of 4.7', () => {
  it('looks every type up in ctx.registry at render time', async () => {
    const ctx = makeCtx();
    const blocks = [p('b_aaaaaaaaa1', 'x')];
    expect((await renderDocument(blocks, ctx)).value).toBe('<p>x</p>');
    ctx.registry.unregister('core/paragraph');
    expect((await renderDocument(blocks, ctx)).value).toBe('');
    expect(renderBlockStatic(blocks[0]!, { ...ctx, mode: 'editor' }).value).toBe(
      '<div class="fo-unknown-block" data-folio-type="core/paragraph"></div>',
    );
  });

  it('renders children before their container and hands the container their markup', async () => {
    const order: string[] = [];
    const r = new BlockRegistry();
    r.register(
      leaf('core/paragraph', (b) => {
        order.push(String(b.attrs['text']));
        return html`<p>${String(b.attrs['text'])}</p>`;
      }),
    );
    r.register(
      leaf(
        'core/group',
        (b, _ctx, inner) => {
          order.push(b.id);
          return html`<div>${inner}</div>`;
        },
        { container: { orientation: 'vertical' }, attrs: z.strictObject({}) },
      ),
    );
    const ctx = { ...makeCtx(), registry: r };
    const out = await renderDocument([{ id: 'b_group00001', type: 'core/group', attrs: {}, inner: [p('b_aaaaaaaaa1', 'a'), p('b_aaaaaaaaa2', 'b')] }], ctx);
    expect(out.value).toBe('<div><p>a</p><p>b</p></div>');
    expect(order).toEqual(['a', 'b', 'b_group00001']);
  });

  it('renders with the attributes after migration and the schema (defaults filled in)', async () => {
    const r = new BlockRegistry();
    r.register(
      leaf('core/heading', (b) => html`<h${b.attrs['level'] as number}>${String(b.attrs['text'])}</h${b.attrs['level'] as number}>`, {
        version: 2,
        attrs: z.strictObject({ text: z.string(), level: z.number().int().min(1).max(6).default(2) }),
        migrations: [{ from: 1, migrate: (a) => ({ text: String((a as { title?: string }).title ?? '') }) }],
      }),
    );
    const ctx = { ...makeCtx(), registry: r };
    const out = await renderDocument([{ id: 'b_aaaaaaaaa1', type: 'core/heading', attrs: { title: 'Old' } }], ctx);
    expect(out.value).toBe('<h2>Old</h2>');
  });

  it('reports a migration that is missing a step as invalid', async () => {
    const r = new BlockRegistry();
    r.register(leaf('core/heading', () => html`<h2></h2>`, { version: 3, migrations: [{ from: 2, migrate: (a) => a }] }));
    const errors: RenderError[] = [];
    const out = await renderDocument([{ id: 'b_aaaaaaaaa1', type: 'core/heading', attrs: {} }], { ...makeCtx(), registry: r }, {
      onError: (e) => errors.push(e),
    });
    expect(out.value).toBe('');
    expect(errors).toMatchObject([{ blockId: 'b_aaaaaaaaa1', type: 'core/heading', kind: 'invalid' }]);
  });

  it('keeps rendering when the onError handler throws, and names the owner through the registry', async () => {
    const ctx = makeCtx();
    const owners: Array<string | undefined> = [];
    const out = await renderDocument(
      [{ id: 'b_aaaaaaaaa1', type: 'demo/throws', attrs: {} }, p('b_aaaaaaaaa2', 'after')],
      ctx,
      {
        onError: (e) => {
          owners.push(ctx.registry.ownerOf(e.type));
          throw new Error('handler failed');
        },
      },
    );
    expect(out.value).toBe('<p>after</p>');
    expect(owners).toEqual(['demo']);
  });

  it('shows render errors on the block in the editor', async () => {
    const out = await renderDocument([{ id: 'b_aaaaaaaaa1', type: 'demo/throws', attrs: {} }], makeCtx('editor'));
    expect(out.value).toBe('<div class="fo-block-error" data-folio-block="b_aaaaaaaaa1" data-folio-error="render"></div>');
  });

  it('keeps the blocks when the content.blocks filter returns something else, and skips what is not a block', async () => {
    const out = await renderDocument([p('b_aaaaaaaaa1', 'x')], makeCtx(), {
      blocks: async () => null as unknown as Block[],
    });
    expect(out.value).toBe('<p>x</p>');
    const junk = await renderDocument([p('b_aaaaaaaaa1', 'x')], makeCtx('editor'), {
      blocks: async (bs) => [null, 'text', { id: 'b_x' }, ...bs] as unknown as Block[],
    });
    expect(junk.value).toBe('<p>x</p>');
  });

  it('applies the block.render filter to children and containers alike', async () => {
    const seen: string[] = [];
    await renderDocument([{ id: 'b_group00001', type: 'core/group', attrs: {}, inner: [p('b_aaaaaaaaa1', 'x')] }], makeCtx(), {
      block: async (h, b) => {
        seen.push(b.id);
        return h;
      },
    });
    expect(seen).toEqual(['b_aaaaaaaaa1', 'b_group00001']);
  });

  it('renders nothing for a pattern ref past depth 8 and restores the depth afterwards', async () => {
    const patterns: Record<string, FolioDoc> = { a: { v: 1, blocks: [p('b_aaaaaaaaa1', 'in pattern')] } };
    let block: Block = { id: 'b_ref0000001', type: 'core/pattern-ref', attrs: { ref: 'a' } };
    for (let i = 0; i < 7; i++) block = { id: `b_level0000${i}`, type: 'core/group', attrs: {}, inner: [block] };
    const ctx = makeCtx('site', patterns);
    expect((await renderDocument([block], ctx)).value).not.toContain('in pattern');
    expect(ctx.depth).toBe(0);
    let shallower: Block = { id: 'b_ref0000001', type: 'core/pattern-ref', attrs: { ref: 'a' } };
    for (let i = 0; i < 6; i++) shallower = { id: `b_level0000${i}`, type: 'core/group', attrs: {}, inner: [shallower] };
    expect((await renderDocument([shallower], ctx)).value).toContain('in pattern');
  });
});

describe('renderBlockStatic and onError', () => {
  it('reports invalid, failed and asynchronous blocks', () => {
    const errors: RenderError[] = [];
    const onError = (e: RenderError): void => {
      errors.push(e);
    };
    const ctx = makeCtx();
    expect(renderBlockStatic({ id: 'b_aaaaaaaaa1', type: 'core/paragraph', attrs: { text: 5 } }, ctx, { onError }).value).toBe('');
    expect(renderBlockStatic({ id: 'b_aaaaaaaaa2', type: 'demo/throws', attrs: {} }, ctx, { onError }).value).toBe('');
    expect(renderBlockStatic({ id: 'b_aaaaaaaaa3', type: 'demo/async', attrs: { text: 'a' } }, ctx, { onError }).value).toBe('');
    expect(errors.map((e) => [e.blockId, e.kind])).toEqual([
      ['b_aaaaaaaaa1', 'invalid'],
      ['b_aaaaaaaaa2', 'failed'],
      ['b_aaaaaaaaa3', 'failed'],
    ]);
    expect(ctx.depth).toBe(0);
  });

  it('renders the same markup as renderDocument for synchronous blocks', async () => {
    const block: Block = { id: 'b_group00001', type: 'core/group', attrs: {}, inner: [p('b_aaaaaaaaa1', '<x>'), p('b_aaaaaaaaa2', 'y')] };
    expect(renderBlockStatic(block, makeCtx()).value).toBe((await renderDocument([block], makeCtx())).value);
  });
});
