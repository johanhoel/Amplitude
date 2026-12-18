// The link picker search (PLAN 7.4, 12.5): published posts of the searchable types in one language, best match
// first, or the latest ones when nothing is typed. The command palette search of 13.17 is P2. Owner: W4.
import type { Router } from 'express';
import { z } from 'zod';
import type { AppDeps } from '../app.js';
import { requireCap } from '../auth/guard.js';
import { getPostType, searchableTypes } from '../content/post-types.js';
import { toSummaries, type PostRow } from '../content/rows.js';
import { SEARCH_MAX_CHARS, searchPosts } from '../content/search.js';
import { getOption } from '../db/options.js';
import { HttpError, parseWith } from '../runtime/errors.js';
import { notImplemented } from './index.js';

const LIMIT = 20;

const searchQuery = z
  .object({
    q: z.string().max(SEARCH_MAX_CHARS * 2).optional(),
    lang: z.string().regex(/^[a-z]{2,3}(-[a-z0-9]{2,8})?$/).optional(),
    type: z.string().regex(/^[a-z][a-z0-9_]{0,19}$/).optional(),
  })
  .strict();

export function register(router: Router, deps: AppDeps): void {
  const { db } = deps;

  router.all('/search/admin', notImplemented('P2'));

  router.get('/search', async (req, res) => {
    await requireCap(res, 'edit_posts');
    const q = parseWith(searchQuery, req.query);
    const def = getOption<unknown>(db, 'default_language', 'en');
    const lang = q.lang ?? (typeof def === 'string' && def !== '' ? def : 'en');
    if (q.type !== undefined && !getPostType(q.type)) throw new HttpError(404, 'not_found');
    const types = q.type !== undefined ? [q.type] : searchableTypes();
    let rows: PostRow[];
    if (q.q !== undefined && q.q.trim() !== '') {
      rows = searchPosts(db, { q: q.q, lang, types, limit: LIMIT }).hits.map((h) => h.row);
    } else if (types.length === 0) {
      rows = [];
    } else {
      rows = db
        .prepare(
          `SELECT * FROM posts WHERE status = 'published' AND lang = ? AND type IN (${types.map(() => '?').join(', ')})
            ORDER BY published_at DESC, id DESC LIMIT ?`,
        )
        .all(lang, ...types, LIMIT) as PostRow[];
    }
    const items = await toSummaries(db, rows);
    res.json(items.map((p) => ({ id: p.id, type: p.type, title: p.title, link: p.link, lang: p.lang, translationGroup: p.translationGroup })));
  });
}
