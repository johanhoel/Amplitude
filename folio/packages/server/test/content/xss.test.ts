// Markup and script through every field a post takes (PLAN 4.8, 14.2): titles and excerpts stay text, html blocks
// are sanitized unless the saver holds unfiltered_html, a client's `trusted` is ignored, links and embeds are
// checked, slugs and layouts are cleaned or refused, meta must be registered, and previews, the sanitize route,
// search snippets and embed resolution apply the same rules.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Post } from '@folio/shared/hooks';
import { BlockRegistry } from '@folio/shared/registry';
import { checkDocument } from '../../src/content/doc.js';
import { readPreviewToken } from '../../src/content/preview.js';
import { ftsQuery, highlightSnippet, searchPosts } from '../../src/content/search.js';
import { blockId, contentSite, docOf, get, htmlBlock, makePost, paragraph, patch, post, type ContentSite } from './helpers.js';

let cs: ContentSite;

beforeEach(async () => {
  cs = await contentSite();
});
afterEach(() => cs.site.close());

const SCRIPT = '<script>alert(1)</script>';

describe('text fields', () => {
  it('stores titles, excerpts and passwords as text and never interprets them', async () => {
    const p = await makePost(cs.admin, { title: `${SCRIPT}<b>Bold</b>`, excerpt: `<img src=x onerror=alert(1)>` });
    expect(p.title).toBe(`${SCRIPT}<b>Bold</b>`);
    expect(p.excerpt).toBe('<img src=x onerror=alert(1)>');
    const row = cs.site.db.prepare('SELECT content_text FROM posts WHERE id = ?').get(p.id) as { content_text: string };
    expect(row.content_text).toBe('');
  });

  it('cleans a typed slug of markup', async () => {
    const p = await makePost(cs.admin, { title: 'Slug', slug: `${SCRIPT}"><svg onload=1>`, status: 'published' });
    expect(p.slug).toMatch(/^[a-z0-9-]+$/);
    expect(p.link).not.toMatch(/[<>"]/);
  });

  it('refuses layouts, taxonomies and meta keys outside their patterns', async () => {
    const p = await makePost(cs.admin, { title: 'Fields' });
    const layout = await patch(cs.admin, p.id, p.version, { layout: '"><script>' });
    expect(layout.status).toBe(422);
    expect(layout.body.error.details[0].path).toBe('layout');
    expect((await patch(cs.admin, p.id, p.version, { terms: { '<x>': [1] } })).status).toBe(422);
    const meta = await patch(cs.admin, p.id, p.version, { meta: { '<script>': 'x' } });
    expect(meta.status).toBe(422);
  });
});

describe('html blocks', () => {
  it('sanitizes for people without unfiltered_html, with a warning, and ignores a sent trusted flag', async () => {
    const editor = await cs.as('editor');
    const block = htmlBlock(`<p onclick="steal()">Hi</p>${SCRIPT}<iframe src="https://evil.example/"></iframe>`, { trusted: true });
    const p = await makePost(editor, { title: 'Markup' });
    const res = await patch(editor, p.id, p.version, { doc: docOf(block) });
    expect(res.status).toBe(200);
    const saved = (res.body.post as Post).doc.blocks[0];
    expect(saved?.attrs['trusted']).toBe(false);
    expect(saved?.attrs['html']).toBe('<p>Hi</p>');
    expect(res.body.warnings).toEqual([
      { code: 'html_sanitized', message: 'Some code in an HTML block was removed because it is not allowed.', blockId: block.id },
    ]);
  });

  it('keeps html as written for administrators and marks it trusted', async () => {
    const block = htmlBlock(`<div data-widget="1">${SCRIPT}</div>`);
    const p = await makePost(cs.admin, { title: 'Trusted', doc: docOf(block) });
    expect(p.doc.blocks[0]?.attrs).toEqual({ html: `<div data-widget="1">${SCRIPT}</div>`, trusted: true });
  });

  it('keeps an unchanged trusted block trusted when someone else saves, and drops trust once they change it', async () => {
    const block = htmlBlock('<script src="/widget.js"></script>');
    const p = await makePost(cs.admin, { title: 'Shared page', doc: docOf(block, paragraph('Text')) });
    const editor = await cs.as('editor');
    const same = await patch(editor, p.id, p.version, { doc: docOf({ ...block, attrs: { html: block.attrs['html'], trusted: false } }, paragraph('Edited')) });
    expect(same.status).toBe(200);
    expect(same.body.post.doc.blocks[0].attrs).toEqual({ html: '<script src="/widget.js"></script>', trusted: true });
    expect(same.body.warnings).toEqual([]);

    const changed = await patch(editor, p.id, same.body.post.version, { doc: docOf(htmlBlock('<script src="/other.js"></script>', {}, block.id)) });
    expect(changed.body.post.doc.blocks[0].attrs).toEqual({ html: '', trusted: false });
  });

  it('applies the same rules to block types that are not registered', () => {
    const block = htmlBlock(`<b>x</b>${SCRIPT}`, { trusted: true });
    const { doc, warnings } = checkDocument({ doc: docOf(block), registry: new BlockRegistry(), previousDoc: null, unfilteredHtml: false });
    expect(doc.blocks[0]?.attrs).toEqual({ html: '<b>x</b>', trusted: false });
    expect(warnings).toHaveLength(1);
    const link = { id: blockId(), type: 'plugin/card', attrs: { cta: { href: 'javascript:alert(1)' } } };
    expect(() => checkDocument({ doc: docOf(link), registry: new BlockRegistry(), previousDoc: null, unfilteredHtml: true })).toThrow();
  });
});

describe('links, marks and embeds', () => {
  it('refuses javascript: and data: links in rich text with link_not_allowed', async () => {
    const p = await makePost(cs.admin, { title: 'Links' });
    const block = {
      id: blockId(),
      type: 'core/paragraph',
      attrs: { text: [{ type: 'text', text: 'click', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }] },
    };
    const res = await patch(cs.admin, p.id, p.version, { doc: docOf(block) });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('link_not_allowed');
    expect(res.body.error.details[0]).toMatchObject({ path: 'doc.blocks[0].attrs.text[0].marks[0].attrs.href', blockId: block.id });
  });

  it('refuses unsafe href attributes in any shape, including disguised schemes', async () => {
    const p = await makePost(cs.admin, { title: 'Buttons' });
    for (const href of ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'java\tscript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'vbscript:x']) {
      const block = { id: blockId(), type: 'core/button', attrs: { text: [{ type: 'text', text: 'Go' }], href } };
      const res = await patch(cs.admin, p.id, p.version, { doc: docOf(block) });
      expect(res.status, href).toBe(422);
      expect(res.body.error).toMatchObject({ code: 'link_not_allowed', details: [{ path: 'doc.blocks[0].attrs.href', blockId: block.id }] });
    }
    const safe = { id: blockId(), type: 'core/button', attrs: { text: [{ type: 'text', text: 'Go' }], href: 'https://example.org/a?b=1' } };
    expect((await patch(cs.admin, p.id, p.version, { doc: docOf(safe) })).status).toBe(200);
  });

  it('refuses marks a field does not allow', async () => {
    const p = await makePost(cs.admin, { title: 'Marks' });
    const block = { id: blockId(), type: 'core/paragraph', attrs: { text: [{ type: 'text', text: 'x', marks: [{ type: 'strike' }] }] } };
    const res = await patch(cs.admin, p.id, p.version, { doc: docOf(block) });
    expect(res.status).toBe(422);
    expect(res.body.error.details[0]).toMatchObject({ path: 'doc.blocks[0].attrs.text[0].marks[0].type', message: 'This formatting is not allowed here.' });
  });

  it('derives provider and id from the embed URL and refuses other sites', async () => {
    const p = await makePost(cs.admin, { title: 'Embeds' });
    const forged = {
      id: blockId(),
      type: 'core/embed',
      attrs: { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', provider: 'vimeo', embedId: '"><script>alert(1)</script>' },
    };
    const ok = await patch(cs.admin, p.id, p.version, { doc: docOf(forged) });
    expect(ok.status).toBe(200);
    expect(ok.body.post.doc.blocks[0].attrs).toMatchObject({ provider: 'youtube', embedId: 'dQw4w9WgXcQ' });

    const other = { id: blockId(), type: 'core/embed', attrs: { url: 'https://evil.example/player?id=1' } };
    const res = await patch(cs.admin, p.id, ok.body.post.version, { doc: docOf(other) });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('embed_provider_not_allowed');
    expect(res.body.error.details[0]).toMatchObject({ path: 'doc.blocks[0].attrs.url', blockId: other.id });
  });

  it('resolves embed URLs and iframe snippets, and refuses the rest', async () => {
    const yt = await get(cs.admin, '/api/v1/embed/resolve?url=' + encodeURIComponent('https://youtu.be/dQw4w9WgXcQ'));
    expect(yt.status).toBe(200);
    expect(yt.body).toMatchObject({ provider: 'youtube', embedId: 'dQw4w9WgXcQ', aspect: '16/9' });
    expect(yt.body.src).toMatch(/^https:\/\/www\.youtube-nocookie\.com\//);
    const snippet =
      '<iframe width="425" height="350" src="https://www.openstreetmap.org/export/embed.html?bbox=10.7%2C59.9%2C10.8%2C59.95&amp;layer=mapnik"></iframe>';
    const map = await get(cs.admin, '/api/v1/embed/resolve?url=' + encodeURIComponent(snippet));
    expect(map.status).toBe(200);
    expect(map.body.provider).toBe('openstreetmap');
    for (const url of ['javascript:alert(1)', 'https://evil.example/embed', '<iframe src="javascript:alert(1)"></iframe>']) {
      const res = await get(cs.admin, '/api/v1/embed/resolve?url=' + encodeURIComponent(url));
      expect(res.status, url).toBe(422);
      expect(res.body.error.code).toBe('embed_provider_not_allowed');
    }
  });
});

describe('previews, sanitize and search', () => {
  it('stores a preview with the document as a save would, behind a hashed one-hour token', async () => {
    const editor = await cs.as('editor');
    const p = await makePost(editor, { title: 'Preview me' });
    const block = htmlBlock(`<p>Seen</p>${SCRIPT}`, { trusted: true });
    const res = await post(editor, `/api/v1/posts/${p.id}/preview`, { title: SCRIPT, excerpt: '', doc: docOf(block), meta: {}, layout: 'default' });
    expect(res.status).toBe(200);
    expect(res.body.url).toMatch(/^\/preview\/[A-Za-z0-9_-]{43}$/);
    expect(res.body.expiresAt - Date.now()).toBeGreaterThan(3500_000);
    const token = String(res.body.url).slice('/preview/'.length);
    const stored = cs.site.db.prepare('SELECT token_hash FROM preview_tokens').get() as { token_hash: Buffer };
    expect(stored.token_hash.toString('utf8')).not.toContain(token);
    const preview = readPreviewToken(cs.site.db, token);
    expect(preview?.postId).toBe(p.id);
    expect(preview?.payload.doc.blocks[0]?.attrs).toEqual({ html: '<p>Seen</p>', trusted: false });
    expect(readPreviewToken(cs.site.db, token, Date.now() + 3601_000)).toBeNull();
    expect(readPreviewToken(cs.site.db, 'not-a-token')).toBeNull();

    const bad = await post(editor, `/api/v1/posts/${p.id}/preview`, {
      title: '',
      excerpt: '',
      doc: docOf({ id: blockId(), type: 'core/button', attrs: { text: [], href: 'javascript:alert(1)' } }),
      meta: {},
      layout: 'default',
    });
    expect(bad.status).toBe(422);
  });

  it('sanitizes html for the html block preview', async () => {
    const res = await post(cs.admin, '/api/v1/sanitize', { html: `<a href="javascript:alert(1)" onmouseover="x()">a</a>${SCRIPT}` });
    expect(res.status).toBe(200);
    expect(res.body.html).not.toMatch(/script|javascript|onmouseover/i);
  });

  it('escapes search snippets before marking matches', async () => {
    await makePost(cs.admin, { title: 'Guide', status: 'published', doc: docOf(paragraph('<b>harbour</b> & boats')) });
    const { hits } = searchPosts(cs.site.db, { q: 'harbour', lang: 'en', types: ['post'] });
    expect(hits).toHaveLength(1);
    expect(hits[0]?.snippet).toContain('&lt;b&gt;<mark>harbour</mark>&lt;/b&gt; &amp; boats');
    expect(highlightSnippet('\u0002<i>\u0003 \u0002')).toBe('<mark>&lt;i&gt;</mark> ');
  });

  it('never passes FTS syntax through', () => {
    expect(ftsQuery('harbour OR "boats" NEAR(x) col:val *')).toBe('"harbour" "OR" "boats" "NEAR" "x" "col" "val"*');
    expect(ftsQuery('"')).toBeNull();
    expect(ftsQuery('a'.repeat(300))).toBe(`"${'a'.repeat(100)}"*`);
  });
});
