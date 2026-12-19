// GET /api/v1/theme and /api/v1/themes (PLAN 7.4); activation, install and delete are P2.
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { signIn } from '../support.js';
import { OTHER_PASSWORD, siteFixture, type SiteFixture } from './helpers.js';

let f: SiteFixture;

beforeEach(async () => {
  f = await siteFixture();
});
afterEach(() => f.close());

describe('themes API', () => {
  it('gives editors the active theme for the editor canvas', async () => {
    await f.user('editor');
    const { agent } = await signIn(f.site, 'editor-one', OTHER_PASSWORD);
    const res = await agent.get('/api/v1/theme');
    expect(res.status).toBe(200);
    expect(res.body.id).toBe('base');
    expect(res.body.parent).toBeNull();
    expect(res.body.tokens.palette).toHaveLength(8);
    // Token names go out in the admin language, not as the theme's keys.
    expect(res.body.tokens.palette[0]).toEqual({ slug: 'base', name: 'Background', color: '#ffffff' });
    expect(res.body.tokens.fontSizes[0]).toMatchObject({ slug: 'small', name: 'Small', size: '0.875rem' });
    expect(res.body.tokens.fontFamilies[0]).toMatchObject({ slug: 'system-sans', name: 'System sans' });
    const names = [...res.body.tokens.palette, ...res.body.tokens.fontSizes, ...res.body.tokens.fontFamilies].map((e: { name: string }) => e.name);
    expect(names.filter((n: string) => /^(palette|sizes|fonts)\./.test(n))).toEqual([]);
    expect(res.body.layouts.map((l: { key: string }) => l.key)).toContain('sidebar');
    expect(res.body.layouts.find((l: { key: string }) => l.key === 'default').label).toBe('Default');
    expect(res.body.menuLocations.map((l: { key: string }) => l.key)).toEqual(['primary', 'footer', 'social']);
    expect(res.body.settings.radius).toBeDefined();
    expect(res.body.cssUrls[0]).toBe('/_folio/blocks.css');
    expect(res.body.cssUrls.some((u: string) => u.startsWith('/_folio/theme.css?v='))).toBe(true);
  });

  it('refuses visitors and subscribers', async () => {
    expect((await request(f.app).get('/api/v1/theme')).status).toBe(401);
    await f.user('subscriber');
    const { agent } = await signIn(f.site, 'subscriber-one', OTHER_PASSWORD);
    expect((await agent.get('/api/v1/theme')).status).toBe(403);
    expect((await agent.get('/api/v1/themes')).status).toBe(403);
  });

  it('lists the themes for administrators, base active', async () => {
    const { agent } = await signIn(f.site, 'keeper');
    const res = await agent.get('/api/v1/themes');
    expect(res.status).toBe(200);
    const base = res.body.find((t: { id: string }) => t.id === 'base');
    expect(base).toMatchObject({ id: 'base', name: 'Base', origin: 'bundled', active: true, error: null, parent: null });
    const activate = await agent.post('/api/v1/themes/base/activate').set('X-Folio-CSRF', (await agent.get('/api/v1/session')).body.csrf).send({});
    expect(activate.status).toBe(501);
  });
});
