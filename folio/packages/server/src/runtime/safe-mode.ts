// Safe mode (PLAN 9.4, 15.4): FOLIO_SAFE_MODE=1 or the file /data/safe-mode loads no plugins and the base theme.
// Both are read at start; `folio safe-mode on|off` writes or removes the file.
import { existsSync } from 'node:fs';
import type { Config } from '../config.js';
import type { DataPaths } from '../paths.js';

export type SafeModeSource = 'env' | 'file' | null;

let source: SafeModeSource = null;

/** Where safe mode comes from, or null when it is off. */
export function readSafeMode(config: Pick<Config, 'safeMode'>, paths: Pick<DataPaths, 'safeModeFile'>): SafeModeSource {
  if (config.safeMode) return 'env';
  return existsSync(paths.safeModeFile) ? 'file' : null;
}

/** Records the state read at start, for site health and the plugin loader. */
export function setSafeMode(value: SafeModeSource): void {
  source = value;
}

export function safeMode(): { on: boolean; source: SafeModeSource } {
  return { on: source !== null, source };
}
