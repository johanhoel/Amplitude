// A migrated, not yet installed site with the core blocks registered, for the demo seed tests. FOLIO_DEMO is on
// with a test password unless `env` says otherwise.
import { mkdirSync, rmSync } from 'node:fs';
import type { Express } from 'express';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { resetChallenges } from '../../src/auth/challenges.js';
import { loadConfig } from '../../src/config.js';
import { migrate } from '../../src/db/migrate.js';
import { openDatabase } from '../../src/db/open.js';
import { ensureSiteSecret } from '../../src/db/options.js';
import { memoryLogger } from '../../src/log.js';
import { dataFolders, dataPaths } from '../../src/paths.js';
import { resetHooks } from '../../src/runtime/hooks.js';
import { resetJobs } from '../../src/runtime/jobs.js';
import { resetMail } from '../../src/runtime/mail.js';
import { initRuntime } from '../../src/runtime/start.js';
import { resetTasks } from '../../src/runtime/tasks.js';
import { tempDir, type TestSite } from '../support.js';
import { coreRegistry } from '../embeds/render-ctx.js';

/** FOLIO_DEMO_PASSWORD for these tests: a throwaway value that passes the rules of 14.3. */
export const TEST_DEMO_PASSWORD = 'river-bank-sourdough-test';

export async function makeDemoSite(env: Record<string, string> = {}): Promise<TestSite> {
  const dir = tempDir();
  const config = loadConfig({
    FOLIO_DATA_DIR: dir,
    FOLIO_LOG_LEVEL: 'error',
    FOLIO_HOST: '127.0.0.1',
    FOLIO_PORT: '8123',
    FOLIO_DEMO: '1',
    FOLIO_DEMO_PASSWORD: TEST_DEMO_PASSWORD,
    ...env,
  });
  const paths = dataPaths(dir);
  for (const folder of dataFolders(paths)) mkdirSync(folder, { recursive: true });
  const log = memoryLogger('debug');
  const db = openDatabase(paths.db);
  await migrate(db, { backupsDir: paths.backups, folioVersion: config.version, log });
  ensureSiteSecret(db);
  resetHooks();
  resetTasks();
  resetJobs();
  resetMail();
  resetChallenges();
  initRuntime({ db, config, log });
  const app = createApp({ db, config, log, registry: coreRegistry() });
  return {
    dir,
    paths,
    config,
    db,
    log,
    app,
    close() {
      if (db.open) db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** Paths a visitor's crawl leaves alone: files, the admin, the wizard and the API. */
const NOT_PAGES = /^\/(?:uploads|_folio|admin|install|api|healthz)(?:\/|$)/;

/**
 * Follows every link on the site from `/`, as a visitor clicking through would: same-origin links only (paths, or
 * URLs on `origin`), with the fragment dropped. Answers the final status of each path it reached, after at most
 * three redirects. Stops at 300 paths.
 */
export async function crawlSite(app: Express, origin: string): Promise<Map<string, number>> {
  const reached = new Map<string, number>();
  const queue = ['/'];
  while (queue.length > 0 && reached.size < 300) {
    const path = queue.shift() ?? '/';
    if (reached.has(path)) continue;
    const res = await request(app).get(path).redirects(3);
    reached.set(path, res.status);
    if (res.status !== 200 || !String(res.headers['content-type'] ?? '').startsWith('text/html')) continue;
    for (const m of res.text.matchAll(/<a\b[^>]*?\shref="([^"]*)"/g)) {
      let href = (m[1] ?? '').replace(/&amp;/g, '&').replace(/#.*$/, '');
      if (href.startsWith(origin)) href = href.slice(origin.length) || '/';
      if (!href.startsWith('/') || href.startsWith('//') || NOT_PAGES.test(href)) continue;
      if (!reached.has(href) && !queue.includes(href)) queue.push(href);
    }
  }
  return reached;
}

/** The heading levels of a page in document order, from its `<h1>` to `<h6>` tags. */
export function headingLevels(html: string): number[] {
  return [...html.matchAll(/<h([1-6])\b/g)].map((m) => Number(m[1]));
}

/** The first heading that skips a level on the way down (an h3 right after an h1), or null. */
export function skippedHeading(levels: readonly number[]): string | null {
  let previous = 0;
  for (const level of levels) {
    if (level > previous + 1) return `h${level} after h${previous}`;
    previous = level;
  }
  return null;
}
