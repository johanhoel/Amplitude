// Edit and render() root parity for all 31 core blocks (PLAN 12.1, 12.5): each edit module's root element on the
// canvas has the tag, the fo- classes, the id and the custom properties that the block's render() writes, so
// blocks.css and the theme style the canvas as they style the site.
import { CORE_BLOCK_TYPES, setHtmlSanitizer } from '@folio/shared/blocks';
import { EMPTY } from '@folio/shared/render';
import type { Block } from '@folio/shared/schema';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearMediaCache, primeMedia } from '../../src/blocks/media';
import { ALL_MEDIA, CLIP, HILLS, LAKE, MANUAL, SONG, block, coreEditModules, registry, renderBlocks, renderContext, text } from './fixtures';

const fetchMock = vi.fn<typeof fetch>();

beforeAll(() => setHtmlSanitizer((markup) => markup));
afterAll(() => setHtmlSanitizer(null));

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => new Response('', { status: 204 }));
  vi.stubGlobal('fetch', fetchMock);
  clearMediaCache();
  primeMedia(ALL_MEDIA);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** One block per core type, with attributes that make its render() write markup (not EMPTY). */
function samples(): Record<string, Block> {
  const para = () => block('core/paragraph', { text: text('Inside') });
  return {
    'core/paragraph': block('core/paragraph', { text: text('Hello'), dropCap: true, anchor: 'intro', className: 'lead', textAlign: 'center' }),
    'core/heading': block('core/heading', { text: text('Title'), level: 3, color: { text: 'accent' } }),
    'core/list': block('core/list', {
      items: { type: 'orderedList', attrs: { start: 3 }, content: [{ type: 'listItem', content: [{ type: 'paragraph', content: text('One') }] }] },
    }),
    'core/quote': block('core/quote', { body: [{ type: 'paragraph', content: text('Words') }], cite: text('Someone'), variant: 'pull' }),
    'core/code': block('core/code', { code: 'ping 192.168.1.1', language: 'bash', wrap: true }),
    'core/table': block('core/table', { striped: true, caption: text('Ports'), colAlign: ['start', 'end'] }),
    'core/html': block('core/html', { html: '<p class="note">Hi</p>', trusted: true }),
    'core/section': block('core/section', { tag: 'header', innerWidth: 'wide', minHeight: '50vh', vAlign: 'center' }, [para()]),
    'core/group': block('core/group', { layout: 'grid', gridColumns: 4, gap: 'xl', justify: 'center', align: 'start' }, [para()]),
    'core/columns': block('core/columns', { ratios: [1, 2], stackBelow: 'tablet', vAlign: 'center', reverseOnStack: true }, [
      block('core/column', {}, [para()]),
      block('core/column', {}, [para()]),
    ]),
    'core/column': block('core/column', { vAlign: 'bottom' }, [para()]),
    'core/cover': block('core/cover', { mediaId: LAKE.id, overlay: '#102030', overlayOpacity: 55, minHeight: '75vh', contentPosition: 'top-start', textColor: 'dark' }, [para()]),
    'core/buttons': block('core/buttons', { justify: 'space-between', stack: 'mobile' }, [block('core/button', { label: text('Go') })]),
    'core/button': block('core/button', { label: text('Read more'), href: 'https://example.com/', variant: 'outline', size: 'l', fullWidth: true }),
    'core/spacer': block('core/spacer', { height: 48 }),
    'core/divider': block('core/divider', { style: 'dots' }),
    'core/image': block('core/image', { mediaId: LAKE.id, caption: text('Morning'), align: 'center', aspect: '4/3', rounded: true }),
    'core/gallery': block('core/gallery', {
      items: [
        { mediaId: LAKE.id, alt: 'Lake', caption: [] },
        { mediaId: HILLS.id, alt: '', caption: text('Hills') },
      ],
      columns: 4,
      gap: 'm',
    }),
    'core/video': block('core/video', { mediaId: CLIP.id, caption: text('A clip') }),
    'core/audio': block('core/audio', { mediaId: SONG.id }),
    'core/file': block('core/file', { mediaId: MANUAL.id, label: text('Router manual') }),
    'core/embed': block('core/embed', { url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', provider: 'youtube', embedId: 'aqz-KE-bpKQ', aspect: '4/3', caption: text('Film') }),
    'core/post-list': block('core/post-list', { layout: 'list', columns: 2, emptyText: text('No posts yet') }),
    'core/site-title': block('core/site-title', { tag: 'h1' }),
    'core/site-tagline': block('core/site-tagline', {}),
    'core/site-logo': block('core/site-logo', { width: 160 }),
    'core/navigation': block('core/navigation', { orientation: 'vertical', collapse: 'never', justify: 'end' }),
    'core/language-switcher': block('core/language-switcher', { style: 'dropdown' }),
    'core/search': block('core/search', { label: 'Find', buttonText: 'Go' }),
    'core/social-links': block('core/social-links', { links: [{ service: 'mastodon', url: 'https://example.com/@demo', label: '' }], size: 'l', style: 'pill' }),
    'core/pattern-ref': block('core/pattern-ref', { ref: '0b8e2f7c-58d4-4e83-9a7b-3c2f1e0d9a11' }),
  };
}

interface RootShape {
  tag: string;
  classes: string[];
  id: string | null;
  vars: Record<string, string>;
}

/** The root of the site's markup for a block. */
async function siteRoot(b: Block): Promise<RootShape | null> {
  const def = registry().get(b.type);
  if (def === undefined) throw new Error(b.type);
  const markup = (await def.render(b, renderContext(), EMPTY)).toString();
  const template = document.createElement('template');
  template.innerHTML = markup.trim();
  const root = template.content.firstElementChild;
  if (root === null) return null;
  const vars: Record<string, string> = {};
  for (const decl of (root.getAttribute('style') ?? '').split(';')) {
    const at = decl.indexOf(':');
    const name = decl.slice(0, at).trim();
    if (at > 0 && name.startsWith('--')) vars[name] = decl.slice(at + 1).trim();
  }
  return { tag: root.tagName.toLowerCase(), classes: [...root.classList].sort(), id: root.getAttribute('id'), vars };
}

/**
 * The root of the block on the canvas. The editor's own state classes are left out: what stays is every fo- class
 * and every class the site's root has (a className set in Advanced).
 */
function canvasRoot(el: HTMLElement, site: RootShape | null): RootShape {
  const varNames = Object.keys(site?.vars ?? {});
  const vars: Record<string, string> = {};
  for (const name of varNames) vars[name] = el.style.getPropertyValue(name).trim();
  return {
    tag: el.tagName.toLowerCase(),
    classes: [...el.classList].filter((c) => c.startsWith('fo-') || site?.classes.includes(c) === true).sort(),
    id: el.getAttribute('id'),
    vars,
  };
}

describe('the core edit modules', () => {
  it('cover the 31 core block types, one module per type', () => {
    expect(CORE_BLOCK_TYPES).toHaveLength(31);
    expect(Object.keys(coreEditModules).sort()).toEqual([...CORE_BLOCK_TYPES].sort());
    for (const [type, module] of Object.entries(coreEditModules)) expect(module.type).toBe(type);
  });

  it('have a sample for each type in this test', () => {
    expect(Object.keys(samples()).sort()).toEqual([...CORE_BLOCK_TYPES].sort());
  });
});

describe('Edit and render() root parity for all 31 blocks', () => {
  const types = [...CORE_BLOCK_TYPES].filter((t) => t !== 'core/pattern-ref');

  it.each(types)('%s', async (type) => {
    const b = samples()[type] as Block;
    const site = await siteRoot(b);
    expect(site, `${type} renders markup with the sample attributes`).not.toBeNull();
    const h = renderBlocks([b]);
    const el = h.el(b.id);
    const shape = canvasRoot(el, site);
    expect(shape).toEqual(site);
  });

  it('core/pattern-ref: render() has no element of its own; the canvas shows the server preview in the block root', async () => {
    const b = samples()['core/pattern-ref'] as Block;
    const def = registry().get(b.type);
    expect((await def?.render(b, renderContext(), EMPTY))?.toString()).toBe('');
    const h = renderBlocks([b]);
    expect(h.el(b.id).getAttribute('data-fo-preview')).toBe('core/pattern-ref');
  });
});
