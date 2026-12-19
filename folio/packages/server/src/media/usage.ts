// Where a media item is used (PLAN 5.1, 13.6): `media_usage`, which the save pipeline rebuilds for a post on each
// save, and the featured image of a post. Auto-drafts do not count. The library's "Used in N posts" and the 409
// `in_use` of a delete read it.
import type { Database } from 'better-sqlite3';
import type { User } from '@folio/shared/hooks';
import { can } from '../auth/users.js';
import { capPostOf, type PostRow } from '../content/rows.js';

export interface MediaUse {
  postId: number;
  title: string;
}

type UseRow = Pick<PostRow, 'id' | 'title' | 'type' | 'status' | 'author_id'>;

function usageRows(db: Database, mediaId: number): UseRow[] {
  return db
    .prepare(
      `SELECT id, title, type, status, author_id FROM posts
        WHERE status <> 'auto-draft'
          AND (id IN (SELECT post_id FROM media_usage WHERE media_id = ?) OR featured_media_id = ?)
        ORDER BY id`,
    )
    .all(mediaId, mediaId) as UseRow[];
}

export function mediaUsage(db: Database, mediaId: number): MediaUse[] {
  return usageRows(db, mediaId).map((r) => ({ postId: r.id, title: r.title }));
}

/**
 * mediaUsage as a user of the library sees it (7.4 `GET /media/:id`, the 409 `in_use`): a post they may not read
 * (6.3 `read_post`: someone else's draft or private post, a type they cannot edit) keeps its id and loses its title.
 */
export async function mediaUsageFor(db: Database, mediaId: number, user: User): Promise<MediaUse[]> {
  const out: MediaUse[] = [];
  for (const r of usageRows(db, mediaId)) {
    out.push({ postId: r.id, title: (await can(user, 'read_post', capPostOf(r))) ? r.title : '' });
  }
  return out;
}
