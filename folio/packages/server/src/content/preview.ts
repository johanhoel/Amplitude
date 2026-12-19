// Preview tokens for unsaved posts (PLAN 12.11, 5.1 `preview_tokens`): 32 random bytes in base64url, of which only
// the sha256 is stored, valid for one hour, holding the unsaved title, excerpt, document, meta and layout. The
// document goes through checkDocument first, so a preview renders only what a save would store. The site's
// `/preview/:token` route (W6) reads it with readPreviewToken; `core.preview_tokens_cleanup` deletes old rows.
import { createHash, randomBytes } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import type { User } from '@folio/shared/hooks';
import type { FolioDoc } from '@folio/shared/schema';
import { can, getUserRow, toUser } from '../auth/users.js';
import { HttpError } from '../runtime/errors.js';
import { contentContext } from './context.js';
import { checkDocument } from './doc.js';
import { checkMeta } from './meta.js';
import { capPostOf, getPostRow, parseDoc, type PostRow } from './rows.js';

export const PREVIEW_TTL_MS = 3600_000;

/** The unsaved state a preview shows. */
export interface PreviewPayload {
  title: string;
  excerpt: string;
  doc: FolioDoc;
  meta: Record<string, unknown>;
  layout: string;
}

export interface PreviewToken {
  userId: number;
  postId: number;
  payload: PreviewPayload;
  expiresAt: number;
}

function tokenHash(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}

/** Stores the unsaved state of a post for one hour; returns the `/preview/<token>` URL. */
export async function createPreviewToken(
  row: PostRow,
  user: User,
  input: PreviewPayload,
  now = Date.now(),
): Promise<{ url: string; expiresAt: number }> {
  const { db, registry } = contentContext();
  const unfilteredHtml = await can(user, 'unfiltered_html');
  const { doc } = checkDocument({ doc: input.doc, registry, previousDoc: parseDoc(row.doc), unfilteredHtml });
  const { values, details } = checkMeta(row.type, input.meta);
  if (details.length > 0) throw new HttpError(422, 'validation_failed', undefined, {}, { details });
  const payload: PreviewPayload = { title: input.title, excerpt: input.excerpt, doc, meta: values, layout: input.layout };
  const token = randomBytes(32).toString('base64url');
  const expiresAt = now + PREVIEW_TTL_MS;
  db.prepare("INSERT INTO preview_tokens (token_hash, user_id, kind, post_id, payload, expires_at) VALUES (?, ?, 'post', ?, ?, ?)").run(
    tokenHash(token),
    user.id,
    row.id,
    JSON.stringify(payload),
    expiresAt,
  );
  return { url: `/preview/${token}`, expiresAt };
}

/** The preview behind a token, or null when it is unknown, expired, of another kind or its post is gone. */
export function readPreviewToken(db: Database, token: string, now = Date.now()): PreviewToken | null {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const row = db
    .prepare("SELECT user_id, post_id, payload, expires_at FROM preview_tokens WHERE token_hash = ? AND kind = 'post'")
    .get(tokenHash(token)) as { user_id: number; post_id: number | null; payload: string; expires_at: number } | undefined;
  if (!row || row.expires_at <= now || row.post_id === null) return null;
  let payload: PreviewPayload;
  try {
    payload = JSON.parse(row.payload) as PreviewPayload;
  } catch (_e) {
    return null;
  }
  return { userId: row.user_id, postId: row.post_id, payload, expiresAt: row.expires_at };
}

/**
 * What `/preview/:token` renders: the token and its post, or null. The token is a bearer secret, so each use checks
 * again that the post is not in the trash and that the user who made the token may still edit it (`edit_post`): a
 * demoted, disabled or removed user's previews stop working before the hour is up.
 */
export async function openPreview(db: Database, token: string, now = Date.now()): Promise<{ token: PreviewToken; row: PostRow } | null> {
  const found = readPreviewToken(db, token, now);
  if (!found) return null;
  const row = getPostRow(db, found.postId);
  if (!row || row.status === 'trash') return null;
  const creator = getUserRow(db, found.userId);
  if (!creator || !(await can(toUser(creator), 'edit_post', capPostOf(row)))) return null;
  return { token: found, row };
}
