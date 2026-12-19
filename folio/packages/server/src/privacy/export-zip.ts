// The export zip (PLAN 9.11, 13.12): `/data/privacy/<id>-<random>.zip`, mode 600, with export.json
// (`{site, email, createdAt, groups: [{exporter, group, label, items}]}`) and export.html. Built with yazl in P2.
import { notImplementedError } from '../runtime/errors.js';

export interface PrivacyExportGroup {
  exporter: string;
  group: string;
  label: string;
  items: Array<Array<{ name: string; value: string }>>;
}

export interface PrivacyExportData {
  site: string;
  email: string;
  createdAt: number;
  groups: PrivacyExportGroup[];
}

/** Runs every exporter for a request and writes the zip; returns the file name under /data/privacy/. */
export async function buildExportZip(
  _request: { id: number; email: string; lang: string },
  _opts: { signal?: AbortSignal; progress?: (done: number, total: number) => void } = {},
): Promise<{ file: string; bytes: number }> {
  throw notImplementedError('P2', 'privacy export zip');
}
