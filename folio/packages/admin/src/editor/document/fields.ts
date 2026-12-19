// Small rules of the document panel (PLAN 12.9) that the tests check without rendering.
import type { PostStatus } from '@folio/shared/schema';
import type { DocFields, ServerError } from '../store/doc-store';

export type Visibility = 'public' | 'private' | 'password';

/**
 * The visibility the panel shows: private by status, password-protected when a password is set here or the stored
 * post has one (and it is not being removed), else public.
 */
export function visibilityOf(fields: Pick<DocFields, 'status' | 'password'>, hasPassword: boolean): Visibility {
  if (fields.status === 'private') return 'private';
  if (typeof fields.password === 'string') return fields.password === '' ? 'public' : 'password';
  return hasPassword ? 'password' : 'public';
}

/**
 * The field changes of a visibility choice. `serverStatus` is the status on the server: leaving private goes back
 * to it, or to published when the post is private on the server too. A password-protected post keeps its stored
 * password (null) unless a new one is typed; public and private remove it ('', sent as null).
 */
export function visibilityPatch(choice: Visibility, fields: Pick<DocFields, 'status'>, serverStatus: PostStatus): Partial<DocFields> {
  const leavePrivate = (): PostStatus => (serverStatus === 'private' ? 'published' : serverStatus);
  if (choice === 'private') return { status: 'private', password: '' };
  const status = fields.status === 'private' ? leavePrivate() : fields.status;
  if (choice === 'public') return { status, password: '' };
  return { status, password: null };
}

/** The first message of the 422 errors for a post field ('slug', 'title', 'publishedAt'), or null. */
export function fieldError(errors: readonly ServerError[], field: string): string | null {
  const hit = errors.find((e) => e.blockId === undefined && (e.path === field || e.path.startsWith(`${field}.`)));
  return hit?.message ?? null;
}

/** True when a publish date lies ahead: saving then schedules the post. */
export function isFuture(at: number | null, now: number = Date.now()): boolean {
  return at !== null && at > now;
}
