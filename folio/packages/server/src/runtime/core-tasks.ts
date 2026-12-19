// Core's scheduled tasks that have work to do from phase 0 (PLAN 13.10). Tasks for features of later phases
// (publish_scheduled, autosave_cleanup, trash purges, update_check, privacy_cleanup) are registered by the
// modules that build those features.
import { readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Database } from 'better-sqlite3';
import { purgeExpiredSessions } from '../auth/sessions.js';
import { purgeThrottle } from '../auth/throttle.js';
import { purgeExpiredTokens } from '../auth/reset.js';
import { purgeDeliveries } from '../webhooks/store.js';
import type { DataPaths } from '../paths.js';
import { registerTask } from './tasks.js';

/** `core.wal_checkpoint` truncates the WAL only above this size. */
export const WAL_CHECKPOINT_BYTES = 64 * 1024 * 1024;
/** `core.import_cleanup` deletes WXR uploads and site exports older than this. */
export const IMPORT_MAX_AGE_MS = 24 * 3600_000;
/** `core.tmp_cleanup` deletes what is left in `/data/tmp` after this long: no upload or job takes a day. */
export const TMP_MAX_AGE_MS = 24 * 3600_000;

function fileSize(file: string): number {
  try {
    return statSync(file).size;
  } catch {
    return 0;
  }
}

/** Deletes the files and folders directly under `dir` whose modification time is older than `maxAgeMs`. */
export function deleteOlderThan(dir: string, maxAgeMs: number, now: number): number {
  let removed = 0;
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return 0;
  }
  for (const name of names) {
    const path = join(dir, name);
    try {
      if (now - statSync(path).mtimeMs > maxAgeMs) {
        rmSync(path, { recursive: true, force: true });
        removed++;
      }
    } catch {
      // A file removed meanwhile is fine.
    }
  }
  return removed;
}

export function registerCoreTasks(db: Database, paths: DataPaths): void {
  const task = (name: string, schedule: string, run: (now: number) => void): void => {
    registerTask({ owner: 'core', name, schedule, run: async ({ now }) => run(now) });
  };

  task('core.sessions_cleanup', 'every:3600', (now) => {
    purgeExpiredSessions(db, now);
    purgeThrottle(db, now);
    db.prepare('DELETE FROM auth_challenges WHERE expires_at < ?').run(now);
  });
  task('core.reset_tokens_cleanup', 'every:3600', (now) => {
    purgeExpiredTokens(db, now);
  });
  task('core.preview_tokens_cleanup', 'every:3600', (now) => {
    db.prepare('DELETE FROM preview_tokens WHERE expires_at < ?').run(now);
  });
  task('core.webhook_deliveries_purge', 'daily:03:40', (now) => {
    purgeDeliveries(db, now);
  });
  task('core.import_cleanup', 'every:3600', (now) => {
    deleteOlderThan(paths.import, IMPORT_MAX_AGE_MS, now);
    deleteOlderThan(paths.exports, IMPORT_MAX_AGE_MS, now);
  });
  // An aborted upload leaves its multer file behind; a crashed job its staging folder.
  task('core.tmp_cleanup', 'every:3600', (now) => {
    deleteOlderThan(paths.tmp, TMP_MAX_AGE_MS, now);
  });
  task('core.wal_checkpoint', 'every:3600', () => {
    if (fileSize(`${db.name}-wal`) > WAL_CHECKPOINT_BYTES) db.pragma('wal_checkpoint(TRUNCATE)');
  });
  task('core.optimize', 'daily:04:10', () => {
    db.pragma('optimize');
  });
}
