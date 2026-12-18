// The update check (PLAN 13.9, 13.15): fetches folio/package.json on main (5 s timeout, no cookies,
// `User-Agent: Folio/<version>`), compares versions with semver and stores `update_available`. Arrives in P2 with
// the task core.update_check.
import { notImplementedError } from '../runtime/errors.js';

export const UPDATE_SOURCE_URL = 'https://raw.githubusercontent.com/johanhoel/amplitude/main/folio/package.json';

/** The stored result of the last check: `{version, checkedAt}`, or null before the first one. */
export interface LatestVersion {
  version: string;
  checkedAt: number;
}

/** Fetches the version on main and stores it; returns it. */
export async function checkForUpdate(_opts: { currentVersion: string; signal?: AbortSignal }): Promise<LatestVersion> {
  throw notImplementedError('P2', 'update check');
}
