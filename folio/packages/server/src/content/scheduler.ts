// The content tasks of PLAN 13.10: `core.publish_scheduled` (every minute: scheduled posts whose time passed become
// published) and `core.autosave_cleanup` (daily: autosaves older than 30 days). The trash purge is P2.
import type { Database } from 'better-sqlite3';
import { doAction } from '../runtime/hooks.js';
import { registerTask } from '../runtime/tasks.js';
import { purgeAutosaves } from './autosave.js';
import { contentLog } from './context.js';
import { getPostType, supports } from './post-types.js';
import { addRevision, pruneRevisions } from './revisions.js';
import { getPostRow, readMeta, toPost } from './rows.js';
import { recountTerms, termIdsOf } from './save.js';

/** Publishes the scheduled posts that are due; returns their ids. */
export async function publishScheduled(db: Database, now: number): Promise<number[]> {
  const due = db
    .prepare("SELECT id FROM posts WHERE status = 'scheduled' AND published_at IS NOT NULL AND published_at <= ? ORDER BY published_at, id LIMIT 500")
    .all(now) as { id: number }[];
  const published: number[] = [];
  for (const { id } of due) {
    const changed = db.transaction(() => {
      const result = db
        .prepare("UPDATE posts SET status = 'published', updated_at = ?, version = version + 1 WHERE id = ? AND status = 'scheduled'")
        .run(now, id);
      if (result.changes === 0) return false;
      recountTerms(db, termIdsOf(db, id));
      // A publish revision marks when it went live, and that it has been published (post.published fires once).
      const row = getPostRow(db, id);
      if (row && supports(getPostType(row.type), 'revisions')) {
        addRevision(db, {
          postId: id,
          authorId: null,
          reason: 'publish',
          title: row.title,
          excerpt: row.excerpt,
          doc: row.doc,
          meta: JSON.stringify(readMeta(db, id)),
          contentHash: row.content_hash,
          now,
        });
        pruneRevisions(db, id);
      }
      return true;
    })();
    if (!changed) continue;
    published.push(id);
    const row = getPostRow(db, id);
    if (!row) continue;
    const post = await toPost(db, row, now);
    try {
      await doAction('post.status_changed', { post, from: 'scheduled', to: 'published', user: null });
      await doAction('post.published', { post });
    } catch (err) {
      contentLog().error('scheduled publish: a listener failed', { postId: id, error: err instanceof Error ? err.message : String(err) });
    }
  }
  if (published.length > 0) await doAction('content.changed', { kind: 'post', ids: published });
  return published;
}

/** Registers the content tasks on the task runner (13.10). */
export function registerContentTasks(db: Database): void {
  registerTask({
    owner: 'core',
    name: 'core.publish_scheduled',
    schedule: 'every:60',
    run: async ({ now }) => {
      await publishScheduled(db, now);
    },
  });
  registerTask({
    owner: 'core',
    name: 'core.autosave_cleanup',
    schedule: 'daily:03:20',
    run: async ({ now }) => {
      purgeAutosaves(db, now);
    },
  });
}
