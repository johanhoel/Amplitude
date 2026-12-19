// Webhook rows and their sealed secrets (PLAN 13.13, 14.11): secrets are sealed with a key derived from
// site_secret, shown once and never logged or exported. P2.
import type { Database } from 'better-sqlite3';
import type { Webhook, WebhookDelivery } from '@folio/shared/hooks';
import { notImplementedError } from '../runtime/errors.js';

export function listWebhooks(): Webhook[] {
  throw notImplementedError('P2', 'webhooks');
}

export function getDelivery(_id: number): WebhookDelivery | undefined {
  throw notImplementedError('P2', 'webhooks');
}

/** Deletes deliveries older than 14 days (task core.webhook_deliveries_purge); returns the count. */
export function purgeDeliveries(db: Database, now: number): number {
  return db.prepare('DELETE FROM webhook_deliveries WHERE created_at < ?').run(now - 14 * 24 * 3600_000).changes;
}
