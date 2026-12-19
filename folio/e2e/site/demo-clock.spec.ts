// The demo server's clock (serverClock in helpers/server.ts, e2e-server.mjs --clock): the screenshots project starts
// it at FIXED_TIME (PLAN 17.1), so the post dates and saved times in the shots are the same on every run. This file
// runs in the chromium project, so the e2e job checks the option the screenshots depend on.
import type { APIRequestContext } from '@playwright/test';
import { apiLoginAs } from '../helpers/api.js';
import { FIXED_TIME } from '../helpers/clock.js';
import { createPost } from '../helpers/content.js';
import { expect, test } from '../helpers/server.js';

test.use({ serverClock: FIXED_TIME });

const DAY_MS = 86_400_000;
/** The clock runs at a tenth of real speed, so a minute of it is ten real minutes. */
const MINUTE_MS = 60_000;

interface Row {
  title: string;
  publishedAt: number | null;
  updatedAt: number;
}

async function posts(api: APIRequestContext, params: Record<string, string | number>): Promise<Row[]> {
  const res = await api.get('/api/v1/posts', { params: { perPage: 100, ...params } });
  expect(res.ok(), `GET /api/v1/posts answered ${res.status()}`).toBe(true);
  return ((await res.json()) as { items: Row[] }).items;
}

test('a demo server started with a clock dates the demo posts and new saves from that time', async ({ folio }) => {
  const fixed = Date.parse(FIXED_TIME);
  const admin = await apiLoginAs(folio, 'administrator');
  try {
    // The demo dates its posts from the clock at install: the newest a day before it, the oldest 30 days before.
    const published = (await posts(admin.api, { type: 'post', status: 'published' })).map((p) => p.publishedAt);
    expect(published.length).toBeGreaterThan(0);
    for (const at of published) {
      expect(at).not.toBeNull();
      expect(at ?? 0).toBeGreaterThanOrEqual(fixed - 31 * DAY_MS);
      expect(at ?? 0).toBeLessThan(fixed);
    }

    const title = 'Saved on the fixed clock';
    await createPost(admin, { type: 'post', title });
    const saved = (await posts(admin.api, { type: 'post', status: 'draft' })).find((p) => p.title === title);
    expect(saved, `the draft "${title}" is in the list`).toBeDefined();
    expect(saved?.updatedAt ?? 0).toBeGreaterThanOrEqual(fixed);
    expect(saved?.updatedAt ?? 0).toBeLessThan(fixed + MINUTE_MS);
  } finally {
    await admin.logout();
  }
});
