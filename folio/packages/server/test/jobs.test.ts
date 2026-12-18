import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import type { Job } from '@folio/shared/hooks';
import { migrate } from '../src/db/migrate.js';
import { openDatabase } from '../src/db/open.js';
import { memoryLogger } from '../src/log.js';
import { addAction, initHooks, resetHooks } from '../src/runtime/hooks.js';
import {
  cancelJob,
  getJob,
  initJobs,
  registerJobKind,
  resetJobs,
  startJob,
  startJobRunner,
  stopJobRunner,
  waitForIdle,
} from '../src/runtime/jobs.js';

let db: Database;

beforeEach(async () => {
  db = openDatabase(':memory:');
  await migrate(db, { backupsDir: null, folioVersion: 'test', log: memoryLogger() });
  resetHooks();
  resetJobs();
  initHooks({ log: memoryLogger(), db });
  initJobs({ db, log: memoryLogger() });
});
afterEach(async () => {
  await stopJobRunner(100);
  resetJobs();
  resetHooks();
  db.close();
});

describe('jobs', () => {
  it('runs a job with progress, log lines and a result, and fires job.finished', async () => {
    const finished: Job[] = [];
    addAction('job.finished', ({ job }) => void finished.push(job));
    registerJobKind('core.count', async (input, ctx) => {
      const n = Number((input as { n: number }).n);
      for (let i = 1; i <= n; i++) ctx.progress(i, n, `step ${i}`);
      ctx.log(`counted in ${ctx.lang}`);
      return { counted: n };
    });
    startJobRunner();
    const id = startJob('core.count', { n: 3 }, { userId: null, lang: 'sv' });
    await waitForIdle();
    const job = getJob(id);
    expect(job).toMatchObject({ status: 'done', progress: 3, total: 3, message: 'step 3', result: { counted: 3 }, log: ['counted in sv'] });
    expect(finished.map((j) => j.id)).toEqual([id]);
  });

  it('runs one default job at a time and up to four webhook deliveries', async () => {
    let active = { default: 0, webhooks: 0 };
    const peak = { default: 0, webhooks: 0 };
    const make = (lane: 'default' | 'webhooks') => async () => {
      active = { ...active, [lane]: active[lane] + 1 };
      peak[lane] = Math.max(peak[lane], active[lane]);
      await new Promise((r) => setTimeout(r, 20));
      active = { ...active, [lane]: active[lane] - 1 };
      return null;
    };
    registerJobKind('core.slow', make('default'));
    registerJobKind('core.webhook_deliver', make('webhooks'));
    startJobRunner();
    for (let i = 0; i < 3; i++) startJob('core.slow', null, { userId: null, lang: 'en' });
    for (let i = 0; i < 6; i++) startJob('core.webhook_deliver', null, { userId: null, lang: 'en', lane: 'webhooks' });
    await waitForIdle();
    expect(peak.default).toBe(1);
    expect(peak.webhooks).toBe(4);
  });

  it('waits for run_after', async () => {
    registerJobKind('core.later', async () => 'ran');
    startJobRunner();
    const id = startJob('core.later', null, { userId: null, lang: 'en', runAfter: Date.now() + 60_000 });
    await waitForIdle();
    expect(getJob(id)?.status).toBe('queued');
    expect(getJob(id)?.runAfter).toBeGreaterThan(Date.now());
  });

  it('marks a throwing job failed with its message', async () => {
    registerJobKind('core.fail', async () => {
      throw new Error('no space left');
    });
    startJobRunner();
    const id = startJob('core.fail', null, { userId: null, lang: 'en' });
    await waitForIdle();
    expect(getJob(id)).toMatchObject({ status: 'failed', message: 'no space left' });
  });

  it('cancels a queued job and a running one', async () => {
    registerJobKind('core.wait', (_input, ctx) => new Promise((resolve) => ctx.signal.addEventListener('abort', () => resolve(null))));
    const queued = startJob('core.wait', null, { userId: null, lang: 'en' });
    expect(cancelJob(queued)).toBe(true);
    expect(getJob(queued)?.status).toBe('cancelled');

    startJobRunner();
    const running = startJob('core.wait', null, { userId: null, lang: 'en' });
    await new Promise((r) => setTimeout(r, 20));
    expect(getJob(running)?.status).toBe('running');
    expect(cancelJob(running)).toBe(true);
    await waitForIdle();
    expect(getJob(running)?.status).toBe('cancelled');
    expect(cancelJob(running)).toBe(false);
  });

  it('marks jobs a stopped process left running as interrupted', () => {
    registerJobKind('core.x', async () => null);
    const id = startJob('core.x', null, { userId: null, lang: 'en' });
    db.prepare("UPDATE jobs SET status = 'running' WHERE id = ?").run(id);
    initJobs({ db, log: memoryLogger() });
    expect(getJob(id)).toMatchObject({ status: 'failed', message: 'interrupted' });
  });

  it('refuses unknown and malformed kinds', () => {
    expect(() => startJob('core.nothing', null, { userId: null, lang: 'en' })).toThrow(/Unknown job kind/);
    expect(() => registerJobKind('NoDot', async () => null)).toThrow(/Invalid job kind/);
  });
});
