// Attribute validation of the core blocks (PLAN 4.4, 4.9 step 5): defaults fill partial attributes, and a bad
// attribute fails with a path from the document to the attribute, the block's id and type, and a code under
// `server.validation.`.
import { describe, expect, it } from 'vitest';
import { CORE_BLOCK_TYPES, validateBlockAttrs } from '@folio/shared/blocks';
import { VALIDATION_CODES } from '@folio/shared/fields';
import type { Block, FolioDoc } from '@folio/shared/schema';
import { XSS_URLS } from '../fixtures/xss.js';
import { registry } from './ctx.js';

/** One bad attribute per block, the path below `attrs` it fails at and the code. */
const BAD: Record<string, { attrs: Record<string, unknown>; path: string; code: string }> = {
  'core/paragraph': { attrs: { dropCap: 'yes' }, path: 'dropCap', code: 'invalid_type' },
  'core/heading': { attrs: { level: 7 }, path: 'level', code: 'too_big' },
  'core/list': { attrs: { items: { type: 'table', content: [] } }, path: 'items.type', code: 'invalid_value' },
  'core/quote': { attrs: { variant: 'loud' }, path: 'variant', code: 'invalid_value' },
  'core/code': { attrs: { language: 'Java Script' }, path: 'language', code: 'invalid_format' },
  'core/table': { attrs: { rows: [[[], []], [[]]] }, path: 'rows[1]', code: 'invalid' },
  'core/html': { attrs: { html: 'x'.repeat(200_001) }, path: 'html', code: 'too_long' },
  'core/section': { attrs: { tag: 'main' }, path: 'tag', code: 'invalid_value' },
  'core/group': { attrs: { gridColumns: 7 }, path: 'gridColumns', code: 'too_big' },
  'core/columns': { attrs: { ratios: [1] }, path: 'ratios', code: 'too_few' },
  'core/column': { attrs: { vAlign: 'middle' }, path: 'vAlign', code: 'invalid_value' },
  'core/cover': { attrs: { overlay: 'red;background:url(x)' }, path: 'overlay', code: 'invalid_color' },
  'core/buttons': { attrs: { stack: 'tablet' }, path: 'stack', code: 'invalid_value' },
  'core/button': { attrs: { href: 'javascript:alert(1)' }, path: 'href', code: 'link_not_allowed' },
  'core/spacer': { attrs: { height: 401 }, path: 'height', code: 'too_big' },
  'core/divider': { attrs: { style: 'zigzag' }, path: 'style', code: 'invalid_value' },
  'core/image': { attrs: { alt: 'a'.repeat(501) }, path: 'alt', code: 'too_long' },
  'core/gallery': { attrs: { items: [{ mediaId: 0 }] }, path: 'items[0].mediaId', code: 'too_small' },
  'core/video': { attrs: { posterId: 1.5 }, path: 'posterId', code: 'invalid_type' },
  'core/audio': { attrs: { loop: 1 }, path: 'loop', code: 'invalid_type' },
  'core/file': { attrs: { label: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'javascript:x' } }] }] }, path: 'label[0].marks[0].attrs.href', code: 'link_not_allowed' },
  'core/embed': { attrs: { provider: 'myspace' }, path: 'provider', code: 'invalid_value' },
  'core/post-list': { attrs: { show: { image: true, rating: true } }, path: 'show', code: 'unrecognized_keys' },
  'core/site-title': { attrs: { tag: 'h2' }, path: 'tag', code: 'invalid_value' },
  'core/site-tagline': { attrs: { tagline: 'x' }, path: '', code: 'unrecognized_keys' },
  'core/site-logo': { attrs: { width: 20 }, path: 'width', code: 'too_small' },
  'core/navigation': { attrs: { collapse: 'sometimes' }, path: 'collapse', code: 'invalid_value' },
  'core/language-switcher': { attrs: { label: 'flag' }, path: 'label', code: 'invalid_value' },
  'core/search': { attrs: { buttonText: 'b'.repeat(51) }, path: 'buttonText', code: 'too_long' },
  'core/social-links': { attrs: { links: [{ service: 'x', url: 'javascript:alert(1)', label: '' }] }, path: 'links[0].url', code: 'link_not_allowed' },
  'core/pattern-ref': { attrs: { ref: 'not-a-uuid' }, path: 'ref', code: 'invalid_format' },
};

describe('core block attributes', () => {
  it('fill partial attributes with the defaults of 4.5', () => {
    for (const type of CORE_BLOCK_TYPES) {
      const def = registry.get(type)!;
      const parsed = def.attrs.safeParse({});
      expect(parsed.success, type).toBe(true);
      expect(parsed.data, type).toEqual(def.defaults());
    }
    const heading = registry.get('core/heading')!.attrs.parse({ text: [] });
    expect(heading).toEqual({ text: [], level: 2 });
    expect(registry.get('core/section')!.defaults()).toMatchObject({ width: 'full', innerWidth: 'content' });
    expect(registry.get('core/cover')!.defaults()).toMatchObject({ width: 'full', overlay: '#000000', overlayOpacity: 40 });
    expect(registry.get('core/post-list')!.defaults()).toMatchObject({
      show: { image: true, date: true, excerpt: true, author: false, categories: false, readMore: false },
    });
  });

  it('cover every block with a bad attribute case', () => {
    expect(Object.keys(BAD).sort()).toEqual([...CORE_BLOCK_TYPES].sort());
  });

  for (const [type, bad] of Object.entries(BAD)) {
    it(`${type}: a bad attribute fails with the path of the block`, () => {
      const target: Block = { id: 'b_bad0000001', type, attrs: bad.attrs };
      const doc: FolioDoc = {
        v: 1,
        blocks: [
          { id: 'b_ok00000001', type: 'core/paragraph', attrs: {} },
          { id: 'b_ok00000002', type: 'core/group', attrs: {}, inner: [target] },
        ],
      };
      const result = validateBlockAttrs(doc, registry);
      expect(result.ok).toBe(false);
      if (result.ok) return;
      const issue = result.issues.find((i) => i.blockId === 'b_bad0000001');
      expect(issue, JSON.stringify(result.issues)).toBeDefined();
      const base = 'doc.blocks[1].inner[0].attrs';
      expect(issue).toMatchObject({
        path: bad.path === '' ? base : bad.path.startsWith('[') ? `${base}${bad.path}` : `${base}.${bad.path}`,
        code: bad.code,
        type,
      });
      expect(VALIDATION_CODES as readonly string[]).toContain(issue!.code);
      expect(result.issues.every((i) => i.blockId === 'b_bad0000001')).toBe(true);
    });
  }

  it('refuses style attributes a block does not support, and bad style values', () => {
    const r1 = validateBlockAttrs([{ id: 'b_bad0000001', type: 'core/paragraph', attrs: { width: 'wide' } }], registry);
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.issues[0]).toMatchObject({ path: 'doc.blocks[0].attrs', code: 'unrecognized_keys' });
    const r2 = validateBlockAttrs(
      [{ id: 'b_bad0000001', type: 'core/group', attrs: { className: 'a" onclick="x', color: { text: 'red;x' }, spacing: { padding: ['m', 'm', 'm', 'huge'] } } }],
      registry,
      { basePath: 'part' },
    );
    expect(r2.ok).toBe(false);
    if (!r2.ok) {
      expect(r2.issues.map((i) => [i.path, i.code])).toEqual(
        expect.arrayContaining([
          ['part.blocks[0].attrs.className', 'invalid_class_name'],
          ['part.blocks[0].attrs.color.text', 'invalid_color'],
          ['part.blocks[0].attrs.spacing.padding[3]', 'invalid_value'],
        ]),
      );
    }
  });

  it('refuses every unsafe link in link attributes', () => {
    for (const url of XSS_URLS) {
      const r = validateBlockAttrs(
        [
          { id: 'b_bad0000001', type: 'core/button', attrs: { href: url } },
          { id: 'b_bad0000002', type: 'core/image', attrs: { linkTo: 'custom', href: url } },
        ],
        registry,
      );
      expect(r.ok, url).toBe(false);
      if (!r.ok) expect(r.issues.map((i) => i.code)).toEqual(['link_not_allowed', 'link_not_allowed']);
    }
  });

  it('accepts a valid document and returns it with defaults filled in', () => {
    const result = validateBlockAttrs(
      {
        v: 1,
        blocks: [
          {
            id: 'b_ok00000001',
            type: 'core/columns',
            attrs: { ratios: [2, 1] },
            inner: [
              { id: 'b_ok00000002', type: 'core/column', attrs: {}, inner: [{ id: 'b_ok00000003', type: 'core/heading', attrs: { level: 3 } }] },
              { id: 'b_ok00000004', type: 'core/column', attrs: {}, inner: [] },
            ],
          },
          { id: 'b_ok00000005', type: 'acme/unknown', attrs: { anything: true } },
        ],
      },
      registry,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.blocks[0]?.attrs).toMatchObject({ ratios: [2, 1], gap: 'l', stackBelow: 'mobile', vAlign: 'top', reverseOnStack: false });
    expect(result.blocks[0]?.inner?.[0]?.inner?.[0]?.attrs).toEqual({ text: [], level: 3 });
    expect(result.blocks[1]?.attrs).toEqual({ anything: true });
  });

  it('reports a block whose migration is missing as invalid_version', () => {
    const def = registry.get('core/heading')!;
    const v2 = { ...def, version: 2, migrations: [] };
    const r = validateBlockAttrs([{ id: 'b_bad0000001', type: 'core/heading', attrs: {} }], { get: (t: string) => (t === 'core/heading' ? v2 : undefined) });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.issues[0]).toMatchObject({ path: 'doc.blocks[0].attrs', code: 'invalid_version', vars: { from: 1 }, blockId: 'b_bad0000001' });
  });
});
