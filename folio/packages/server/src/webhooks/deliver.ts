// Webhook delivery (PLAN 9.11, 14.2): the job kind `core.webhook_deliver` in the `webhooks` lane. A POST of the
// signed JSON with a 10 s timeout, no redirects, private ranges refused unless FOLIO_ALLOW_PRIVATE_WEBHOOKS=1, DNS
// pinned; retries at 1 min, 10 min, 1 h, 6 h and 24 h through run_after. P2.
import { notImplementedError } from '../runtime/errors.js';

/** Retry delays after the first attempt (9.11). */
export const RETRY_DELAYS_MS: readonly number[] = [60_000, 600_000, 3_600_000, 21_600_000, 86_400_000];

/** Checks a webhook URL against the outbound rules of webhook mode; throws 422 `link_not_allowed`. */
export async function checkWebhookUrl(_url: string, _opts: { allowPrivate: boolean }): Promise<void> {
  throw notImplementedError('P2', 'webhook URL checks');
}

/** Registers the `core.webhook_deliver` job kind. */
export function registerDeliveryJob(): void {
  throw notImplementedError('P2', 'webhook delivery');
}
