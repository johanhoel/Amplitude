// Posts of every type, post types, autosave, previews, page order, slugs, sanitize and the editor context
// (PLAN 7.4, 12.10, 12.11). Owner: W4. Every write goes through the save pipeline in content/save.ts.
// Taxonomies, bulk actions and post locks answer 501 until P2, document analysis until P3.
import type { Request, Response, Router } from 'express';
import { z } from 'zod';
import type { Post, User } from '@folio/shared/hooks';
import type { ContentLanguage } from '@folio/shared/lang';
import { cloneWithNewIds, POST_STATUSES } from '@folio/shared/schema';
import type { AppDeps } from '../app.js';
import { requireCap, requireUser } from '../auth/guard.js';
import { can } from '../auth/users.js';
import { putAutosave, deleteAutosave, getAutosave } from '../content/autosave.js';
import { setContentContext } from '../content/context.js';
import { checkDocumentShape } from '../content/doc.js';
import { LIST_ORDER_BY, listPostRows, statusCounts, type ListQuery } from '../content/list.js';
import { metaFieldsFor } from '../content/meta.js';
import { languagePrefix } from '../content/permalink.js';
import { allPostTypes, getPostType, type RegisteredPostType } from '../content/post-types.js';
import { createPreviewToken } from '../content/preview.js';
import { capPostOf, getPostRow, parseDoc, toPost, toSummaries, type PostRow } from '../content/rows.js';
import { registerContentTasks } from '../content/scheduler.js';
import {
  descendants,
  publishedPaths,
  recordOldPaths,
  savePost,
  typeCaps,
} from '../content/save.js';
import { autosaveSchema, postInputSchema, previewSchema } from '../content/schema.js';
import { cleanSlug, slugTaken, uniqueSlug } from '../content/slugs.js';
import { deletePost, restorePost, trashPost } from '../content/trash.js';
import { getOption, getOptionIn } from '../db/options.js';
import { adminLanguage } from '../i18n/admin-language.js';
import { t } from '../i18n/catalogs.js';
import { mediaInfo } from '../media/serve.js';
import { siteUrl } from '../runtime/context.js';
import { HttpError, parseWith } from '../runtime/errors.js';
import { doAction } from '../runtime/hooks.js';
import { sanitize } from '../security/sanitize.js';
import { resolveTemplateForPost } from '../templates/registry.js';
import { notImplemented } from './index.js';

const ID_RE = /^[1-9]\d{0,15}$/;
const PER_PAGE_DEFAULT = 20;
const ORDER_MAX = 500;
const SANITIZE_MAX = 1_000_000;

const intString = (min: number, max: number) =>
  z
    .string()
    .regex(/^\d{1,16}$/)
    .transform(Number)
    .pipe(z.number().int().min(min).max(max));

const csvOf = <T extends z.ZodType<unknown, string>>(item: T, max: number) =>
  z
    .union([z.string(), z.array(z.string())])
    .transform((v) => (Array.isArray(v) ? v : [v]).flatMap((s) => s.split(',')).map((s) => s.trim()).filter((s) => s !== ''))
    .pipe(z.array(item).max(max));

const flag = z.enum(['0', '1', 'true', 'false']).transform((v) => v === '1' || v === 'true');
const langParam = z.string().regex(/^[a-z]{2,3}(-[a-z0-9]{2,8})?$/);
const typeParam = z.string().regex(/^[a-z][a-z0-9_]{0,19}$/);

const listQuery = z
  .object({
    type: typeParam.optional(),
    status: csvOf(z.enum(POST_STATUSES), 7).optional(),
    lang: langParam.optional(),
    author: csvOf(intString(1, Number.MAX_SAFE_INTEGER), 50).optional(),
    term: csvOf(intString(1, Number.MAX_SAFE_INTEGER), 50).optional(),
    search: z.string().max(200).optional(),
    parent: intString(0, Number.MAX_SAFE_INTEGER).optional(),
    sticky: flag.optional(),
    translationGroup: z.string().max(64).optional(),
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
    orderBy: z.enum(LIST_ORDER_BY).optional(),
    order: z.enum(['asc', 'desc']).optional(),
    page: intString(1, 100_000).optional(),
    perPage: intString(1, 100).optional(),
    counts: flag.optional(),
  })
  .strict();

const createBody = z.strictObject({
  type: typeParam,
  lang: langParam.optional(),
  title: postInputSchema.shape.title.optional(),
  doc: postInputSchema.shape.doc.optional(),
  templateId: z.string().min(1).max(100).optional(),
  parentId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable().optional(),
});

const getQuery = z.object({ context: z.enum(['view', 'edit']).optional() }).strict();
const deleteQuery = z.object({ force: flag.optional() }).strict();

const orderBody = z
  .array(
    z.strictObject({
      id: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
      parentId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable(),
      menuOrder: z.number().int().min(-1_000_000).max(1_000_000),
    }),
  )
  .min(1)
  .max(ORDER_MAX);

const slugQuery = z
  .object({
    type: typeParam,
    lang: langParam.optional(),
    slug: z.string().max(400),
    parentId: intString(0, Number.MAX_SAFE_INTEGER).optional(),
    exclude: intString(1, Number.MAX_SAFE_INTEGER).optional(),
  })
  .strict();

const sanitizeBody = z.strictObject({ html: z.string().max(SANITIZE_MAX) });
const contextQuery = z.object({ lang: langParam.optional() }).strict();

/** The editor features `GET /editor/context` reports (7.4), each named after the route it needs. */
export interface EditorFeatures {
  /** `GET /tokens` (P3). */
  tokens: boolean;
  /** `POST /blocks/render` (P3). */
  blockRender: boolean;
  /** `GET /users`, the author picker (P2). */
  users: boolean;
}

/**
 * What this server serves of those routes. Each one still answers 501 `not_implemented`, so the editor asks for
 * none of them and the browser shows no failed request. Turn a flag on in the change that builds its route.
 */
export const EDITOR_FEATURES: Readonly<EditorFeatures> = { tokens: false, blockRender: false, users: false };

function optionalUser(res: Response): User | null {
  const user: unknown = res.locals['user'];
  return typeof user === 'object' && user !== null ? (user as User) : null;
}

function postIdOf(req: Request): number {
  const raw = String(req.params['id'] ?? '');
  if (!ID_RE.test(raw)) throw new HttpError(404, 'not_found');
  return Number(raw);
}

function rowOf(deps: AppDeps, id: number): PostRow {
  const row = getPostRow(deps.db, id);
  if (!row) throw new HttpError(404, 'not_found');
  return row;
}

function defaultLanguage(deps: AppDeps): string {
  const lang = getOption<unknown>(deps.db, 'default_language', 'en');
  return typeof lang === 'string' && lang !== '' ? lang : 'en';
}

/** edit_post on the stored row, else 403 (or 404 for someone who may not even read it). */
async function requireEdit(res: Response, row: PostRow): Promise<User> {
  const user = requireUser(res);
  if (await can(user, 'edit_post', capPostOf(row))) return user;
  if (!(await can(user, 'read_post', capPostOf(row)))) throw new HttpError(404, 'not_found');
  throw new HttpError(403, 'forbidden');
}

/** A post type label in a language: literal after '=', the per-language label, else the key in its domain. */
function labelText(type: RegisteredPostType, lang: string, which: 'singular' | 'plural' | 'addNew'): string {
  const byLang = type.labels.byLang?.[lang];
  if (byLang && which !== 'addNew') return byLang[which];
  const label = type.labels[which] ?? type.labels.singular;
  if (label.startsWith('=')) return label.slice(1);
  // i18n-keys: content.types.post.singular content.types.post.plural content.types.post.add_new
  // i18n-keys: content.types.page.singular content.types.page.plural content.types.page.add_new
  return t(type.owner === 'core' ? 'admin' : `plugin.${type.owner}`, lang, label);
}

function postTypeView(type: RegisteredPostType, lang: string) {
  return {
    name: type.name,
    labels: { singular: labelText(type, lang, 'singular'), plural: labelText(type, lang, 'plural'), addNew: labelText(type, lang, 'addNew') },
    public: type.public,
    hierarchical: type.hierarchical,
    hasArchive: type.hasArchive,
    rewrite: type.rewrite,
    supports: type.supports,
    capabilityType: type.capabilityType,
    taxonomies: type.taxonomies ?? [],
    menu: type.menu ?? { show: true },
    translatable: type.translatable !== false,
    searchable: type.searchable ?? type.public,
  };
}

/** What a reader who may not edit the post sees: no meta, and no text of a password-protected post. */
function publicView(post: Post): Post {
  const out: Post = { ...post, meta: {} };
  if (post.hasPassword) {
    out.excerpt = '';
    out.doc = { v: post.doc.v, blocks: [] };
  }
  return out;
}

/** The If-Match version: `5`, `"5"` or `W/"5"`. Missing is a 400 (7.1: PATCH needs it). */
function ifMatchOf(req: Request): number {
  const raw = req.get('if-match');
  const m = raw === undefined ? null : /^\s*(?:W\/)?"?(\d{1,15})"?\s*$/.exec(raw);
  if (!m?.[1]) {
    // i18n-keys: content.validation.if_match_required
    throw new HttpError(400, 'bad_request', undefined, {}, { details: [{ path: 'If-Match', key: 'content.validation.if_match_required' }] });
  }
  return Number(m[1]);
}

/** Parent and order changes of `PUT /posts/order`, checked as a whole: same type and language, no cycles. */
async function applyOrder(deps: AppDeps, user: User, items: z.output<typeof orderBody>): Promise<void> {
  const { db } = deps;
  const rows = new Map<number, PostRow>();
  for (const item of items) {
    const row = getPostRow(db, item.id);
    if (!row || row.status === 'trash' || row.status === 'auto-draft') throw new HttpError(404, 'not_found');
    if (!(await can(user, typeCaps(row.type).editOthers))) throw new HttpError(403, 'forbidden');
    rows.set(item.id, row);
  }
  const parentOf = new Map<number, number | null>();
  const details: Array<{ path: string; key: string }> = [];
  items.forEach((item, i) => {
    const row = rows.get(item.id);
    if (!row) return;
    parentOf.set(item.id, item.parentId);
    if (item.parentId === null) return;
    const parent = rows.get(item.parentId) ?? getPostRow(db, item.parentId);
    const type = getPostType(row.type);
    if (!type?.hierarchical || !parent || parent.type !== row.type || parent.lang !== row.lang || parent.status === 'trash') {
      details.push({ path: `[${i}].parentId`, key: 'content.validation.parent_invalid' });
    }
  });
  // With every change applied, no post may reach itself through its parents.
  const parentAfter = (id: number): number | null =>
    parentOf.has(id) ? (parentOf.get(id) ?? null) : ((db.prepare('SELECT parent_id FROM posts WHERE id = ?').get(id) as { parent_id: number | null } | undefined)?.parent_id ?? null);
  items.forEach((item, i) => {
    const seen = new Set<number>([item.id]);
    let cursor = parentAfter(item.id);
    while (cursor !== null) {
      if (seen.has(cursor)) {
        details.push({ path: `[${i}].parentId`, key: 'content.validation.parent_invalid' });
        break;
      }
      seen.add(cursor);
      cursor = parentAfter(cursor);
    }
  });
  if (details.length > 0) throw new HttpError(422, 'validation_failed', undefined, {}, { details });

  const watched = new Set<number>();
  for (const item of items) {
    watched.add(item.id);
    for (const d of descendants(db, item.id)) watched.add(d);
  }
  const before = publishedPaths(db, [...watched]);
  const now = Date.now();
  let changes: Array<{ id: number; oldPath: string; newPath: string }> = [];
  db.transaction(() => {
    for (const item of items) {
      const row = rows.get(item.id);
      if (!row) continue;
      // The slug must stay unique under the new parent.
      const slug =
        row.slug === '' || row.parent_id === item.parentId
          ? row.slug
          : uniqueSlug(db, { type: row.type, lang: row.lang, parentId: item.parentId, excludeId: row.id }, row.slug);
      db.prepare('UPDATE posts SET parent_id = ?, menu_order = ?, slug = ?, version = version + 1 WHERE id = ?').run(
        item.parentId,
        item.menuOrder,
        slug,
        item.id,
      );
    }
    changes = recordOldPaths(db, before, now);
  })();
  for (const change of changes) {
    const row = getPostRow(db, change.id);
    if (row) await doAction('post.path_changed', { post: await toPost(db, row), oldPath: change.oldPath, newPath: change.newPath });
  }
  const published = [...rows.values()].filter((r) => r.status === 'published').map((r) => r.id);
  if (published.length > 0) await doAction('content.changed', { kind: 'post', ids: published });
}

export function register(router: Router, deps: AppDeps): void {
  const { db } = deps;
  setContentContext({ db, registry: deps.registry, log: deps.log.child({ area: 'content' }) });
  try {
    registerContentTasks(db);
  } catch (err) {
    deps.log.error('content tasks not registered', { error: err instanceof Error ? err.message : String(err) });
  }

  router.get('/post-types', async (req, res) => {
    const user = await requireCap(res, 'edit_posts');
    const lang = adminLanguage(user, db);
    res.json(allPostTypes().map((type) => postTypeView(type, lang)));
  });
  router.all('/taxonomies{/*rest}', notImplemented('P2'));

  router.get('/posts', async (req, res) => {
    const user = optionalUser(res);
    const q = parseWith(listQuery, req.query);
    const page = q.page ?? 1;
    const perPage = q.perPage ?? PER_PAGE_DEFAULT;
    const query: ListQuery = { type: q.type ?? 'post', page, perPage };
    if (q.status) query.status = q.status;
    if (q.lang) query.lang = q.lang;
    if (q.author) query.author = q.author;
    if (q.term) query.term = q.term;
    if (q.search !== undefined) query.search = q.search;
    if (q.parent !== undefined) query.parent = q.parent;
    if (q.sticky !== undefined) query.sticky = q.sticky;
    if (q.translationGroup !== undefined) query.translationGroup = q.translationGroup;
    if (q.month !== undefined) query.month = q.month;
    if (q.orderBy) query.orderBy = q.orderBy;
    if (q.order) query.order = q.order;
    const { rows, total } = await listPostRows(db, user, query);
    const items = await toSummaries(db, rows);
    const body: Record<string, unknown> = { items, total, page, perPage };
    if (q.counts && user) body['counts'] = await statusCounts(db, user, query.type, q.lang);
    // The pages list marks the front page (13.4); the site shows that page at /, so it is no secret.
    if (query.type === 'page') {
      const group = getOption<string | null>(db, 'front_page_group', null);
      body['frontPageGroup'] = getOption<string>(db, 'front_page', 'posts') === 'page' && group ? group : null;
    }
    res.json(body);
  });

  router.post('/posts', async (req, res) => {
    const user = requireUser(res);
    const body = parseWith(createBody, req.body);
    const type = getPostType(body.type);
    if (!type) {
      throw new HttpError(422, 'validation_failed', undefined, {}, { details: [{ path: 'type', key: 'content.validation.unknown_post_type' }] });
    }
    if (!(await can(user, typeCaps(type.name).edit))) throw new HttpError(403, 'forbidden');
    const lang = body.lang ?? defaultLanguage(deps);
    let doc = body.doc;
    let layout: string | undefined;
    if (body.templateId !== undefined) {
      const template = await resolveTemplateForPost(body.templateId, lang, user);
      doc = template.doc;
      if (template.layout !== null) layout = template.layout;
    }
    const { post } = await savePost(
      {
        type: type.name,
        lang,
        status: 'auto-draft',
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(doc !== undefined ? { doc } : {}),
        ...(body.parentId !== undefined ? { parentId: body.parentId } : {}),
        ...(layout !== undefined ? { layout } : {}),
      },
      user,
    );
    res.status(201).json(post);
  });

  router.put('/posts/order', async (req, res) => {
    const user = requireUser(res);
    const items = parseWith(orderBody, req.body);
    await applyOrder(deps, user, items);
    res.status(204).end();
  });
  router.all('/posts/bulk', notImplemented('P2'));

  router.get('/posts/:id', async (req, res) => {
    const id = postIdOf(req);
    const q = parseWith(getQuery, req.query);
    const row = rowOf(deps, id);
    if (q.context === 'edit') {
      const user = await requireEdit(res, row);
      const post = await toPost(db, row);
      res.json({ ...post, autosave: getAutosave(db, id, user.id), lock: null });
      return;
    }
    const user = optionalUser(res);
    if (!(await can(user, 'read_post', capPostOf(row)))) throw new HttpError(404, 'not_found');
    const post = await toPost(db, row);
    const editor = user !== null && (await can(user, 'edit_post', capPostOf(row)));
    res.json(editor ? post : publicView(post));
  });

  router.patch('/posts/:id', async (req, res) => {
    const id = postIdOf(req);
    const row = rowOf(deps, id);
    const user = await requireEdit(res, row);
    const ifMatch = ifMatchOf(req);
    const input = parseWith(postInputSchema, req.body);
    // A stale If-Match throws PostConflictError, a 409 whose detail names who saved the post (12.10).
    const result = await savePost({ ...input, id, type: row.type, lang: row.lang }, user, { ifMatch });
    res.json({ post: result.post, revisionId: result.revisionId, warnings: result.warnings });
  });

  router.delete('/posts/:id', async (req, res) => {
    const id = postIdOf(req);
    const user = requireUser(res);
    const q = parseWith(deleteQuery, req.query);
    rowOf(deps, id);
    if (q.force) await deletePost(id, user);
    else await trashPost(id, user);
    res.status(204).end();
  });

  router.post('/posts/:id/restore', async (req, res) => {
    const id = postIdOf(req);
    const user = requireUser(res);
    rowOf(deps, id);
    res.json(await restorePost(id, user));
  });

  router.post('/posts/:id/duplicate', async (req, res) => {
    const id = postIdOf(req);
    const row = rowOf(deps, id);
    const user = await requireEdit(res, row);
    if (!(await can(user, typeCaps(row.type).edit))) throw new HttpError(403, 'forbidden');
    const source = await toPost(db, row);
    const doc = parseDoc(row.doc);
    const lang = adminLanguage(user, db);
    // i18n-keys: content.duplicate.title
    const title = row.title === '' ? '' : t('admin', lang, 'content.duplicate.title', { title: row.title }).slice(0, 1000);
    const terms = Object.fromEntries(Object.entries(source.terms).filter(([tax]) => (getPostType(row.type)?.taxonomies ?? []).includes(tax)));
    const { post } = await savePost(
      {
        type: row.type,
        lang: row.lang,
        status: 'draft',
        title,
        excerpt: row.excerpt,
        doc: { ...doc, blocks: cloneWithNewIds(doc.blocks) },
        // Meta of fields no active plugin registers stays behind (checkMeta would refuse it).
        meta: Object.fromEntries(Object.entries(source.meta).filter(([key]) => key in metaFieldsFor(row.type))),
        terms,
        parentId: row.parent_id,
        menuOrder: row.menu_order,
        featuredMediaId: row.featured_media_id,
        layout: row.layout,
        commentStatus: row.comment_status,
      },
      user,
    );
    res.status(201).json(post);
  });

  router.put('/posts/:id/autosave', async (req, res) => {
    const id = postIdOf(req);
    const row = rowOf(deps, id);
    const user = await requireEdit(res, row);
    if (row.status === 'trash') {
      throw new HttpError(422, 'validation_failed', undefined, {}, { details: [{ path: 'status', key: 'content.validation.in_trash' }] });
    }
    const body = parseWith(autosaveSchema, req.body);
    const doc = checkDocumentShape(body.doc);
    putAutosave(db, { postId: id, userId: user.id, baseVersion: body.baseVersion, title: body.title, excerpt: body.excerpt, doc, meta: body.meta, now: Date.now() });
    res.status(204).end();
  });

  router.delete('/posts/:id/autosave', async (req, res) => {
    const id = postIdOf(req);
    const row = rowOf(deps, id);
    const user = await requireEdit(res, row);
    deleteAutosave(db, id, user.id);
    res.status(204).end();
  });

  router.post('/posts/:id/preview', async (req, res) => {
    const id = postIdOf(req);
    const row = rowOf(deps, id);
    const user = await requireEdit(res, row);
    const body = parseWith(previewSchema, req.body);
    res.json(await createPreviewToken(row, user, body));
  });

  router.all('/posts/:id/lock', notImplemented('P2'));
  router.all('/posts/:id/analyze/:panel', notImplemented('P3'));

  router.get('/slugs/check', async (req, res) => {
    await requireCap(res, 'edit_posts');
    const q = parseWith(slugQuery, req.query);
    if (!getPostType(q.type)) throw new HttpError(404, 'not_found');
    const lang = q.lang ?? defaultLanguage(deps);
    const scope = { type: q.type, lang, parentId: q.parentId ? q.parentId : null, excludeId: q.exclude ?? null };
    const cleaned = cleanSlug(q.slug, lang);
    if (cleaned === '') {
      res.json({ available: false, suggestion: '' });
      return;
    }
    const available = cleaned === q.slug && !slugTaken(db, scope, cleaned);
    res.json({ available, suggestion: uniqueSlug(db, scope, cleaned) });
  });

  router.post('/sanitize', async (req, res) => {
    await requireCap(res, 'edit_posts');
    const body = parseWith(sanitizeBody, req.body);
    res.json({ html: sanitize(body.html, 'post') });
  });

  router.get('/editor/context', async (req, res) => {
    await requireCap(res, 'edit_posts');
    const q = parseWith(contextQuery, req.query);
    const def = defaultLanguage(deps);
    const lang = q.lang ?? def;
    const languages = (
      db.prepare('SELECT code, locale, name, url_prefix, public, position FROM languages ORDER BY position, code').all() as Array<{
        code: string;
        locale: string;
        name: string;
        url_prefix: string;
        public: number;
        position: number;
      }>
    ).map(
      (l): ContentLanguage => ({ code: l.code, locale: l.locale, name: l.name, urlPrefix: l.url_prefix, public: l.public === 1, position: l.position, isDefault: l.code === def }),
    );
    const mediaOf = (name: string) => {
      const id = getOption<unknown>(db, name, null);
      return typeof id === 'number' ? (mediaInfo(id) ?? null) : null;
    };
    const title = getOptionIn<unknown>(db, 'site_title', lang, '');
    const tagline = getOptionIn<unknown>(db, 'site_tagline', lang, '');
    res.json({
      site: {
        title: typeof title === 'string' ? title : '',
        tagline: typeof tagline === 'string' ? tagline : '',
        logo: mediaOf('site_logo_media_id'),
        icon: mediaOf('site_icon_media_id'),
        homeUrl: `${siteUrl(db) ?? ''}${languagePrefix(db, lang)}/`,
      },
      // No menu locations are filled in P1, so site blocks in the editor render no menu.
      menus: {},
      languages,
      socialDefaults: [],
      features: { ...EDITOR_FEATURES },
    });
  });
}
