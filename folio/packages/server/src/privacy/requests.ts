// Privacy requests (PLAN 13.12, 7.4): create, confirm with a single-use 72 h token, run, send the download link,
// expire. Logs carry the request id, never the email address. P2.
import type { User } from '@folio/shared/hooks';
import type { PrivacyRequestKind, PrivacyRequestStatus } from '@folio/shared/hooks';
import { notImplementedError } from '../runtime/errors.js';

/** A row of `GET /api/v1/privacy/requests` (7.4). */
export interface PrivacyRequestInfo {
  id: number;
  email: string;
  kind: PrivacyRequestKind;
  status: PrivacyRequestStatus;
  skippedConfirmation: boolean;
  createdAt: number;
  finishedAt: number | null;
  result: unknown;
}

export const PRIVACY_TOKEN_MS = 72 * 3600_000;

/** Creates a request; without `skipConfirmation` it mails `privacy_confirm`. 409 `exists` for an open one. */
export async function createPrivacyRequest(
  _input: { email: string; kind: PrivacyRequestKind; skipConfirmation: boolean },
  _by: User,
): Promise<PrivacyRequestInfo> {
  throw notImplementedError('P2', 'privacy requests');
}

/** Confirms a request from the link in the mail; 410 `token_expired`, 409 `token_used`. */
export function confirmPrivacyRequest(_token: string): PrivacyRequestInfo {
  throw notImplementedError('P2', 'privacy requests');
}

/** Expires pending requests after 72 h and deletes zips whose download link expired (task core.privacy_cleanup). */
export function privacyCleanup(_now: number): void {
  throw notImplementedError('P2', 'privacy cleanup');
}
