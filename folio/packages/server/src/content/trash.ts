// Trash, restore and permanent delete of posts (PLAN 7.4, 5.1 `trash_prev_status`, 9.7). Moving to the trash keeps
// the row and remembers the status; restoring brings that status back with the slug made unique again, as another
// post may have taken it meanwhile. A permanent delete removes the row, its cascades and the menu items that
// pointed at its translation group when no post of the group is left.
import type { Database } from 'better-sqlite3';
import type { Post, User } from '@folio/shared/hooks';
import type { PostStatus } from '@folio/shared/schema';
import { can, userRef } from '../auth/users.js';
import { HttpError } from '../runtime/errors.js';
import { doAction } from '../runtime/hooks.js';
import { contentContext } from './context.js';
import { capPostOf, getPostRow, toPost, type PostRow } from './rows.js';
import { recountTerms, termIdsOf } from './save.js';
import { uniqueSlug } from './slugs.js';

function liveRow(db: Database, id: number): PostRow {
  const row = getPostRow(db, id);
  if (!row) throw new HttpError(404, 'not_found');
  return row;
}

async function requireDelete(user: User, row: PostRow): Promise<void> {
  if (!(await can(user, 'delete_post', capPostOf(row)))) throw new HttpError(403, 'forbidden');
}

/** Moves a post to the trash. A post already there is left as it is. */
export async function trashPost(id: number, user: User): Promise<Post> {
  const { db } = contentContext();
  const row = liveRow(db, id);
  await requireDelete(user, row);
  if (row.status === 'trash') return toPost(db, row);
  const now = Date.now();
  const terms = termIdsOf(db, id);
  db.transaction(() => {
    db.prepare(
      "UPDATE posts SET status = 'trash', trash_prev_status = ?, trashed_at = ?, updated_at = ?, version = version + 1 WHERE id = ?",
    ).run(row.status, now, now, id);
    db.prepare('DELETE FROM post_locks WHERE post_id = ?').run(id);
    recountTerms(db, terms);
  })();
  const post = await toPost(db, liveRow(db, id));
  await doAction('post.status_changed', { post, from: row.status, to: 'trash', user });
  await doAction('post.trashed', { post, user });
  if (row.status === 'published') await doAction('content.changed', { kind: 'post', ids: [id] });
  return post;
}

/** Brings a post back from the trash with its previous status (draft when none was kept). */
export async function restorePost(id: number, user: User): Promise<Post> {
  const { db } = contentContext();
  const row = liveRow(db, id);
  await requireDelete(user, row);
  if (row.status !== 'trash') return toPost(db, row);
  const kept = row.trash_prev_status;
  let status: PostStatus = kept !== null && kept !== 'trash' && kept !== 'auto-draft' ? kept : 'draft';
  // Without publish_post a post comes back as a draft (6.3: publishing is the publisher's call).
  if ((status === 'published' || status === 'scheduled' || status === 'private') && !(await can(user, 'publish_post', { ...capPostOf(row), status }))) {
    status = 'draft';
  }
  const now = Date.now();
  db.transaction(() => {
    const slug = row.slug === '' ? '' : uniqueSlug(db, { type: row.type, lang: row.lang, parentId: row.parent_id, excludeId: id }, row.slug);
    // The parent may have gone to the trash or been deleted while this post was there.
    const parent = row.parent_id === null ? undefined : getPostRow(db, row.parent_id);
    const parentId = parent && parent.status !== 'trash' ? parent.id : null;
    // A translation of the same group and language restored or made meanwhile keeps its place (posts_group_lang).
    const sibling = db
      .prepare("SELECT 1 FROM posts WHERE translation_group = ? AND lang = ? AND id <> ? AND status NOT IN ('auto-draft', 'trash')")
      .get(row.translation_group, row.lang, id);
    if (sibling !== undefined) {
      // i18n-keys: content.validation.translation_exists
      throw new HttpError(409, 'exists', undefined, {}, { details: [{ path: 'lang', key: 'content.validation.translation_exists' }] });
    }
    db.prepare(
      `UPDATE posts SET status = ?, slug = ?, parent_id = ?, trash_prev_status = NULL, trashed_at = NULL, updated_at = ?,
         version = version + 1 WHERE id = ?`,
    ).run(status, slug, parentId, now, id);
    recountTerms(db, termIdsOf(db, id));
  })();
  const post = await toPost(db, liveRow(db, id));
  await doAction('post.status_changed', { post, from: 'trash', to: status, user });
  await doAction('post.restored', { post, user });
  if (status === 'published') await doAction('content.changed', { kind: 'post', ids: [id] });
  return post;
}

/**
 * Deletes a post for good: its meta, terms, revisions, autosaves, locks, usage rows and old paths go with it
 * (ON DELETE CASCADE), children lose their parent, and menu items of its translation group go when it was the
 * group's last post. `by` is null for the CLI and tasks.
 */
export async function deletePost(id: number, user: User | null): Promise<void> {
  const { db } = contentContext();
  const row = liveRow(db, id);
  if (user !== null) await requireDelete(user, row);
  const post = await toPost(db, row);
  const terms = termIdsOf(db, id);
  db.transaction(() => {
    db.prepare('DELETE FROM posts WHERE id = ?').run(id);
    const left = db.prepare('SELECT 1 FROM posts WHERE translation_group = ? LIMIT 1').get(row.translation_group);
    if (left === undefined) db.prepare("DELETE FROM menu_items WHERE kind = 'post' AND post_group = ?").run(row.translation_group);
    recountTerms(db, terms);
  })();
  await doAction('post.deleted', { post, user, by: user === null ? null : userRef(user) });
  if (row.status === 'published') await doAction('content.changed', { kind: 'post', ids: [id] });
}
