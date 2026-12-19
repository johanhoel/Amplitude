// The save pipeline (PLAN 4.9, 3.5): every write of a post goes through it, from the posts API, imports, starters
// and plugins. In order: the body against zod, the stored post and the capabilities (6.2, 6.3), the document
// (checkDocument: limits, shapes, migrations, attributes, nesting, html trust, embeds, links), meta, the
// `post.before_save` filter, the fields that depend on other rows (parent, author, media, terms, status, slug),
// then content_text, content_hash and the usage rows, written in one transaction with the version check, the
// revision and the old paths. Actions fire after the commit.
import { randomUUID } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import { capabilitySet, type CapabilitySet } from '@folio/shared/caps';
import type { Post, PostInput, User } from '@folio/shared/hooks';
import { collectMediaIds, collectPatternRefs, type FolioDoc, type PostStatus } from '@folio/shared/schema';
import { hashPassword } from '../auth/passwords.js';
import { can, getUserById } from '../auth/users.js';
import { getOption } from '../db/options.js';
import { adminLanguage } from '../i18n/admin-language.js';
import { translatorFor } from '../i18n/catalogs.js';
import { liveMediaRow } from '../media/library.js';
import { HttpError, parseWith, type ErrorDetail } from '../runtime/errors.js';
import { applyFilters, doAction } from '../runtime/hooks.js';
import { contentText, contentHash } from './content-text.js';
import { contentContext } from './context.js';
import { checkDocument } from './doc.js';
import { checkMeta, translatableMeta } from './meta.js';
import { postPath } from './permalink.js';
import { getPostType, supports, type RegisteredPostType } from './post-types.js';
import { addRevision, latestRevisionId, pruneRevisions, type RevisionReason } from './revisions.js';
import { EMPTY_DOC, capPostOf, getPostRow, parseDoc, readMeta, toPost, type PostRow } from './rows.js';
import { saveInputSchema } from './schema.js';
import { cleanSlug, uniqueSlug } from './slugs.js';

/** A warning a save answers with next to a 200 (7.2): `html_sanitized`, `machine_translation_failed`. */
export interface Warning {
  code: string;
  /** In the user's admin language. */
  message: string;
  blockId?: string;
}

export type SaveInput = PostInput & { id?: number; type: string; lang: string };

export interface SaveOptions {
  /** Why the revision was made: 'save', 'publish', 'restore' or 'import'. */
  reason?: string;
  /** A WXR or starter import (13.16, 10.5). */
  importing?: boolean;
}

/** savePost's options: the pipeline's, and the version the caller's copy is based on (If-Match, 7.1). */
export interface SavePostOptions extends SaveOptions {
  ifMatch?: number;
}

export interface SaveResult {
  post: Post;
  previous: Post | null;
  warnings: Warning[];
  /** The revision this save made, or the latest one when the content did not change; null without revisions. */
  revisionId: number | null;
}

/** Who saved the version a stale request did not know about: 409 `conflict` (7.2, 12.10). */
export interface ConflictInfo {
  version: number;
  updatedAt: number;
  updatedBy: { id: number; name: string } | null;
}

/**
 * 409 `conflict`: the post moved past the version the request was based on. Its one detail names who saved it and
 * carries the version, time and saver of 12.10.
 */
export class PostConflictError extends HttpError {
  readonly current: ConflictInfo;
  constructor(current: ConflictInfo) {
    const { version, updatedAt, updatedBy } = current;
    // i18n-keys: content.conflict.saved_by content.conflict.saved
    const detail: ErrorDetail = updatedBy
      ? { path: 'version', key: 'content.conflict.saved_by', vars: { name: updatedBy.name } }
      : { path: 'version', key: 'content.conflict.saved' };
    super(409, 'conflict', undefined, {}, { details: [{ ...detail, extra: { version, updatedAt, updatedBy } }] });
    this.current = current;
  }
}

/** Statuses that make a post public or scheduled, which need publish_post (6.3). */
const PUBLISHING: ReadonlySet<PostStatus> = new Set(['published', 'scheduled', 'private']);
/** Statuses whose posts have their slug and pretty path. */
const ROUTED: ReadonlySet<PostStatus> = new Set(['published', 'scheduled', 'private']);

export function typeCaps(type: string): CapabilitySet {
  return capabilitySet(type, getPostType(type)?.capabilityType);
}

function invalid(details: ErrorDetail[]): HttpError {
  return new HttpError(422, 'validation_failed', undefined, {}, { details });
}

/** The version, time and last saver of a stored post, for the 409 body. */
export function conflictInfo(db: Database, row: Pick<PostRow, 'id' | 'version' | 'updated_at' | 'author_id'>): ConflictInfo {
  const last = db
    .prepare(
      `SELECT u.id, u.display_name FROM revisions r JOIN users u ON u.id = r.author_id
        WHERE r.post_id = ? ORDER BY r.id DESC LIMIT 1`,
    )
    .get(row.id) as { id: number; display_name: string } | undefined;
  const author = last ?? (row.author_id === null ? undefined : (db.prepare('SELECT id, display_name FROM users WHERE id = ?').get(row.author_id) as typeof last));
  return { version: row.version, updatedAt: row.updated_at, updatedBy: author ? { id: author.id, name: author.display_name } : null };
}

/** True when a language is one of the site's content languages (5.1 `languages`). */
function isContentLanguage(db: Database, lang: string): boolean {
  return db.prepare('SELECT 1 FROM languages WHERE code = ?').get(lang) !== undefined;
}

/** Ids of a post's descendants, for the old paths of children when a parent's path changes. */
export function descendants(db: Database, id: number): number[] {
  const out: number[] = [];
  const queue = [id];
  const children = db.prepare("SELECT id FROM posts WHERE parent_id = ? AND status <> 'trash'");
  while (queue.length > 0 && out.length < 5000) {
    const next = queue.shift();
    if (next === undefined) break;
    for (const c of children.all(next) as { id: number }[]) {
      if (!out.includes(c.id) && c.id !== id) {
        out.push(c.id);
        queue.push(c.id);
      }
    }
  }
  return out;
}

/** Paths of published posts by id, for comparing before and after a save. */
export function publishedPaths(db: Database, ids: readonly number[]): Map<number, string> {
  const out = new Map<number, string>();
  for (const id of ids) {
    const row = getPostRow(db, id);
    if (row && row.status === 'published') out.set(id, postPath(db, row));
  }
  return out;
}

/** Records the old paths of published posts whose path changed (5.1 `old_paths`); returns the changes. */
export function recordOldPaths(db: Database, before: Map<number, string>, now: number): Array<{ id: number; oldPath: string; newPath: string }> {
  const changed: Array<{ id: number; oldPath: string; newPath: string }> = [];
  const after = publishedPaths(db, [...before.keys()]);
  for (const [id, oldPath] of before) {
    const newPath = after.get(id);
    if (newPath === undefined || newPath === oldPath) continue;
    db.prepare('INSERT OR REPLACE INTO old_paths (path, post_id, created_at) VALUES (?, ?, ?)').run(oldPath, id, now);
    changed.push({ id, oldPath, newPath });
  }
  for (const newPath of after.values()) db.prepare('DELETE FROM old_paths WHERE path = ?').run(newPath);
  return changed;
}

/** Recounts `terms.count`: published posts in any language (5.1). */
export function recountTerms(db: Database, termIds: Iterable<number>): void {
  const update = db.prepare(
    `UPDATE terms SET count = (SELECT COUNT(*) FROM post_terms pt JOIN posts p ON p.id = pt.post_id
       WHERE pt.term_id = terms.id AND p.status = 'published') WHERE id = ?`,
  );
  for (const id of new Set(termIds)) update.run(id);
}

export function termIdsOf(db: Database, postId: number): number[] {
  return (db.prepare('SELECT term_id FROM post_terms WHERE post_id = ?').all(postId) as { term_id: number }[]).map((r) => r.term_id);
}

/** Checks parent, author, featured image and terms against the database; returns the problems. */
async function checkRelations(
  db: Database,
  user: User,
  type: RegisteredPostType,
  caps: CapabilitySet,
  next: { id: number | null; lang: string; parentId: number | null; authorId: number; featuredMediaId: number | null },
  terms: Record<string, number[]> | undefined,
  previousAuthor: number | null,
): Promise<ErrorDetail[]> {
  const details: ErrorDetail[] = [];
  if (next.parentId !== null) {
    if (!type.hierarchical) {
      // i18n-keys: content.validation.parent_not_allowed content.validation.parent_invalid
      details.push({ path: 'parentId', key: 'content.validation.parent_not_allowed' });
    } else {
      const parent = getPostRow(db, next.parentId);
      let ok = parent !== undefined && parent.type === type.name && parent.lang === next.lang && parent.status !== 'trash' && parent.status !== 'auto-draft';
      // A post may not sit under itself or one of its descendants.
      let cursor: number | null = next.parentId;
      const seen = new Set<number>();
      while (ok && cursor !== null) {
        if (cursor === next.id || seen.has(cursor)) ok = false;
        seen.add(cursor);
        const row = db.prepare('SELECT parent_id FROM posts WHERE id = ?').get(cursor) as { parent_id: number | null } | undefined;
        cursor = row?.parent_id ?? null;
      }
      if (!ok) details.push({ path: 'parentId', key: 'content.validation.parent_invalid' });
    }
  }
  if (next.authorId !== (previousAuthor ?? user.id)) {
    if (!(await can(user, caps.editOthers))) throw new HttpError(403, 'forbidden');
    const author = getUserById(db, next.authorId);
    if (!author || author.disabledAt !== null || !(await can(author, caps.edit))) {
      // i18n-keys: content.validation.author_invalid
      details.push({ path: 'authorId', key: 'content.validation.author_invalid' });
    }
  }
  if (next.featuredMediaId !== null && !liveMediaRow(db, next.featuredMediaId)) {
    // i18n-keys: content.validation.media_not_found
    details.push({ path: 'featuredMediaId', key: 'content.validation.media_not_found' });
  }
  for (const [taxonomy, ids] of Object.entries(terms ?? {})) {
    if (!(type.taxonomies ?? []).includes(taxonomy)) {
      // i18n-keys: content.validation.taxonomy_not_allowed
      details.push({ path: `terms.${taxonomy}`, key: 'content.validation.taxonomy_not_allowed' });
      continue;
    }
    for (const [i, termId] of ids.entries()) {
      const term = db.prepare('SELECT taxonomy FROM terms WHERE id = ?').get(termId) as { taxonomy: string } | undefined;
      if (!term || term.taxonomy !== taxonomy) {
        // i18n-keys: content.validation.term_not_found
        details.push({ path: `terms.${taxonomy}[${i}]`, key: 'content.validation.term_not_found' });
      } else if (!(await can(user, 'assign_term', { taxonomy }))) {
        throw new HttpError(403, 'forbidden');
      }
    }
  }
  return details;
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function revisionReason(opts: SavePostOptions, input: PostInput, from: PostStatus | null, to: PostStatus): RevisionReason {
  const asked = opts.reason;
  if (asked === 'save' || asked === 'publish' || asked === 'restore' || asked === 'import') return asked;
  if (opts.importing) return 'import';
  if (input.saveReason === 'restore') return 'restore';
  if (to === 'published' && from !== 'published') return 'publish';
  return 'save';
}

/**
 * The save pipeline with what the posts API needs on top of runSavePipeline: the If-Match version and the id of
 * the revision. Throws HttpError 403, 404, 409 (PostConflictError) and 422.
 */
export async function savePost(rawInput: SaveInput, user: User, opts: SavePostOptions = {}): Promise<SaveResult> {
  const { db, registry } = contentContext();
  const now = Date.now();

  // 1. The body.
  const input = parseWith(saveInputSchema, rawInput);

  // The stored post, the type, the language and the edit capability.
  const prevRow = input.id === undefined ? undefined : getPostRow(db, input.id);
  if (input.id !== undefined && prevRow === undefined) throw new HttpError(404, 'not_found');
  const type = getPostType(input.type);
  if (!type) {
    // i18n-keys: content.validation.unknown_post_type
    throw invalid([{ path: 'type', key: 'content.validation.unknown_post_type' }]);
  }
  const caps = typeCaps(type.name);
  if (prevRow) {
    if (!(await can(user, 'edit_post', capPostOf(prevRow)))) throw new HttpError(403, 'forbidden');
    if (prevRow.type !== input.type || prevRow.lang !== input.lang) {
      // i18n-keys: content.validation.type_mismatch
      throw invalid([{ path: prevRow.type !== input.type ? 'type' : 'lang', key: 'content.validation.type_mismatch' }]);
    }
    if (prevRow.status === 'trash') {
      // i18n-keys: content.validation.in_trash
      throw invalid([{ path: 'status', key: 'content.validation.in_trash' }]);
    }
    if (opts.ifMatch !== undefined && opts.ifMatch !== prevRow.version) throw new PostConflictError(conflictInfo(db, prevRow));
  } else {
    if (!(await can(user, caps.edit))) throw new HttpError(403, 'forbidden');
    if (!isContentLanguage(db, input.lang)) {
      // i18n-keys: content.validation.unknown_language
      throw invalid([{ path: 'lang', key: 'content.validation.unknown_language' }]);
    }
  }
  const isNew = prevRow === undefined;
  const previous = prevRow ? await toPost(db, prevRow, now) : null;
  const previousDoc = prevRow ? parseDoc(prevRow.doc) : null;
  const unfilteredHtml = await can(user, 'unfiltered_html');

  // 2 to 7. The document, then meta.
  const warnings: Array<{ code: 'html_sanitized'; blockId: string }> = [];
  let checkedDoc: FolioDoc | undefined;
  if (input.doc !== undefined) {
    const checked = checkDocument({ doc: input.doc, registry, previousDoc, unfilteredHtml });
    checkedDoc = checked.doc;
    warnings.push(...checked.warnings);
    input.doc = checked.doc;
  }
  if (input.meta !== undefined) {
    const { values, details } = checkMeta(type.name, input.meta);
    if (details.length > 0) throw invalid(details);
    input.meta = values;
  }

  // 8. Plugins may change the input or refuse it with a ValidationError (a 422).
  const checkedJson = checkedDoc === undefined ? '' : JSON.stringify(checkedDoc);
  const { id: _id, type: _type, lang: _lang, ...postInput } = input;
  const filtered = await applyFilters('post.before_save', { ...postInput, type: input.type, lang: input.lang }, { user, isNew, previous });
  const after = parseWith(saveInputSchema, { ...filtered, ...(input.id === undefined ? {} : { id: input.id }), type: input.type, lang: input.lang });
  // A filter that returned another document, or changed the checked one in place, has it checked again.
  if (after.doc !== undefined && (checkedDoc === undefined || JSON.stringify(after.doc) !== checkedJson)) {
    const rechecked = checkDocument({ doc: after.doc, registry, previousDoc, unfilteredHtml });
    after.doc = rechecked.doc;
    for (const w of rechecked.warnings) if (!warnings.some((x) => x.blockId === w.blockId)) warnings.push(w);
  }
  if (after.meta !== undefined) {
    const { values, details } = checkMeta(type.name, after.meta);
    if (details.length > 0) throw invalid(details);
    after.meta = values;
  }

  // The fields that depend on the stored post, the user and other rows.
  const fromStatus: PostStatus | null = prevRow?.status ?? null;
  let status: PostStatus = after.status ?? (prevRow ? (prevRow.status === 'auto-draft' ? 'draft' : prevRow.status) : 'draft');
  if (status === 'trash' || (status === 'auto-draft' && prevRow !== undefined && prevRow.status !== 'auto-draft')) {
    // i18n-keys: content.validation.status_not_allowed
    throw invalid([{ path: 'status', key: 'content.validation.status_not_allowed' }]);
  }
  if (PUBLISHING.has(status) && status !== fromStatus) {
    const target = { ...capPostOf(prevRow ?? { type: type.name, status: 'draft', author_id: user.id }), status };
    if (!(await can(user, 'publish_post', target))) status = 'pending';
  }
  let publishedAt: number | null = after.publishedAt !== undefined ? after.publishedAt : (prevRow?.published_at ?? null);
  if (status === 'published') {
    if (after.publishedAt !== undefined && after.publishedAt !== null && after.publishedAt > now) status = 'scheduled';
    else if (publishedAt === null || (fromStatus === 'scheduled' && after.publishedAt === undefined)) publishedAt = now;
  }
  if (status === 'scheduled') {
    if (publishedAt === null) {
      // i18n-keys: content.validation.schedule_needs_date
      throw invalid([{ path: 'publishedAt', key: 'content.validation.schedule_needs_date' }]);
    }
    if (publishedAt <= now) status = 'published';
  }
  if (status === 'private' && publishedAt === null) publishedAt = now;

  const title = after.title ?? prevRow?.title ?? '';
  const excerpt = after.excerpt ?? prevRow?.excerpt ?? '';
  const doc: FolioDoc = after.doc ?? previousDoc ?? EMPTY_DOC;
  const parentId = after.parentId !== undefined ? after.parentId : (prevRow?.parent_id ?? null);
  const authorId = after.authorId ?? prevRow?.author_id ?? user.id;
  const featuredMediaId = after.featuredMediaId !== undefined ? after.featuredMediaId : (prevRow?.featured_media_id ?? null);
  const relationProblems = await checkRelations(
    db,
    user,
    type,
    caps,
    { id: prevRow?.id ?? null, lang: input.lang, parentId, authorId, featuredMediaId },
    after.terms,
    prevRow ? prevRow.author_id : null,
  );
  if (relationProblems.length > 0) throw invalid(relationProblems);

  let slug = after.slug !== undefined ? cleanSlug(after.slug, input.lang) : (prevRow?.slug ?? '');
  if (slug === '' && ROUTED.has(status) && title !== '') slug = cleanSlug(title, input.lang);
  if (slug !== '' && status !== 'auto-draft') {
    slug = uniqueSlug(db, { type: type.name, lang: input.lang, parentId, excludeId: prevRow?.id ?? null }, slug);
  }

  const passwordHash =
    after.password === undefined ? (prevRow?.password_hash ?? null) : after.password === null ? null : await hashPassword(after.password);
  const commentStatus =
    after.commentStatus ??
    prevRow?.comment_status ??
    (supports(type, 'comments') && !type.hierarchical && getOption<boolean>(db, 'comments_default_open', true) ? 'open' : 'closed');
  const layout = after.layout ?? prevRow?.layout ?? getOption<string>(db, 'default_layout', 'default');
  const menuOrder = after.menuOrder ?? prevRow?.menu_order ?? 0;
  const sticky = after.sticky ?? (prevRow ? prevRow.sticky === 1 : false);

  // 9. What the document gives: text, hash and usage.
  const storedMeta = prevRow ? readMeta(db, prevRow.id) : {};
  const meta = { ...storedMeta, ...(after.meta ?? {}) };
  const text = passwordHash !== null ? '' : contentText(doc, registry);
  const hash = contentHash({ title, excerpt, meta: translatableMeta(type.name, meta), doc }, registry);
  const docJson = JSON.stringify(doc);
  const mediaIds = collectMediaIds(doc);
  const patternRefs = collectPatternRefs(doc);
  const reason = revisionReason(opts, input, fromStatus, status);
  const contentChanged =
    isNew || prevRow.title !== title || prevRow.excerpt !== excerpt || prevRow.doc !== docJson || !sameJson(storedMeta, meta);
  const makeRevision = supports(type, 'revisions') && status !== 'auto-draft';

  const watched = prevRow && prevRow.status === 'published' ? [prevRow.id, ...(type.hierarchical ? descendants(db, prevRow.id) : [])] : [];
  const pathsBefore = publishedPaths(db, watched);
  const termsBefore = prevRow ? termIdsOf(db, prevRow.id) : [];
  // `post.published` is for the first publish (9.7): a post that went live before has a publish revision.
  const publishedBefore =
    prevRow !== undefined && db.prepare("SELECT 1 FROM revisions WHERE post_id = ? AND reason = 'publish' LIMIT 1").get(prevRow.id) !== undefined;

  let postId = prevRow?.id ?? 0;
  let revisionId: number | null = null;
  let pathChanges: Array<{ id: number; oldPath: string; newPath: string }> = [];
  db.transaction(() => {
    if (prevRow) {
      const result = db
        .prepare(
          `UPDATE posts SET status = ?, title = ?, slug = ?, excerpt = ?, doc = ?, content_text = ?, content_hash = ?,
             author_id = ?, parent_id = ?, menu_order = ?, featured_media_id = ?, layout = ?, password_hash = ?,
             comment_status = ?, sticky = ?, published_at = ?, updated_at = ?, version = version + 1
           WHERE id = ? AND version = ?`,
        )
        .run(
          status, title, slug, excerpt, docJson, text, hash, authorId, parentId, menuOrder, featuredMediaId, layout, passwordHash,
          commentStatus, sticky ? 1 : 0, publishedAt, now, prevRow.id, prevRow.version,
        );
      if (result.changes === 0) {
        const current = getPostRow(db, prevRow.id);
        if (!current) throw new HttpError(404, 'not_found');
        throw new PostConflictError(conflictInfo(db, current));
      }
    } else {
      const result = db
        .prepare(
          `INSERT INTO posts (type, status, lang, translation_group, author_id, parent_id, menu_order, title, slug, excerpt,
             doc, content_text, content_hash, featured_media_id, layout, password_hash, comment_status, sticky,
             published_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          type.name, status, input.lang, randomUUID(), authorId, parentId, menuOrder, title, slug, excerpt, docJson, text, hash,
          featuredMediaId, layout, passwordHash, commentStatus, sticky ? 1 : 0, publishedAt, now, now,
        );
      postId = Number(result.lastInsertRowid);
    }
    // A routed post always has a slug; one that came out empty is its id (11.5).
    if (slug === '' && ROUTED.has(status)) {
      const own = uniqueSlug(db, { type: type.name, lang: input.lang, parentId, excludeId: postId }, String(postId));
      db.prepare('UPDATE posts SET slug = ? WHERE id = ?').run(own, postId);
    }

    for (const [key, value] of Object.entries(after.meta ?? {})) {
      db.prepare(
        'INSERT INTO post_meta (post_id, key, value) VALUES (?, ?, ?) ON CONFLICT(post_id, key) DO UPDATE SET value = excluded.value',
      ).run(postId, key, JSON.stringify(value ?? null));
    }
    for (const [taxonomy, ids] of Object.entries(after.terms ?? {})) {
      db.prepare('DELETE FROM post_terms WHERE post_id = ? AND term_id IN (SELECT id FROM terms WHERE taxonomy = ?)').run(postId, taxonomy);
      for (const termId of new Set(ids)) db.prepare('INSERT OR IGNORE INTO post_terms (post_id, term_id) VALUES (?, ?)').run(postId, termId);
    }
    // Posts outside every category go to the default category once they leave auto-draft (5.4).
    if ((type.taxonomies ?? []).includes('category') && status !== 'auto-draft') {
      const hasCategory = db
        .prepare("SELECT 1 FROM post_terms pt JOIN terms t ON t.id = pt.term_id WHERE pt.post_id = ? AND t.taxonomy = 'category'")
        .get(postId);
      const fallback = getOption<number | null>(db, 'default_category', null);
      if (!hasCategory && typeof fallback === 'number') {
        const exists = db.prepare("SELECT 1 FROM terms WHERE id = ? AND taxonomy = 'category'").get(fallback);
        if (exists) db.prepare('INSERT OR IGNORE INTO post_terms (post_id, term_id) VALUES (?, ?)').run(postId, fallback);
      }
    }

    db.prepare('DELETE FROM media_usage WHERE post_id = ?').run(postId);
    if (mediaIds.length > 0) {
      const known = db
        .prepare(`SELECT id FROM media WHERE id IN (${mediaIds.map(() => '?').join(', ')})`)
        .all(...mediaIds) as { id: number }[];
      for (const m of known) db.prepare('INSERT INTO media_usage (post_id, media_id) VALUES (?, ?)').run(postId, m.id);
    }
    db.prepare('DELETE FROM pattern_usage WHERE post_id = ?').run(postId);
    for (const group of patternRefs) db.prepare('INSERT OR IGNORE INTO pattern_usage (post_id, pattern_group) VALUES (?, ?)').run(postId, group);

    if (makeRevision) {
      const latest = latestRevisionId(db, postId);
      if (contentChanged || latest === null || reason !== 'save') {
        revisionId = addRevision(db, {
          postId,
          authorId: user.id,
          reason,
          title,
          excerpt,
          doc: docJson,
          meta: JSON.stringify(meta),
          contentHash: hash,
          now,
        });
        pruneRevisions(db, postId);
      } else {
        revisionId = latest;
      }
    }

    pathChanges = recordOldPaths(db, pathsBefore, now);
    if (!opts.importing) db.prepare('DELETE FROM autosaves WHERE post_id = ? AND user_id = ?').run(postId, user.id);
    recountTerms(db, [...termsBefore, ...termIdsOf(db, postId)]);
  })();

  const row = getPostRow(db, postId);
  if (!row) throw new HttpError(404, 'not_found');
  const post = await toPost(db, row);
  const tr = translatorFor('admin', adminLanguage(user, db));
  const out: Warning[] = warnings.map((w) => ({
    code: w.code,
    // i18n-keys: content.warnings.html_sanitized
    message: tr(`content.warnings.${w.code}`),
    blockId: w.blockId,
  }));

  await doAction('post.saved', { post, previous, isNew, user });
  if (fromStatus !== null && fromStatus !== status) await doAction('post.status_changed', { post, from: fromStatus, to: status, user });
  if (status === 'published' && fromStatus !== 'published' && (!publishedBefore || fromStatus === 'scheduled')) {
    await doAction('post.published', { post });
  }
  for (const change of pathChanges) {
    const changed = change.id === post.id ? post : await toPost(db, getPostRow(db, change.id) ?? row);
    await doAction('post.path_changed', { post: changed, oldPath: change.oldPath, newPath: change.newPath });
  }
  if (status === 'published' || fromStatus === 'published') await doAction('content.changed', { kind: 'post', ids: [post.id] });
  return { post, previous, warnings: out, revisionId };
}

/** The save pipeline of 3.5. */
export async function runSavePipeline(input: SaveInput, user: User, opts?: SaveOptions): Promise<{ post: Post; warnings: Warning[] }> {
  const { post, warnings } = await savePost(input, user, opts ?? {});
  return { post, warnings };
}
