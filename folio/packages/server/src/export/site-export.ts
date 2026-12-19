// The site export (PLAN 3.5, 13.9 `export`, 13.16): `folio-export-<YYYYMMDD-HHMM>.zip` with export.json (format
// folio-export v1) and uploads/. The CLI and the POST /api/v1/export job call it. P2.
import type { User } from '@folio/shared/hooks';
import { notImplementedError } from '../runtime/errors.js';

export interface SiteExportOptions {
  /** The zip path; default `/data/exports/folio-export-<YYYYMMDD-HHMM>.zip`. */
  out?: string;
  user: User | null;
  signal?: AbortSignal;
  progress?: (done: number, total: number) => void;
}

export async function exportSite(_opts: SiteExportOptions): Promise<{ file: string; bytes: number }> {
  throw notImplementedError('P2', 'site export');
}
