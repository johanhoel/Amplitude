// Core's exporters (PLAN 9.11): `core.users` (account fields, role, sessions, application password names and dates,
// user_meta except secrets), `core.comments` (comments by author_email) and `core.consent` (consent_log rows).
// They arrive with the privacy tools in P2.
import { notImplementedError } from '../runtime/errors.js';

/** Registers core.users, core.comments and core.consent as exporters. */
export function registerCoreExporters(): void {
  throw notImplementedError('P2', 'core privacy exporters');
}
