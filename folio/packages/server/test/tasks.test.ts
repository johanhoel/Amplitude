import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from 'better-sqlite3';
import { migrate } from '../src/db/migrate.js';
import { openDatabase } from '../src/db/open.js';
import { memoryLogger } from '../src/log.js';
import {
  RETRY_DELAYS_MS,
  initTasks,
  nextRun,
  parseSchedule,
  registerTask,
  resetTasks,
  runDueTasks,
  taskStates,
  unregisterOwner,
} from '../src/runtime/tasks.js';

let db: Database;

beforeEach(async () => {
  db = openDatabase(':memory:');
  await migrate(db, { backupsDir: null, folioVersion: 'test', log: memoryLogger() });
  resetTasks();
  initTasks({ db, log: memoryLogger(), timezone: () => 'Europe/Stockholm' });
});
afterEach(() => {
  resetTasks();
  db.close();
});

describe('schedules', () => {
  it('parses the three forms and refuses the rest', () => {
    expect(parseSchedule('every:60')).toEqual({ kind: 'every', seconds: 60 });
    expect(parseSchedule('daily:03:15')).toEqual({ kind: 'daily', hour: 3, minute: 15 });
    expect(parseSchedule('weekly:1:08:00')).toEqual({ kind: 'weekly', weekday: 1, hour: 8, minute: 0 });
    for (const bad of ['every:30', 'daily:24:00', 'weekly:8:00:00', 'hourly', '']) expect(parseSchedule(bad)).toBeNull();
  });

  it('computes the next run in the site timezone', () => {
    const after = Date.UTC(2026, 11, 18, 12, 0, 0); // 13:00 in Stockholm (UTC+1)
    expect(nextRun('every:3600', after, 'Europe/Stockholm')).toBe(after + 3600_000);
    expect(new Date(nextRun('daily:03:00', after, 'Europe/Stockholm')).toISOString()).toBe('2026-12-19T02:00:00.000Z');
    expect(new Date(nextRun('daily:14:30', after, 'Europe/Stockholm')).toISOString()).toBe('2026-12-18T13:30:00.000Z');
    // 2026-12-18 is a Friday; the next Monday 08:00 local is 07:00 UTC on the 21st.
    expect(new Date(nextRun('weekly:1:08:00', after, 'Europe/Stockholm')).toISOString()).toBe('2026-12-21T07:00:00.000Z');
  });
});

describe('tasks', () => {
  it('runs due tasks and schedules the next run', async () => {
    let runs = 0;
    registerTask({ owner: 'core', name: 'core.test', schedule: 'every:600', run: async () => void runs++ });
    const [state] = taskStates();
    expect(state?.registered).toBe(true);
    await runDueTasks((state?.nextRunAt ?? 0) - 1);
    expect(runs).toBe(0);
    await runDueTasks(state?.nextRunAt ?? 0);
    expect(runs).toBe(1);
    const after = taskStates()[0];
    expect(after?.lastStatus).toBe('ok');
    expect(after?.nextRunAt).toBeGreaterThan(state?.nextRunAt ?? 0);
  });

  it('records a failure and retries with backoff before the next regular run', async () => {
    registerTask({
      owner: 'shop',
      name: 'sync',
      schedule: 'daily:03:00',
      run: async () => {
        throw new Error('remote down');
      },
    });
    const due = taskStates()[0]?.nextRunAt ?? 0;
    await runDueTasks(due);
    const state = taskStates()[0];
    expect(state?.lastStatus).toBe('error');
    expect(state?.lastError).toBe('remote down');
    expect(state?.failures).toBe(1);
    expect(state?.nextRunAt).toBeLessThanOrEqual(Date.now() + (RETRY_DELAYS_MS[0] ?? 0) + 1000);
  });

  it('keeps the rows of an unregistered owner without running them', async () => {
    let runs = 0;
    registerTask({ owner: 'shop', name: 'sync', schedule: 'every:60', run: async () => void runs++ });
    unregisterOwner('shop');
    await runDueTasks(Date.now() + 3600_000);
    expect(runs).toBe(0);
    expect(taskStates()[0]?.registered).toBe(false);
  });

  it('refuses an invalid schedule', () => {
    expect(() => registerTask({ owner: 'core', name: 'core.bad', schedule: 'every:5', run: async () => undefined })).toThrow(/schedule/);
  });
});
