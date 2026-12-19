// Wires the runtime modules to one database and config: hooks, the shared context, capabilities, tasks, jobs and
// mail. index.ts calls initRuntime after the migrations and startRuntime once the server listens; createApp's
// callers in tests call initRuntime alone, so no timer runs.
import type { Database } from 'better-sqlite3';
import { setCapabilityOptions } from '../auth/users.js';
import type { Config } from '../config.js';
import { getOption } from '../db/options.js';
import type { Logger } from '../log.js';
import { dataPaths } from '../paths.js';
import { setRuntimeContext } from './context.js';
import { registerCoreTasks } from './core-tasks.js';
import { initHooks } from './hooks.js';
import { initJobs, startJobRunner, stopJobRunner } from './jobs.js';
import { initMail } from './mail.js';
import { initTasks, startTaskTicker, stopTaskTicker } from './tasks.js';

export interface RuntimeDeps {
  db: Database;
  config: Config;
  log: Logger;
}

/** Connects every runtime module; safe to call again with a new database (tests). */
export function initRuntime({ db, config, log }: RuntimeDeps): void {
  initHooks({ log: log.child({ area: 'hooks' }), db });
  setRuntimeContext({ db, publicUrl: config.publicUrl });
  setCapabilityOptions({ disallowUnfilteredHtml: config.disallowUnfilteredHtml, allowFileMods: config.allowFileMods });
  initTasks({
    db,
    log: log.child({ area: 'tasks' }),
    timezone: () => {
      const tz = getOption<unknown>(db, 'timezone', config.timezone);
      return typeof tz === 'string' && tz !== '' ? tz : 'UTC';
    },
  });
  initJobs({ db, log: log.child({ area: 'jobs' }) });
  initMail({ db, log: log.child({ area: 'mail' }) });
  registerCoreTasks(db, dataPaths(config.dataDir));
}

/** Starts the task ticker (one tick now, then every 30 s) and the job runner. */
export function startRuntime(): void {
  startTaskTicker();
  startJobRunner();
}

/** Stops the timers, aborts the running jobs after `graceMs` and waits for the running task. */
export async function stopRuntime(graceMs = 5000): Promise<void> {
  await Promise.all([stopTaskTicker(), stopJobRunner(graceMs)]);
}
