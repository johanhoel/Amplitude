// Reads /data/update/status.json, which the host helper writes (PLAN 7.3, 13.15, 15.8). The file is data from
// outside the container, so every field is checked and a file that does not parse counts as missing.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Database } from 'better-sqlite3';
import { z } from 'zod';
import type { UpdateState } from '@folio/shared/hooks';
import { getOption, setOption } from '../db/options.js';
import { doAction } from '../runtime/hooks.js';
import type { Logger } from '../log.js';

export type UpdateStep = 'backup' | 'pull' | 'build' | 'restart' | 'health' | 'rollback';

/** UpdateStatus of 7.3. */
export interface UpdateStatus {
  state: UpdateState;
  step: UpdateStep | null;
  message: string;
  /** The last 100 lines. */
  log: string[];
  /** The request id it answers. */
  id: string | null;
  from: string | null;
  to: string | null;
  started: number | null;
  finished: number | null;
  helper: true;
  /** The helper's last `--hello` time. */
  hello: number;
}

/** A hello older than this means no helper (13.15). */
export const HELPER_HELLO_MAX_AGE_MS = 7 * 24 * 3600_000;

const nullableString = z.string().max(200).nullable();
const nullableTime = z.number().int().nonnegative().nullable();

const statusSchema = z.object({
  state: z.enum(['idle', 'running', 'done', 'rolled_back', 'failed']),
  step: z.enum(['backup', 'pull', 'build', 'restart', 'health', 'rollback']).nullable(),
  message: z.string().max(2000),
  log: z.array(z.string().max(2000)).max(1000).transform((lines) => lines.slice(-100)),
  id: nullableString,
  from: nullableString,
  to: nullableString,
  started: nullableTime,
  finished: nullableTime,
  helper: z.literal(true),
  hello: z.number().int().nonnegative(),
});

export function statusFile(updateDir: string): string {
  return join(updateDir, 'status.json');
}

export function requestFile(updateDir: string): string {
  return join(updateDir, 'request.json');
}

/** The helper's status, or null when the file is missing or does not match the shape. */
export function readUpdateStatus(updateDir: string): UpdateStatus | null {
  let raw: string;
  try {
    raw = readFileSync(statusFile(updateDir), 'utf8');
  } catch {
    return null;
  }
  try {
    const parsed = statusSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** `{present, hello}` of GET /api/v1/updates: present when status.json says helper and the hello is recent. */
export function helperState(status: UpdateStatus | null, now = Date.now()): { present: boolean; hello: number | null } {
  if (!status) return { present: false, hello: null };
  return { present: now - status.hello <= HELPER_HELLO_MAX_AGE_MS, hello: status.hello };
}

/**
 * Step 8 of 15.5: when status.json shows a finished run that `update_last_seen_run` has not recorded, fires
 * `update.finished` once and records the run id.
 */
export async function reportFinishedUpdate(db: Database, updateDir: string, log: Logger): Promise<boolean> {
  const status = readUpdateStatus(updateDir);
  if (!status || status.id === null) return false;
  if (status.state !== 'done' && status.state !== 'rolled_back' && status.state !== 'failed') return false;
  if (getOption<string>(db, 'update_last_seen_run', '') === status.id) return false;
  setOption(db, 'update_last_seen_run', status.id, { silent: true });
  log.info('update finished', { state: status.state, from: status.from, to: status.to });
  await doAction('update.finished', { state: status.state, from: status.from, to: status.to });
  return true;
}
