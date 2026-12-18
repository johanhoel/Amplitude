// Update now (PLAN 13.15, 14.11): writes /data/update/request.json `{id, target: 'main', requestedBy, at}` for
// the host helper and fires `update.requested`. P2.
import type { User } from '@folio/shared/hooks';
import { notImplementedError } from '../runtime/errors.js';

/** Writes the request; 409 `update_running`, 409 `conflict` without a helper, 429 within 10 min of the last. */
export async function requestUpdate(_user: User, _updateDir: string): Promise<{ id: string }> {
  throw notImplementedError('P2', 'Update now');
}
