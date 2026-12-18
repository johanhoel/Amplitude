// export.html of a privacy export (PLAN 9.11): readable, inline CSS, no script, every value escaped. P2.
import { notImplementedError } from '../runtime/errors.js';
import type { PrivacyExportData } from './export-zip.js';

/** The HTML page for an export, labels in `lang`. */
export function exportHtml(_data: PrivacyExportData, _lang: string): string {
  throw notImplementedError('P2', 'privacy export page');
}
