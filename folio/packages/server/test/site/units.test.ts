// The template hierarchy (PLAN 8.5), the permalink structure (8.2) and post queries with their read rule (6.3, 7.3).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setOption } from '../../src/db/options.js';
import { pickView, templateCandidates } from '../../src/site/hierarchy.js';
import { compileStructure, matchStructure, pagedPath, searchPath, withTrailing } from '../../src/site/permalinks.js';
import { canReadRow, queryRows, statusAccess } from '../../src/site/query.js';
import { doc, paragraph, siteFixture, type SiteFixture } from './helpers.js';

describe('templateCandidates (8.5)', () => {
  it('lists the candidates of every request in order', () => {
    expect(templateCandidates({ kind: 'front-page', page: null })).toEqual(['front-page', 'home', 'index']);
    expect(templateCandidates({ kind: 'front-page', page: { id: 4, slug: 'welcome' } })).toEqual([
      'front-page',
      'page-welcome',
      'page-4',
      'page',
      'singular',
      'index',
    ]);
    expect(templateCandidates({ kind: 'home' })).toEqual(['home', 'index']);
    expect(templateCandidates({ kind: 'single', type: 'post', slug: 'harbour' })).toEqual(['single-post-harbour', 'single-post', 'single', 'singular', 'index']);
    expect(templateCandidates({ kind: 'page', id: 7, slug: 'about' })).toEqual(['page-about', 'page-7', 'page', 'singular', 'index']);
    expect(templateCandidates({ kind: 'category', id: 3, slug: 'news' })).toEqual(['category-news', 'category-3', 'category', 'archive', 'index']);
    expect(templateCandidates({ kind: 'tag', id: 5, slug: 'boats' })).toEqual(['tag-boats', 'tag-5', 'tag', 'archive', 'index']);
    expect(templateCandidates({ kind: 'taxonomy', taxonomy: 'genre', slug: 'jazz' })).toEqual(['taxonomy-genre-jazz', 'taxonomy-genre', 'taxonomy', 'archive', 'index']);
    expect(templateCandidates({ kind: 'post-type-archive', type: 'event' })).toEqual(['archive-event', 'archive', 'index']);
    expect(templateCandidates({ kind: 'author', id: 2, nicename: 'ada' })).toEqual(['author-ada', 'author-2', 'author', 'archive', 'index']);
    expect(templateCandidates({ kind: 'date' })).toEqual(['date', 'archive', 'index']);
    expect(templateCandidates({ kind: 'search' })).toEqual(['search', 'index']);
    expect(templateCandidates({ kind: '404' })).toEqual(['404', 'index']);
  });

  it('drops candidates whose slug cannot name a view file', () => {
    expect(templateCandidates({ kind: 'page', id: 9, slug: '../../etc' })).toEqual(['page-9', 'page', 'singular', 'index']);
    expect(templateCandidates({ kind: 'single', type: 'post', slug: 'Åsa' })).toEqual(['single-post', 'single', 'singular', 'index']);
  });

  it('picks the first view that exists, else index', () => {
    expect(pickView(['page-about', 'page', 'index'], (v) => v === 'page')).toBe('page');
    expect(pickView(['nothing'], () => false)).toBe('index');
  });
});

describe('permalinks (8.2)', () => {
  it('matches the default structure and the others', () => {
    expect(matchStructure('/%year%/%monthnum%/%postname%/', '/2026/12/harbour-days/')).toEqual({ year: 2026, month: 12, slug: 'harbour-days' });
    expect(matchStructure('/%year%/%monthnum%/%postname%/', '/2026/12/harbour-days')).toEqual({ year: 2026, month: 12, slug: 'harbour-days' });
    expect(matchStructure('/%year%/%monthnum%/%postname%/', '/2026/harbour-days/')).toBeNull();
    expect(matchStructure('/%postname%/', '/harbour-days/')).toEqual({ slug: 'harbour-days' });
    expect(matchStructure('/archives/%post_id%', '/archives/42')).toEqual({ id: 42 });
    expect(matchStructure('/%year%/%monthnum%/%day%/%postname%/', '/2026/12/18/x/')).toEqual({ year: 2026, month: 12, day: 18, slug: 'x' });
    expect(compileStructure('/%year%/%postname%/').names).toEqual(['year', 'postname']);
  });

  it('builds paged, trailing and search paths', () => {
    expect(withTrailing('/about', true)).toBe('/about/');
    expect(withTrailing('/about/', false)).toBe('/about');
    expect(withTrailing('/', false)).toBe('/');
    expect(pagedPath('/', 2, true)).toBe('/page/2/');
    expect(pagedPath('/author/ada/', 1, true)).toBe('/author/ada/');
    expect(pagedPath('/author/ada', 3, false)).toBe('/author/ada/page/3');
    expect(searchPath('', 'ferry & boats')).toBe('/?s=ferry%20%26%20boats');
  });
});

describe('queryRows and the read rule', () => {
  let f: SiteFixture;
  beforeEach(async () => {
    f = await siteFixture();
  });
  afterEach(() => f.close());

  it('gives visitors published posts only; authors also see their own drafts when they ask', async () => {
    const author = await f.user('author');
    await f.save({ title: 'Public' });
    await f.save({ title: 'Mine', status: 'draft' }, author);
    await f.save({ title: 'Theirs', status: 'draft' });
    const visitor = queryRows(f.site.db, { status: ['published', 'draft'] }, null);
    expect(visitor.rows.map((r) => r.title)).toEqual(['Public']);
    const own = queryRows(f.site.db, { status: ['published', 'draft'] }, author);
    expect(own.rows.map((r) => r.title).sort()).toEqual(['Mine', 'Public']);
    expect(statusAccess(null, 'post', 'draft')).toBe('none');
    expect(statusAccess(author, 'post', 'draft')).toBe('own');
    expect(statusAccess(f.admin, 'post', 'private')).toBe('all');
  });

  it('keeps private posts to those who may read them', async () => {
    const saved = await f.save({ title: 'Private one', status: 'private' });
    const row = queryRows(f.site.db, { status: 'private' }, f.admin).rows[0];
    expect(row?.id).toBe(saved.post.id);
    expect(queryRows(f.site.db, { status: 'private' }, null).rows).toEqual([]);
    expect(canReadRow({ type: 'post', status: 'private', author_id: f.admin.id }, await f.user('subscriber'))).toBe(false);
  });

  it('pages with totals, orders sticky posts first and never finds protected posts by their text', async () => {
    setOption(f.site.db, 'posts_per_page', 2);
    await f.save({ title: 'One', doc: doc(paragraph('lighthouse')) });
    await f.save({ title: 'Two', sticky: true });
    await f.save({ title: 'Three', password: 'pw', doc: doc(paragraph('lighthouse keeper')) });
    const page = queryRows(f.site.db, { stickyFirst: true }, null);
    expect(page.total).toBe(3);
    expect(page.rows.map((r) => r.title)).toEqual(['Two', 'Three']);
    const search = queryRows(f.site.db, { search: 'lighthouse', type: ['post', 'page'] }, null);
    expect(search.rows.map((r) => r.title)).toEqual(['One']);
    expect(queryRows(f.site.db, { search: '"unbalanced', type: 'post' }, null).rows).toEqual([]);
  });

  it('refuses unknown types and statuses instead of widening the query', () => {
    expect(queryRows(f.site.db, { type: 'nothing' }, null)).toEqual({ rows: [], total: 0 });
    expect(queryRows(f.site.db, { status: 'bogus' as never }, f.admin)).toEqual({ rows: [], total: 0 });
  });
});
