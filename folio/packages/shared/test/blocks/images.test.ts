// Responsive images of core/image, core/gallery and core/cover (PLAN 4.5, 13.6, templates.md 2.6): srcset with one
// entry per generated size, sizes from the slot, width and height, the eager first image-like block, <picture> for
// extra formats and object-position from the focal point.
import { describe, expect, it } from 'vitest';
import { sizesFor, slotFor } from '@folio/shared/blocks';
import type { Block } from '@folio/shared/schema';
import { MEDIA, block, makeCtx, render } from './ctx.js';

const img = (attrs: Record<string, unknown> = {}) => block('core/image', { mediaId: 1, ...attrs });

function attr(markup: string, name: string, nth = 0): string | undefined {
  const all = [...markup.matchAll(new RegExp(`<img\\b[^>]*?\\s${name}="([^"]*)"`, 'g'))];
  return all[nth]?.[1];
}

function imgs(markup: string): string[] {
  return [...markup.matchAll(/<img\b[^>]*>/g)].map((m) => m[0]);
}

describe('image sizes from the slot', () => {
  it('match the placements of templates.md 2.6 with a 72rem wide width', async () => {
    const cover = block('core/cover', { mediaId: 1 }, []);
    expect(attr(await render(cover), 'sizes')).toBe('100vw');

    expect(attr(await render(img({ width: 'wide' })), 'sizes')).toBe('(min-width: 72rem) 72rem, 100vw');
    expect(attr(await render(img()), 'sizes')).toBe('(min-width: 42rem) 42rem, 100vw');

    const split = (stackBelow: string) =>
      block('core/section', { innerWidth: 'wide' }, [
        block('core/columns', { ratios: [1, 1], stackBelow }, [block('core/column', {}, [img()]), block('core/column', {}, [])]),
      ]);
    expect(attr(await render(split('mobile')), 'sizes')).toBe('(min-width: 72rem) 36rem, (min-width: 600px) 50vw, 100vw');
    expect(attr(await render(split('tablet')), 'sizes')).toBe('(min-width: 72rem) 36rem, (min-width: 1024px) 50vw, 100vw');

    const row = block('core/columns', { ratios: [1, 1, 1], width: 'wide' }, [
      block('core/column', {}, [img()]),
      block('core/column', {}, []),
      block('core/column', {}, []),
    ]);
    expect(attr(await render(row), 'sizes')).toBe('(min-width: 72rem) 24rem, (min-width: 600px) 33vw, 100vw');

    const gallery = (columns: number) => block('core/gallery', { items: [{ mediaId: 1 }], columns, width: 'wide' });
    expect(attr(await render(gallery(3)), 'sizes')).toBe('(min-width: 72rem) 24rem, (min-width: 600px) 33vw, 100vw');
    expect(attr(await render(gallery(2)), 'sizes')).toBe('(min-width: 72rem) 36rem, (min-width: 600px) 50vw, 100vw');
  });

  it('follow uneven ratios, grids and full-width sections', async () => {
    const uneven = block('core/columns', { ratios: [2, 1] }, [block('core/column', {}, []), block('core/column', {}, [img()])]);
    expect(attr(await render(uneven), 'sizes')).toBe('(min-width: 42rem) 14rem, (min-width: 600px) 33vw, 100vw');

    const grid = block('core/group', { layout: 'grid', gridColumns: 4, width: 'full' }, [img()]);
    // Past 4800px a quarter of the viewport is wider than the 1200px file the image shows at.
    expect(attr(await render(grid), 'sizes')).toBe('(min-width: 4800px) 1200px, (min-width: 1024px) 25vw, (min-width: 600px) 50vw, 100vw');

    const full = block('core/section', { innerWidth: 'full' }, [img()]);
    expect(attr(await render(full), 'sizes')).toBe('(min-width: 1200px) 1200px, 100vw');
  });

  it('stop at the file width for an image shown at its own size', async () => {
    const small = await render(img({ size: 'medium', width: 'wide' }));
    expect(attr(small, 'sizes')).toBe('(min-width: 600px) 600px, 100vw');
    expect(attr(small, 'width')).toBe('600');
    // A cropped image fills its box, so it takes the whole slot.
    expect(attr(await render(img({ size: 'medium', width: 'wide', aspect: '1/1' })), 'sizes')).toBe('(min-width: 72rem) 72rem, 100vw');
  });

  it('builds the same string from a slot', () => {
    const b = img();
    const ctx = makeCtx({ root: [b] });
    expect(sizesFor(slotFor(b, ctx))).toBe('(min-width: 42rem) 42rem, 100vw');
    expect(sizesFor({ cap: null, desktop: 0.5, tablet: 0.5, mobile: 1 })).toBe('(min-width: 600px) 50vw, 100vw');
  });
});

describe('image markup', () => {
  it('writes srcset with every generated size and the original, width and height of the src file', async () => {
    const out = await render(img());
    expect(attr(out, 'src')).toBe('/uploads/2026/03/harbor-1200.jpg');
    expect(attr(out, 'srcset')).toBe(
      '/uploads/2026/03/harbor-600.jpg 600w, /uploads/2026/03/harbor-1200.jpg 1200w, /uploads/2026/03/harbor-1920.jpg 1920w, /uploads/2026/03/harbor.jpg 2400w',
    );
    expect(attr(out, 'width')).toBe('1200');
    expect(attr(out, 'height')).toBe('800');
    expect(attr(out, 'decoding')).toBe('async');
    expect(attr(out, 'alt')).toBe('Alt of harbor');
  });

  it('loads the first image-like block of the document eagerly and every later one lazily', async () => {
    const blocks: Block[] = [
      block('core/paragraph', {}),
      block('core/group', {}, [block('core/gallery', { items: [{ mediaId: 2 }, { mediaId: 3 }] })]),
      img(),
      block('core/cover', { mediaId: 1 }, [img()]),
    ];
    const tags = imgs(await render(blocks));
    expect(tags).toHaveLength(5);
    expect(tags[0]).toContain('loading="eager" fetchpriority="high"');
    for (const tag of tags.slice(1)) {
      expect(tag).toContain('loading="lazy"');
      expect(tag).not.toContain('fetchpriority');
    }
  });

  it('counts a cover before the image inside it, although containers render their children first', async () => {
    const tags = imgs(await render([block('core/cover', { mediaId: 1 }, [img()])]));
    expect(tags[0]).toContain('class="fo-cover-img"');
    expect(tags[0]).toContain('loading="eager"');
    expect(tags[1]).toContain('loading="lazy"');
  });

  it('loads every image lazily once the page showed one (a featured image)', async () => {
    const b = img();
    const ctx = makeCtx({ root: [b] });
    ctx.firstImageDone = true;
    const { renderDocument } = await import('@folio/shared/render');
    expect((await renderDocument([b], ctx)).value).toContain('loading="lazy"');
  });

  it('writes a <picture> with one <source> per format when imageSources returns sources', async () => {
    const out = await render(img(), { withSources: true });
    expect(out).toMatch(/^<figure class="fo-image"><picture><source type="image\/avif" srcset="[^"]+\.avif 600w, [^"]+" sizes="\(min-width: 42rem\) 42rem, 100vw"><img /);
    expect(out).toContain('</picture></figure>');
  });

  it('marks images not draggable in the editor', async () => {
    expect(await render(img(), { mode: 'editor' })).toContain('draggable="false"');
    expect(await render(img())).not.toContain('draggable');
  });

  it('uses the block alt, else the media alt, and an empty alt for decorative images', async () => {
    expect(attr(await render(img({ alt: 'Boats in the harbor' })), 'alt')).toBe('Boats in the harbor');
    expect(attr(await render(img({ alt: 'Ignored', decorative: true })), 'alt')).toBe('');
    expect(attr(await render(block('core/cover', { mediaId: 1 }, [])), 'alt')).toBe('');
  });
});

describe('focal points', () => {
  it('crop a cover around its own focal point, else the media point, else the center', async () => {
    expect(attr(await render(block('core/cover', { mediaId: 1, focal: { x: 0.1, y: 0.9 } }, [])), 'style')).toBe('object-position:10% 90%');
    expect(attr(await render(block('core/cover', { mediaId: 1 }, [])), 'style')).toBe('object-position:30% 70%');
    expect(attr(await render(block('core/cover', { mediaId: 2 }, [])), 'style')).toBe('object-position:50% 50%');
  });

  it('crop images with an aspect and cropped gallery items around the media point', async () => {
    expect(attr(await render(img({ aspect: '4/3' })), 'style')).toBe('object-position:30% 70%');
    expect(attr(await render(img()), 'style')).toBeUndefined();
    const gallery = block('core/gallery', { items: [{ mediaId: 3 }] });
    expect(attr(await render(gallery), 'style')).toBe('object-position:50% 20%');
    expect(attr(await render(block('core/gallery', { items: [{ mediaId: 3 }], crop: false })), 'style')).toBeUndefined();
  });
});

describe('external images', () => {
  it('render nothing for an externalUrl, https or not: readers load no image from another site', async () => {
    for (const url of ['https://cdn.folio.test/a.jpg', 'http://cdn.folio.test/a.jpg', '/uploads/a.jpg', 'data:image/png;base64,AAAA', 'javascript:alert(1)']) {
      expect(await render(block('core/image', { externalUrl: url, alt: 'A', caption: [{ type: 'text', text: 'Old' }] })), url).toBe('');
    }
  });

  it('leave the eager first image to the next image from the library', async () => {
    const out = await render([block('core/image', { externalUrl: 'https://cdn.folio.test/a.jpg' }), block('core/image', { mediaId: 1 })]);
    expect(out).toContain('loading="eager"');
    expect(out).not.toContain('cdn.folio.test');
  });

  it('prefer the media item when both are set', async () => {
    const out = await render(block('core/image', { mediaId: 1, externalUrl: 'https://cdn.folio.test/a.jpg' }));
    expect(out).toContain(`src="/uploads/2026/03/harbor-1200.jpg"`);
    expect(out).not.toContain('cdn.folio.test');
    expect(MEDIA[1]?.sizes['large']?.width).toBe(1200);
  });
});
