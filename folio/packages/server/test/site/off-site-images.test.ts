// Images from other sites (PLAN 4.5, 4.8, 14.6, 14.9): a page makes readers' browsers load no image from another
// host. A `core/image` with an `externalUrl` is refused on save with a 422 that names the block and renders nothing
// if one was stored before; the `post` sanitizer keeps only images with a path on this site; and the site's CSP
// allows images from the site and data: URIs only.
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Block } from '@folio/shared/schema';
import { t } from '../../src/i18n/catalogs.js';
import { HttpError } from '../../src/runtime/errors.js';
import { ADMIN_PASSWORD, signIn } from '../support.js';
import { block, doc, paragraph, pathOf, siteFixture, type SiteFixture } from './helpers.js';

const TRACKER = 'https://tracker.example.com/pixel.gif';

let f: SiteFixture;
beforeEach(async () => {
  f = await siteFixture();
});
afterEach(() => f.close());

function column(...inner: Block[]): Block {
  return { ...block('core/column', {}), inner };
}

describe('a core/image with an outside address', () => {
  it('is refused on save with a 422 that names the block and the field', async () => {
    const { agent, csrf } = await signIn(f.site, 'keeper', ADMIN_PASSWORD);
    const created = await agent.post('/api/v1/posts').set('X-Folio-CSRF', csrf).send({ type: 'post', title: 'Outside' });
    expect(created.status).toBe(201);
    const image = block('core/image', { externalUrl: TRACKER, alt: 'A pixel' });
    const columns: Block = { ...block('core/columns', { ratios: [1, 1] }), inner: [column(paragraph('Left')), column(image)] };
    const res = await agent
      .patch(`/api/v1/posts/${created.body.id}`)
      .set('X-Folio-CSRF', csrf)
      .set('If-Match', String(created.body.version))
      .send({ doc: doc(paragraph('Intro'), columns) });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('validation_failed');
    // The message of its own key, not the generic "This value is not allowed." of server.validation.invalid_value.
    const key = 'content.validation.external_image_not_allowed';
    const message = t('admin', 'en', key);
    expect(message).not.toBe(key);
    expect(message).not.toBe(t('admin', 'en', 'server.validation.invalid_value'));
    expect(res.body.error.details).toEqual([
      expect.objectContaining({ path: 'doc.blocks[1].inner[1].inner[0].attrs.externalUrl', blockId: image.id, message }),
    ]);
  });

  it('is refused for every role and every address, and an image with no address saves', async () => {
    const editor = await f.user('editor');
    for (const url of [TRACKER, 'http://cdn.example.com/a.jpg', '/uploads/2026/01/a.jpg', 'data:image/gif;base64,R0lGODlhAQABAAAAACw=']) {
      for (const as of [f.admin, editor]) {
        const err = await f.save({ title: 'Image', doc: doc(block('core/image', { mediaId: null, externalUrl: url })) }, as).catch((e: unknown) => e);
        expect(err, url).toBeInstanceOf(HttpError);
        expect((err as HttpError).status).toBe(422);
      }
    }
    const empty = await f.save({ title: 'Empty image', doc: doc(block('core/image', { mediaId: null, externalUrl: '' })) });
    expect(empty.post.doc.blocks[0]?.type).toBe('core/image');
  });

  it('renders nothing when a document stored before the rule has one', async () => {
    const saved = await f.save({ title: 'Older post', doc: doc(paragraph('Before the picture.')) });
    const old = doc(paragraph('Before the picture.'), block('core/image', { externalUrl: TRACKER, alt: 'A pixel', caption: [{ type: 'text', text: 'Seen' }] }));
    f.site.db.prepare('UPDATE posts SET doc = ? WHERE id = ?').run(JSON.stringify(old), saved.post.id);
    const page = await request(f.app).get(pathOf(saved));
    expect(page.status).toBe(200);
    expect(page.text).toContain('Before the picture.');
    expect(page.text).not.toContain('tracker.example.com');
    expect(page.text).not.toContain('fo-image');
  });
});

describe('html blocks', () => {
  it('lose images from other sites when saved without unfiltered_html, and keep the ones on this site', async () => {
    const editor = await f.user('editor');
    const markup = `<p>Local <img src="/uploads/2026/01/bread.jpg" alt="Bread"> and outside <img src="${TRACKER}" alt=""></p><img src="//cdn.example.com/a.jpg">`;
    const saved = await f.save({ title: 'Markup', doc: doc(block('core/html', { html: markup })) }, editor);
    expect(saved.post.doc.blocks[0]?.attrs['html']).toBe('<p>Local <img src="/uploads/2026/01/bread.jpg" alt="Bread" /> and outside </p>');
    expect(saved.warnings).toEqual([expect.objectContaining({ code: 'html_sanitized' })]);
  });

  it('render without them when an untrusted block was stored before the rule', async () => {
    const saved = await f.save({ title: 'Older markup', doc: doc(paragraph('Text.')) });
    const old = doc(block('core/html', { html: `<p>Hello <img src="${TRACKER}" alt=""></p>`, trusted: false }));
    f.site.db.prepare('UPDATE posts SET doc = ? WHERE id = ?').run(JSON.stringify(old), saved.post.id);
    const page = await request(f.app).get(pathOf(saved));
    expect(page.text).toContain('<p>Hello </p>');
    expect(page.text).not.toContain('tracker.example.com');
  });
});

describe('the site CSP', () => {
  it('allows images from the site and data: URIs only', async () => {
    const saved = await f.save({ title: 'Plain', doc: doc(paragraph('Text.')) });
    const page = await request(f.app).get(pathOf(saved));
    const policy = String(page.headers['content-security-policy'] ?? '');
    expect(policy.split(';').map((d) => d.trim()).find((d) => d.startsWith('img-src'))).toBe("img-src 'self' data:");
  });
});
