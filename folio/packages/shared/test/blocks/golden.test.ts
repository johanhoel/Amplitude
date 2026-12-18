// Golden HTML for the 31 core blocks (PLAN 4.5, 16.1): one file per block under golden/, holding the block with
// default attributes, with every style attribute it supports, and the variants its render notes name. Run
// `npx vitest run packages/shared/test/blocks -u` to rewrite the files, then review the diff.
import { beforeEach, describe, expect, it } from 'vitest';
import { CORE_BLOCK_TYPES } from '@folio/shared/blocks';
import type { Block } from '@folio/shared/schema';
import { block, makeCtx, post, registry, render, resetIds, type CtxOptions } from './ctx.js';

interface Case {
  name: string;
  blocks: () => Block[];
  opts?: CtxOptions;
}

const STYLE_SAMPLE: Record<string, unknown> = {
  color: { text: 'accent', background: '#112233' },
  spacing: { padding: ['s', 'm', 'l', 'xl'], margin: ['xs', '2xl'] },
  fontSize: 'large',
  width: 'wide',
  textAlign: 'center',
  anchor: 'intro',
  className: 'one two',
  hideOn: ['mobile', 'desktop'],
};

/** Every style attribute the block supports, set to a sample value. */
function styles(type: string): Record<string, unknown> {
  const supports = registry.get(type)?.supports ?? {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(STYLE_SAMPLE)) if (supports[k as keyof typeof supports]) out[k] = v;
  return out;
}

const text = (s: string) => [{ type: 'text', text: s }];
const para = (s: string) => block('core/paragraph', { text: text(s) });

/** The minimum a block needs to render something, so the default case is not empty. */
const BASE: Record<string, () => Record<string, unknown>> = {
  'core/image': () => ({ mediaId: 1 }),
  'core/gallery': () => ({ items: [{ mediaId: 1 }, { mediaId: 2 }, { mediaId: 3 }] }),
  'core/video': () => ({ mediaId: 4 }),
  'core/audio': () => ({ mediaId: 5 }),
  'core/file': () => ({ mediaId: 6 }),
  'core/embed': () => ({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', provider: 'youtube', embedId: 'dQw4w9WgXcQ' }),
  'core/social-links': () => ({ links: [{ service: 'github', url: 'https://github.com/folio' }] }),
  'core/html': () => ({ html: '<p>Hello</p>', trusted: true }),
};

function inner(type: string): Block[] | undefined {
  switch (type) {
    case 'core/columns':
      return [block('core/column', {}, [para('Left')]), block('core/column', {}, [para('Right')])];
    case 'core/column':
    case 'core/section':
    case 'core/group':
    case 'core/cover':
      return [para('Inside')];
    case 'core/buttons':
      return [block('core/button', { label: text('Go'), href: '/go/' })];
    default:
      return undefined;
  }
}

function defaultCase(type: string): Case {
  return { name: 'default', blocks: () => [block(type, BASE[type]?.() ?? {}, inner(type))] };
}

function stylesCase(type: string): Case {
  return { name: 'every style option', blocks: () => [block(type, { ...(BASE[type]?.() ?? {}), ...styles(type) }, inner(type))] };
}

const one = (type: string, attrs: Record<string, unknown>, opts?: CtxOptions, kids?: Block[]): Case => ({
  name: JSON.stringify(attrs),
  blocks: () => [block(type, { ...(BASE[type]?.() ?? {}), ...attrs }, kids ?? inner(type))],
  ...(opts === undefined ? {} : { opts }),
});

const VARIANTS: Record<string, Case[]> = {
  'core/paragraph': [one('core/paragraph', { text: [{ type: 'text', text: 'Bold', marks: [{ type: 'bold' }] }, { type: 'text', text: ' link', marks: [{ type: 'link', attrs: { href: 'folio:post/0f8b5c6e-3d2a-4c1b-9e7f-1a2b3c4d5e6f' } }] }], dropCap: true })],
  'core/heading': [one('core/heading', { text: text('Title'), level: 1 }), one('core/heading', { text: text('Small'), level: 6 })],
  'core/list': [
    one('core/list', {
      items: {
        type: 'orderedList',
        attrs: { start: 3 },
        content: [
          { type: 'listItem', content: [{ type: 'paragraph', content: text('One') }] },
          {
            type: 'listItem',
            content: [
              { type: 'paragraph', content: text('Two') },
              { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: text('Nested') }] }] },
            ],
          },
        ],
      },
    }),
  ],
  'core/quote': [one('core/quote', { body: [{ type: 'paragraph', content: text('Words.') }], cite: text('Someone'), variant: 'pull' })],
  'core/code': [one('core/code', { code: 'const a = 1 < 2;\nconsole.log("<b>");', language: 'ts', wrap: true })],
  'core/table': [
    one('core/table', {
      rows: [
        [text('Name'), text('Price')],
        [text('Tea'), text('2')],
        [text('Total'), text('2')],
      ],
      headCol: true,
      footRow: true,
      colAlign: ['start', 'end'],
      caption: text('Prices'),
      striped: true,
    }),
  ],
  'core/html': [one('core/html', { html: '<p>Kept</p><script>window.x = 1;</script>', trusted: true }), one('core/html', { html: '<p>Untrusted</p>', trusted: false })],
  'core/section': [one('core/section', { tag: 'header', innerWidth: 'wide', minHeight: '75vh', vAlign: 'center', width: 'content' })],
  'core/group': [
    one('core/group', { layout: 'row', gap: 's', justify: 'space-between', align: 'center', wrap: false }),
    one('core/group', { layout: 'grid', gridColumns: 4 }),
  ],
  'core/columns': [one('core/columns', { ratios: [2, 1], gap: 'm', stackBelow: 'tablet', vAlign: 'center', reverseOnStack: true })],
  'core/column': [one('core/column', { vAlign: 'bottom' })],
  'core/cover': [
    one('core/cover', { mediaId: 1, overlay: 'accent', overlayOpacity: 65, minHeight: '100vh', contentPosition: 'bottom-start', tag: 'header', textColor: 'dark' }),
    one('core/cover', { mediaId: 3, focal: { x: 0.25, y: 0.75 }, width: 'wide' }, { withSources: true }),
  ],
  'core/buttons': [one('core/buttons', { justify: 'center', stack: 'mobile' })],
  'core/button': [
    one('core/button', { label: text('Buy'), href: 'https://shop.folio.test/', newTab: true, rel: ['nofollow', 'sponsored'], variant: 'outline', size: 'l', fullWidth: true }),
    one('core/button', { label: text('No link') }),
  ],
  'core/spacer': [one('core/spacer', { height: 120 }), one('core/spacer', { height: '0' })],
  'core/divider': [one('core/divider', { style: 'dots' }), one('core/divider', { style: 'wide' })],
  'core/image': [
    one('core/image', { alt: 'Boats', caption: text('The harbour'), linkTo: 'custom', href: '/boats/', newTab: true, size: 'medium', align: 'center', aspect: '16/9', rounded: true }),
    one('core/image', { linkTo: 'media', decorative: true, size: 'full' }, { withSources: true }),
    one('core/image', { mediaId: null, externalUrl: 'https://cdn.folio.test/old.jpg', alt: 'Old file' }),
    one('core/image', { mediaId: null, externalUrl: 'http://cdn.folio.test/old.jpg' }),
    one('core/image', { mediaId: 99 }),
  ],
  'core/gallery': [
    one('core/gallery', {
      items: [{ mediaId: 1, alt: 'First', caption: text('One') }, { mediaId: 2 }, { mediaId: 3 }, { mediaId: 99 }],
      columns: 4,
      crop: false,
      gap: 'm',
      linkTo: 'media',
      size: 'large',
      caption: text('Our boats'),
    }),
    one('core/gallery', { items: [] }),
  ],
  'core/video': [one('core/video', { posterId: 1, autoplay: true, loop: true, controls: false, caption: text('Clip') }), one('core/video', { autoplay: true }, { mode: 'editor' })],
  'core/audio': [one('core/audio', { loop: true, caption: text('Song') })],
  'core/file': [one('core/file', { label: text('The report'), showButton: false })],
  'core/embed': [
    one('core/embed', { url: 'https://vimeo.com/76979871', provider: 'vimeo', embedId: '76979871', title: 'A film', caption: text('Shot at sea'), aspect: '4/3' }),
    one('core/embed', { url: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC', provider: 'spotify', embedId: 'track/4uLU6hMCjMI75M1A2tKUQC' }),
    one('core/embed', { url: 'https://www.openstreetmap.org/#map=15/59.3293/18.0686', provider: 'openstreetmap', embedId: 'bbox=18.0466,59.3238,18.0906,59.3348&layer=mapnik&marker=59.3293,18.0686' }),
    one('core/embed', {}, { mode: 'feed' }),
    one('core/embed', {}, { mode: 'editor' }),
    one('core/embed', { provider: null, embedId: '' }),
  ],
  'core/post-list': [
    one('core/post-list', { layout: 'list', show: { image: false, date: true, excerpt: false, author: true, categories: true, readMore: true } }),
    one('core/post-list', { layout: 'featured', columns: 2, imageAspect: '4/3' }),
    one('core/post-list', { emptyText: text('Nothing yet.') }, { posts: [] }),
    one('core/post-list', { count: 1, pagination: true }, { page: { kind: 'page', path: '/news/', post: null, query: { b_0000000001: '2' } } as never }),
  ],
  'core/site-title': [one('core/site-title', { tag: 'h1', link: false }), one('core/site-title', {}, { lang: 'sv' })],
  'core/site-tagline': [one('core/site-tagline', {}, { site: { tagline: '' } })],
  'core/site-logo': [
    one('core/site-logo', {}, { site: { logoMediaId: 7 } }),
    one('core/site-logo', { width: 200, link: false }, { site: { logoMediaId: 7 } }),
    one('core/site-logo', { fallbackToTitle: false }),
  ],
  'core/navigation': [
    one('core/navigation', { location: 'footer', orientation: 'vertical', collapse: 'never', submenus: 'expanded', justify: 'center' }),
    one('core/navigation', { collapse: 'always' }),
    one('core/navigation', {}, { menu: [] }),
  ],
  'core/language-switcher': [
    one('core/language-switcher', { label: 'code', missing: 'hide' }),
    one('core/language-switcher', { style: 'dropdown', label: 'code' }),
  ],
  'core/search': [
    one('core/search', { label: 'Find', placeholder: 'Words', buttonText: 'Go', showLabel: true, postType: 'page' }),
    one('core/search', {}, { page: { kind: 'search', path: '/', post: null, search: 'boats & "books"' }, lang: 'sv' }),
  ],
  'core/social-links': [
    one('core/social-links', {
      links: [
        { service: 'email', url: 'mailto:hello@folio.test' },
        { service: 'rss', url: '/feed/' },
        { service: 'x', url: 'https://x.com/folio', label: 'Folio on X' },
        { service: 'linkedin', url: 'https://www.linkedin.com/company/folio' },
        { service: 'link', url: '' },
      ],
      size: 'l',
      style: 'pill',
      newTab: false,
    }),
    one('core/social-links', { style: 'icon-label', size: 's' }),
  ],
  'core/pattern-ref': [],
};

describe('golden HTML of the core blocks', () => {
  beforeEach(() => resetIds());

  it('covers all 31 blocks', () => {
    expect(Object.keys(VARIANTS).sort()).toEqual([...CORE_BLOCK_TYPES].sort());
  });

  for (const type of CORE_BLOCK_TYPES) {
    it(type, async () => {
      const cases = [defaultCase(type), stylesCase(type), ...(VARIANTS[type] ?? [])];
      const parts: string[] = [];
      for (const c of cases) {
        resetIds();
        const out = await render(c.blocks(), c.opts);
        parts.push(`<!-- ${c.name}${c.opts?.mode ? ` (${c.opts.mode} mode)` : ''} -->\n${out}\n`);
      }
      const name = type.split('/')[1] ?? type;
      await expect(parts.join('\n')).toMatchFileSnapshot(`./golden/${name}.html`);
    });
  }

  it('renders a pattern-ref as the pattern it names', async () => {
    const ref = '0f8b5c6e-3d2a-4c1b-9e7f-1a2b3c4d5e6f';
    const ctx = makeCtx();
    ctx.pattern = (r) => (r === ref ? { v: 1, blocks: [{ id: 'b_pattern001', type: 'core/paragraph', attrs: { text: text('From the pattern') } }] } : undefined);
    const { renderDocument } = await import('@folio/shared/render');
    const out = await renderDocument([block('core/pattern-ref', { ref })], ctx);
    expect(out.value).toBe('<p class="fo-paragraph">From the pattern</p>');
  });

  it('keeps sticky posts labelled', async () => {
    const out = await render(block('core/post-list', {}), { posts: [post(1, 'Pinned', { sticky: true })] });
    expect(out).toContain('<span class="fo-post-list-sticky">Featured</span>');
  });
});
