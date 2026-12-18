// The server module interfaces of PLAN 3.5 exist with their phase 0 bodies: a stub of a later phase throws 501
// `not_implemented` naming that phase, and the documented safe defaults answer.
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createComment } from '../src/comments/create.js';
import { commentsView } from '../src/comments/view.js';
import { allPostTypes } from '../src/content/post-types.js';
import { runSavePipeline } from '../src/content/save.js';
import { getTaxonomy } from '../src/content/taxonomies.js';
import { pageAssets } from '../src/extensions/assets.js';
import { commandsFor } from '../src/extensions/commands.js';
import { consentState } from '../src/extensions/consent.js';
import { runMiddleware } from '../src/extensions/middleware.js';
import { registerTextAction } from '../src/extensions/text-actions.js';
import { runWxrImport } from '../src/import/wxr/run.js';
import { mediaInfo } from '../src/media/serve.js';
import { resolveLanguage } from '../src/multilingual/resolve-language.js';
import { HttpError } from '../src/runtime/errors.js';
import { addAction } from '../src/runtime/hooks.js';
import { queryPosts } from '../src/site/query.js';
import { activeTheme } from '../src/themes/loader.js';
import { resolveTemplateForPost } from '../src/templates/registry.js';
import { installSite, makeSite, type TestSite } from './support.js';

let site: TestSite;

beforeEach(async () => {
  site = await makeSite();
});
afterEach(() => site.close());

/** The phase a stub names, or the error it threw when it is not a 501. */
async function phaseOf(call: () => unknown): Promise<unknown> {
  try {
    await call();
  } catch (err) {
    if (err instanceof HttpError && err.status === 501 && err.code === 'not_implemented') return err.vars['phase'];
    return err;
  }
  return 'no error';
}

describe('3.5 stubs', () => {
  it('throw not_implemented with the phase that builds them', async () => {
    const user = await installSite(site);
    expect(await phaseOf(() => runSavePipeline({ type: 'page', lang: 'en' }, user))).toBe('P1');
    expect(await phaseOf(() => allPostTypes())).toBe('P1');
    expect(await phaseOf(() => getTaxonomy('category'))).toBe('P2');
    expect(await phaseOf(() => mediaInfo(1))).toBe('P1');
    expect(await phaseOf(() => queryPosts({}, null))).toBe('P1');
    expect(await phaseOf(() => activeTheme())).toBe('P1');
    expect(await phaseOf(() => createComment({} as never, { user: null, ip: '', userAgent: '', lang: 'en' }))).toBe('P2');
    expect(await phaseOf(() => registerTextAction({} as never))).toBe('P3');
    expect(await phaseOf(() => runWxrImport('x.xml', { dryRun: true, lang: 'en', downloadMedia: false }, user))).toBe('P3');
    expect(await phaseOf(() => resolveTemplateForPost('blank', 'en', user))).toBe('P3');
  });

  it('answer the documented safe defaults', async () => {
    const user = await installSite(site, { language: 'sv' });
    expect(resolveLanguage('/om-oss/')).toEqual({ lang: 'sv', prefix: '', rest: '/om-oss/', isPublic: true });
    expect(commandsFor(user, 'en')).toEqual([]);
    // The P1 page renderer calls these three on every page before W7 and W10 build them (8.3).
    expect(pageAssets({} as never, 'site')).toEqual({ head: [], footer: [] });
    expect(consentState({} as never)).toEqual({ statistics: false, marketing: false });
    const comments = commentsView({} as never, {} as never);
    expect(comments).toMatchObject({ list: [], count: 0, open: false, notice: null });
    expect(String(comments.form)).toBe('');
    let passed = false;
    runMiddleware('early', {} as never, {} as never, () => {
      passed = true;
    });
    expect(passed).toBe(true);
  });

  it('give site requests the default language (8.1 step 4)', async () => {
    await installSite(site);
    const seen: Array<string | null> = [];
    addAction('request.finished', (e) => {
      if (e.path === '/no-such-page/') seen.push(e.lang);
    });
    const res = await request(site.app).get('/no-such-page/');
    expect(res.status).toBe(404);
    await vi.waitFor(() => expect(seen).toEqual(['en']));
  });
});
