import type { PostSummary } from '@folio/shared/hooks';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Role } from '@folio/shared/caps';
import { apiError, createMockApi, demoUser, json, renderAdmin, warmUpAdmin, type MockApi, type MockCall } from '../helpers';
import { CATALOG, demoPost } from './fixtures';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 10, 12);

const POST_DRAFTS = [
  demoPost({ id: 11, type: 'post', status: 'draft', title: 'Spring menu', updatedAt: NOW - 1 * DAY }),
  demoPost({ id: 12, type: 'post', status: 'draft', title: '', updatedAt: NOW - 3 * DAY }),
  demoPost({ id: 13, type: 'post', status: 'draft', title: 'Opening hours', updatedAt: NOW - 5 * DAY }),
  demoPost({ id: 14, type: 'post', status: 'draft', title: 'Old notes', updatedAt: NOW - 9 * DAY }),
];
const PAGE_DRAFTS = [
  demoPost({ id: 21, type: 'page', status: 'draft', title: 'Contact', updatedAt: NOW - 2 * DAY }),
  demoPost({ id: 22, type: 'page', status: 'draft', title: 'Team', updatedAt: NOW - 4 * DAY }),
];

interface Content {
  posts?: { published: number; draft: number };
  pages?: { published: number; draft: number };
  media?: number;
  postDrafts?: PostSummary[];
  pageDrafts?: PostSummary[];
}

/** GET /posts answers the counts query (counts=1) and the drafts query (status=draft) of each type. */
function dashboardApi(role: Role, content: Content = {}): MockApi {
  const api = createMockApi({ user: demoUser(role), catalog: CATALOG });
  api.on('GET /posts', (call) => {
    const type = call.query.get('type');
    if (call.query.get('counts') === '1') {
      const counts = (type === 'page' ? content.pages : content.posts) ?? { published: 0, draft: 0 };
      return json(200, { items: [], total: 0, page: 1, perPage: 1, counts: { all: counts.published + counts.draft, ...counts } });
    }
    const drafts = (type === 'page' ? content.pageDrafts : content.postDrafts) ?? [];
    return json(200, { items: drafts, total: drafts.length, page: 1, perPage: 5 });
  });
  api.on('GET /media', () => json(200, { items: [], total: content.media ?? 0, page: 1, perPage: 1 }));
  return api;
}

const FULL: Content = {
  posts: { published: 3, draft: 4 },
  pages: { published: 1, draft: 2 },
  media: 12,
  postDrafts: POST_DRAFTS,
  pageDrafts: PAGE_DRAFTS,
};

function section(name: string): HTMLElement {
  return screen.getByRole('region', { name });
}

function linksOf(root: HTMLElement): [string, string | null][] {
  return within(root)
    .getAllByRole('link')
    .map((link) => [link.textContent ?? '', link.getAttribute('href')]);
}

function postsCalls(api: MockApi): MockCall[] {
  return api.calls.filter((c) => c.method === 'GET' && c.path === '/posts');
}

beforeAll(() => warmUpAdmin('/', dashboardApi('administrator', FULL)));

describe('dashboard', () => {
  it('welcomes the user by the site title and offers the quick actions', async () => {
    renderAdmin('/', dashboardApi('administrator', FULL));
    expect(await screen.findByRole('heading', { level: 1, name: 'Dashboard' })).toBeTruthy();
    expect(screen.getByText('Welcome to Folio, Anna.')).toBeTruthy();
    expect(linksOf(section('Quick actions'))).toEqual([
      ['Write a post', '/posts/new'],
      ['Add a page', '/posts/new?type=page'],
      ['Upload media', '/media'],
      ['View site', '/'],
    ]);
  });

  it('counts published posts and pages, drafts and media items, each linking to its list', async () => {
    const api = dashboardApi('administrator', FULL);
    renderAdmin('/', api);
    const glance = await screen.findByRole('region', { name: 'At a glance' });
    await waitFor(() => expect(within(glance).getAllByRole('link')).toHaveLength(4));
    expect(linksOf(glance)).toEqual([
      ['3 published posts', '/posts?view=published'],
      ['1 published page', '/pages?view=published'],
      ['6 drafts', '/posts?view=draft'],
      ['12 media items', '/media'],
    ]);
    const counted = postsCalls(api).filter((c) => c.query.get('counts') === '1');
    expect(counted.map((c) => c.query.get('type')).sort()).toEqual(['page', 'post']);
    expect(counted.every((c) => c.query.get('perPage') === '1')).toBe(true);
    expect(api.calls.find((c) => c.path === '/media')?.query.get('perPage')).toBe('1');
  });

  it("lists the user's five most recent drafts of both types, with edit links", async () => {
    const api = dashboardApi('administrator', FULL);
    renderAdmin('/', api);
    const drafts = await screen.findByRole('region', { name: 'Your recent drafts' });
    const list = await within(drafts).findByRole('list');
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(5);
    expect(linksOf(list)).toEqual([
      ['Spring menu', '/edit/11'],
      ['Contact', '/edit/21'],
      ['(no title)', '/edit/12'],
      ['Team', '/edit/22'],
      ['Opening hours', '/edit/13'],
    ]);
    expect(items[1]?.textContent).toContain('Page');
    expect(items[0]?.textContent).toContain('Post');
    expect(items[0]?.textContent).toContain('Last edited');

    const asked = postsCalls(api).filter((c) => c.query.get('status') === 'draft');
    expect(asked).toHaveLength(2);
    for (const call of asked) {
      expect(call.query.get('author')).toBe('1');
      expect(call.query.get('orderBy')).toBe('modified');
      expect(call.query.get('order')).toBe('desc');
      expect(call.query.get('perPage')).toBe('5');
    }
  });

  it('points an empty site to the next step', async () => {
    renderAdmin('/', dashboardApi('administrator'));
    const glance = await screen.findByRole('region', { name: 'At a glance' });
    await waitFor(() => expect(within(glance).getAllByRole('link')).toHaveLength(4));
    expect(linksOf(glance)).toEqual([
      ['Nothing published yet. Write your first post.', '/posts/new'],
      ['No pages yet. Add your first page.', '/posts/new?type=page'],
      ['0 drafts', '/posts?view=draft'],
      ['The media library is empty. Upload your first file.', '/media'],
    ]);
    const drafts = section('Your recent drafts');
    expect(await within(drafts).findByRole('heading', { level: 3, name: 'You have no drafts' })).toBeTruthy();
    expect(within(drafts).getByRole('link', { name: 'Write a post' }).getAttribute('href')).toBe('/posts/new');
  });

  it('shows a contributor only the parts their capabilities allow', async () => {
    const api = dashboardApi('contributor', { posts: { published: 2, draft: 1 }, postDrafts: POST_DRAFTS.slice(0, 1) });
    renderAdmin('/', api);
    const glance = await screen.findByRole('region', { name: 'At a glance' });
    await waitFor(() => expect(within(glance).getAllByRole('link')).toHaveLength(2));
    expect(linksOf(section('Quick actions'))).toEqual([
      ['Write a post', '/posts/new'],
      ['View site', '/'],
    ]);
    expect(linksOf(glance)).toEqual([
      ['2 published posts', '/posts?view=published'],
      ['1 draft', '/posts?view=draft'],
    ]);
    expect(await within(section('Your recent drafts')).findByRole('link', { name: 'Spring menu' })).toBeTruthy();
    expect(postsCalls(api).every((c) => c.query.get('type') === 'post')).toBe(true);
    expect(api.calls.some((c) => c.path === '/media')).toBe(false);
  });

  it('shows a subscriber the welcome line and the site link, and asks the server for nothing', async () => {
    const api = dashboardApi('subscriber', FULL);
    renderAdmin('/', api);
    await screen.findByRole('heading', { level: 1, name: 'Dashboard' });
    expect(screen.getByText('Welcome to Folio, Anna.')).toBeTruthy();
    expect(linksOf(section('Quick actions'))).toEqual([['View site', '/']]);
    expect(screen.queryByRole('region', { name: 'At a glance' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Your recent drafts' })).toBeNull();
    expect(api.calls.some((c) => c.path === '/posts' || c.path === '/media')).toBe(false);
  });

  it('says when the counts cannot be loaded and tries again on request', async () => {
    const api = dashboardApi('administrator', FULL);
    let fail = true;
    // A 4xx: the query client retries a 5xx twice, with a delay, before it shows the error.
    api.on('GET /media', () => (fail ? apiError(403, 'forbidden', 'The server said no.') : json(200, { items: [], total: 7, page: 1, perPage: 1 })));
    renderAdmin('/', api);
    const glance = await screen.findByRole('region', { name: 'At a glance' });
    expect(await within(glance).findByText(/The counts could not be loaded\. The server said no\./)).toBeTruthy();
    fail = false;
    fireEvent.click(within(glance).getByRole('button', { name: 'Try again' }));
    expect(await within(glance).findByRole('link', { name: '7 media items' })).toBeTruthy();
  });
});
