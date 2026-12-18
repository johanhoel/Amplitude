// Webhook events (PLAN 9.11, 13.13, 3.5): core's events, mapped from hooks, and the events plugins register as
// `<plugin>.<event>`. emitEvent queues one delivery job per enabled webhook that subscribes to the event, after the
// current transaction commits. Deliveries start in P2, when webhooks can be created.

export interface WebhookEvent {
  name: string;
  /** A key in the owner's domain. */
  label: string;
  owner: string;
}

/** Core's events (9.11) and `webhook.test`, which only Send test uses. */
export const CORE_EVENTS: readonly WebhookEvent[] = [
  { name: 'post.published', label: 'server.webhooks.event.post_published', owner: 'core' },
  { name: 'post.updated', label: 'server.webhooks.event.post_updated', owner: 'core' },
  { name: 'post.trashed', label: 'server.webhooks.event.post_trashed', owner: 'core' },
  { name: 'post.deleted', label: 'server.webhooks.event.post_deleted', owner: 'core' },
  { name: 'media.uploaded', label: 'server.webhooks.event.media_uploaded', owner: 'core' },
  { name: 'comment.created', label: 'server.webhooks.event.comment_created', owner: 'core' },
  { name: 'comment.approved', label: 'server.webhooks.event.comment_approved', owner: 'core' },
  { name: 'user.created', label: 'server.webhooks.event.user_created', owner: 'core' },
];

const registry = new Map<string, WebhookEvent>(CORE_EVENTS.map((e) => [e.name, e]));

/** Registers a plugin event (`api.webhooks.registerEvent`). The name must be `<owner>.<event>`. */
export function registerEvent(d: WebhookEvent): void {
  if (d.owner === 'core' || !d.name.startsWith(`${d.owner}.`)) {
    throw new Error(`Webhook event "${d.name}" must be named "${d.owner}.<event>"`);
  }
  registry.set(d.name, d);
}

/** Every event: core first, then plugin events by name (`GET /api/v1/webhooks/events`). */
export function webhookEvents(): WebhookEvent[] {
  const all = [...registry.values()];
  return [...all.filter((e) => e.owner === 'core'), ...all.filter((e) => e.owner !== 'core').sort((a, b) => a.name.localeCompare(b.name))];
}

export function isWebhookEvent(name: string): boolean {
  return registry.has(name);
}

/** Plugin events end on deactivate; deliveries already queued still go out (9.4). */
export function unregisterOwner(owner: string): void {
  for (const [name, e] of registry) if (e.owner === owner && owner !== 'core') registry.delete(name);
}

/**
 * Queues deliveries of an event (3.5). Throws for a name nobody registered. Until P2 no webhook can exist, so
 * nothing is queued.
 */
export function emitEvent(name: string, _data: unknown): void {
  if (!registry.has(name)) throw new Error(`Unknown webhook event "${name}"`);
}
