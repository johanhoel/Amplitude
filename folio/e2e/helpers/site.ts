// Helpers for the public site specs (PLAN 16.3 `site/`): the demo site's addresses, found by following its own
// links so that the dated post addresses need no fixed date, and a watcher that records what a page must not
// produce: console errors, uncaught exceptions, CSP violations and failed requests.
import { expect, type Page } from '@playwright/test';

/** A demo site address and the status it should answer with. */
export interface SiteView {
  name: string;
  path: string;
  status: number;
}

/** The views of the demo site in the base theme: every page and post, and each kind of listing. */
export async function demoViews(page: Page): Promise<SiteView[]> {
  await page.goto('/journal/');
  const posts = await page
    .locator('main a[href]')
    .evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute('href') ?? ''))].filter((href) => /^\/\d{4}\/\d{2}\/[a-z0-9-]+\/$/.test(href)));
  expect(posts.length, 'the journal lists the demo posts').toBeGreaterThanOrEqual(3);
  const month = /^\/(\d{4})\/(\d{2})\//.exec(posts[0] as string);
  expect(month).not.toBeNull();
  const [, year, mm] = month as RegExpExecArray;
  return [
    { name: 'home', path: '/', status: 200 },
    { name: 'page about', path: '/about/', status: 200 },
    { name: 'page visit (map embed)', path: '/visit/', status: 200 },
    { name: 'page journal', path: '/journal/', status: 200 },
    ...posts.map((path) => ({ name: `post ${path}`, path, status: 200 })),
    { name: 'year archive', path: `/${year}/`, status: 200 },
    { name: 'month archive', path: `/${year}/${mm}/`, status: 200 },
    { name: 'category archive', path: '/category/uncategorized/', status: 200 },
    { name: 'author archive', path: '/author/demo/', status: 200 },
    { name: 'search with results', path: '/?s=bread', status: 200 },
    { name: 'search without results', path: '/?s=zzzqqq', status: 200 },
    { name: 'not found', path: '/no-such-page/', status: 404 },
  ];
}

/** What a page produced while it was watched. Console lines are `<text> (at <url>)`. */
export interface PageWatch {
  console: string[];
  pageErrors: string[];
  csp: string[];
  failedRequests: string[];
  /** Empties every list, before the next view. */
  clear(): void;
}

/**
 * Starts recording console errors, uncaught exceptions, CSP violations (the `securitypolicyviolation` event and
 * the browser's "Refused to" console lines) and failed requests to the test server. Call before the first `goto`.
 */
export async function watchPage(page: Page, origin: string): Promise<PageWatch> {
  const watch: PageWatch = {
    console: [],
    pageErrors: [],
    csp: [],
    failedRequests: [],
    clear() {
      for (const list of [this.console, this.pageErrors, this.csp, this.failedRequests]) list.length = 0;
    },
  };
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      const w = window as unknown as { __foCsp?: string[] };
      (w.__foCsp ??= []).push(`${e.violatedDirective} blocked ${e.blockedURI || '(inline)'} in ${e.sourceFile}:${e.lineNumber}`);
    });
  });
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    if (/Content Security Policy|Refused to/i.test(text)) watch.csp.push(text);
    else watch.console.push(`${text} (at ${message.location().url})`);
  });
  page.on('pageerror', (error) => watch.pageErrors.push(error.message));
  page.on('requestfailed', (request) => {
    if (request.url().startsWith(origin)) watch.failedRequests.push(`${request.url()}: ${request.failure()?.errorText ?? 'failed'}`);
  });
  page.on('response', (response) => {
    if (response.request().isNavigationRequest() || !response.url().startsWith(origin)) return;
    if (response.status() >= 400) watch.failedRequests.push(`${response.url()}: ${response.status()}`);
  });
  return watch;
}

/** The CSP violations the page itself recorded (the event listener added by `watchPage`). */
export async function cspEvents(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __foCsp?: string[] }).__foCsp ?? []);
}

/** True for a request that leaves the test server: anything not on `origin`, data: and blob: aside. */
export function isOutside(url: string, origin: string): boolean {
  return !url.startsWith(origin) && !url.startsWith('data:') && !url.startsWith('blob:');
}
