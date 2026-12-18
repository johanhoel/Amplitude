// Core's erasers (PLAN 9.11): `core.users` deletes no account and reports it as retained
// (`privacy.msg.user_retained`); `core.comments` anonymizes the name and blanks email, URL, IP and user agent;
// `core.consent` deletes the consent_log rows. They arrive with the privacy tools in P2.
import { notImplementedError } from '../runtime/errors.js';

/** Registers core.users, core.comments and core.consent as erasers. */
export function registerCoreErasers(): void {
  throw notImplementedError('P2', 'core privacy erasers');
}
