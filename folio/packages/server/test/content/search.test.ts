// Search over posts (PLAN 13.8) and the link picker route (7.4): title weighs more than the text, only published
// posts of searchable types in the asked language, prefix match on the last word, protected posts left out.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { searchPosts } from '../../src/content/search.js';
import { contentSite, docOf, get, makePost, paragraph, type ContentSite } from './helpers.js';

let cs: ContentSite;

beforeEach(async () => {
  cs = await contentSite();
});
afterEach(() => cs.site.close());

describe('searchPosts', () => {
  it('ranks title matches first and finds prefixes of the last word', async () => {
    const inText = await makePost(cs.admin, { title: 'Weekend', status: 'published', doc: docOf(paragraph('We sailed to the lighthouse.')) });
    const inTitle = await makePost(cs.admin, { title: 'Lighthouse walk', status: 'published', doc: docOf(paragraph('A short walk.')) });
    await makePost(cs.admin, { title: 'Lighthouse draft', doc: docOf(paragraph('lighthouse')) });
    await makePost(cs.admin, { title: 'Lighthouse secret', status: 'published', password: 'hush' });
    const { hits, total } = searchPosts(cs.site.db, { q: 'lightho', lang: 'en', types: ['post', 'page'] });
    expect(total).toBe(2);
    expect(hits.map((h) => h.row.id)).toEqual([inTitle.id, inText.id]);
    expect(searchPosts(cs.site.db, { q: 'lighthouse', lang: 'sv', types: ['post'] }).total).toBe(0);
    expect(searchPosts(cs.site.db, { q: 'lighthouse', lang: 'en', types: ['page'] }).total).toBe(0);
    expect(searchPosts(cs.site.db, { q: '   ', lang: 'en', types: ['post'] }).total).toBe(0);
  });

  it('follows edits and deletes through the index', async () => {
    const p = await makePost(cs.admin, { title: 'Ferry times', status: 'published' });
    expect(searchPosts(cs.site.db, { q: 'ferry', lang: 'en', types: ['post'] }).total).toBe(1);
    cs.site.db.prepare('DELETE FROM posts WHERE id = ?').run(p.id);
    expect(searchPosts(cs.site.db, { q: 'ferry', lang: 'en', types: ['post'] }).total).toBe(0);
  });
});

describe('GET /api/v1/search', () => {
  it('returns link picker rows, latest first without a query', async () => {
    const page = await makePost(cs.admin, { title: 'Opening hours', status: 'published' }, 'page');
    const article = await makePost(cs.admin, { title: 'Hours changed', status: 'published' });
    await makePost(cs.admin, { title: 'Hours draft' });
    const found = await get(cs.admin, '/api/v1/search?q=hours');
    expect(found.status).toBe(200);
    expect(found.body.map((r: { id: number }) => r.id).sort()).toEqual([page.id, article.id].sort());
    expect(found.body.find((r: { id: number }) => r.id === page.id)).toEqual({
      id: page.id,
      type: 'page',
      title: 'Opening hours',
      link: 'http://127.0.0.1/opening-hours/',
      lang: 'en',
      translationGroup: page.translationGroup,
    });
    const pagesOnly = await get(cs.admin, '/api/v1/search?q=hours&type=page');
    expect(pagesOnly.body.map((r: { id: number }) => r.id)).toEqual([page.id]);
    const latest = await get(cs.admin, '/api/v1/search');
    expect(latest.body[0].id).toBe(article.id);
    expect((await get(cs.admin, '/api/v1/search?type=recipe')).status).toBe(404);
  });
});
