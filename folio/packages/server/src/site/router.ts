// The site router (PLAN 8.2): the request path after the language prefix (11.8) resolved, in the order of 8.2, to
// a view for render-page.ts, a redirect or the theme's 404. Also `/preview/:token` (12.11), which app.ts mounts
// with it.
import type { Database } from 'better-sqlite3';
import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import type { RequestArea } from '@folio/shared/hooks';
import type { PostQuery } from '@folio/shared/render';
import type { AppDeps } from '../app.js';
import { postPath } from '../content/permalink.js';
import { allPostTypes, getPostType } from '../content/post-types.js';
import { openPreview } from '../content/preview.js';
import type { PostRow } from '../content/rows.js';
import { getOption } from '../db/options.js';
import { redactPath, redactReferrer } from '../log.js';
import { resolveLanguage, type ResolvedLanguage } from '../multilingual/resolve-language.js';
import { doAction } from '../runtime/hooks.js';
import { noReferrer, noStore } from '../security/headers.js';
import { initThemes } from '../themes/loader.js';
import { commentsFormHandler } from './comments-form.js';
import { setSiteContext } from './context.js';
import { handlePasswordPost } from './password.js';
import { decodePath, homePath, matchStructure, permalinkStructure, slashPaths, withTrailing } from './permalinks.js';
import { renderSitePage, type ResolvedView } from './render-page.js';
import type { AuthorRow, TermRow } from './views.js';

/** Statuses whose posts have a pretty path (content/permalink.ts); the render checks who may read them. */
const ROUTED_STATUSES = "('published', 'private')";
const MAX_SEARCH = 200;
const MAX_PAGE = 100_000;

type Outcome = { view: ResolvedView } | { redirect: string } | null;

interface Req {
  db: Database;
  lang: string;
  prefix: string;
  /** The decoded path after the prefix, starting with '/'. */
  rest: string;
  /** The same path as requested, still escaped. */
  rawRest: string;
  slash: boolean;
  /** The raw query string with its '?', or ''. */
  search: string;
}

function areaOf(res: Response): RequestArea {
  return res.locals['area'] as RequestArea;
}

function languageOf(req: Request, res: Response): ResolvedLanguage {
  const l = res.locals['language'] as ResolvedLanguage | null | undefined;
  return l ?? resolveLanguage(req.path);
}

function defaultLanguage(db: Database): string {
  const v = getOption<string>(db, 'default_language', 'en');
  return typeof v === 'string' && v !== '' ? v : 'en';
}

function queryString(req: Request): string {
  const i = req.originalUrl.indexOf('?');
  return i >= 0 ? req.originalUrl.slice(i) : '';
}

function queryParam(req: Request, name: string): string | undefined {
  const v: unknown = (req.query as Record<string, unknown>)[name];
  return typeof v === 'string' ? v : undefined;
}


/** The slugs of a post and its parents, top first. */
function slugChain(db: Database, row: PostRow): string[] {
  const chain = [row.slug];
  const seen = new Set<number>([row.id]);
  let parent = row.parent_id;
  const get = db.prepare('SELECT id, slug, parent_id FROM posts WHERE id = ?');
  while (parent !== null && !seen.has(parent) && chain.length < 20) {
    seen.add(parent);
    const p = get.get(parent) as { id: number; slug: string; parent_id: number | null } | undefined;
    if (!p) break;
    chain.unshift(p.slug);
    parent = p.parent_id;
  }
  return chain;
}

/** The page of a translation group in a language, else the default language, if routed. */
function pageOfGroup(db: Database, group: unknown, lang: string): PostRow | undefined {
  if (typeof group !== 'string' || group === '') return undefined;
  return db
    .prepare(
      `SELECT * FROM posts WHERE type = 'page' AND translation_group = ? AND status IN ${ROUTED_STATUSES} AND lang IN (?, ?) ORDER BY lang = ? DESC, id LIMIT 1`,
    )
    .get(group, lang, defaultLanguage(db), lang) as PostRow | undefined;
}

function frontPage(db: Database, lang: string): PostRow | undefined {
  if (getOption<string>(db, 'front_page', 'posts') !== 'page') return undefined;
  return pageOfGroup(db, getOption<string | null>(db, 'front_page_group', null), lang);
}

function postsPage(db: Database, lang: string): PostRow | undefined {
  return pageOfGroup(db, getOption<string | null>(db, 'posts_page_group', null), lang);
}

function singleQuery(row: PostRow): PostQuery {
  return { type: row.type, status: row.status as PostQuery['status'] & string, lang: row.lang, ids: [row.id], limit: 1 };
}

function listQuery(r: Req, page: number, extra: PostQuery = {}): PostQuery {
  const perPage = Number(getOption(r.db, 'posts_per_page', 10)) || 10;
  return { type: 'post', lang: r.lang, orderBy: 'date', order: 'desc', limit: perPage, offset: (page - 1) * perPage, ...extra };
}

function singular(r: Req, row: PostRow, kind: 'single' | 'page' | 'front-page'): Outcome {
  return { view: { kind, query: singleQuery(row), lang: r.lang, row } };
}

/** A singular post at its own path, or a 301 to it when the request used another form of it. */
function atCanonical(r: Req, row: PostRow, requested: string): Outcome {
  const path = postPath(r.db, row);
  const front = frontPage(r.db, r.lang);
  if (front && front.id === row.id) return { redirect: `${homePath(r.prefix)}${r.search}` };
  const posts = postsPage(r.db, r.lang);
  if (posts && posts.id === row.id) {
    if (path !== requested) return { redirect: `${path}${r.search}` };
    return null;
  }
  if (path !== requested) return { redirect: `${path}${r.search}` };
  return singular(r, row, row.type === 'page' ? 'page' : 'single');
}

function home(r: Req, page: number, base: string): Outcome {
  const front = frontPage(r.db, r.lang);
  if (front) {
    if (page > 1) return null;
    return { view: { kind: 'front-page', query: singleQuery(front), lang: r.lang, row: front } };
  }
  return { view: { kind: 'front-page', query: listQuery(r, page, { stickyFirst: page === 1 }), lang: r.lang, page, basePath: base } };
}

function postsIndex(r: Req, page: number, pageRow: PostRow): Outcome {
  const base = postPath(r.db, pageRow);
  return { view: { kind: 'home', query: listQuery(r, page, { stickyFirst: page === 1 }), lang: r.lang, page, basePath: base, postsPage: pageRow } };
}

function searchView(r: Req, terms: string, page: number, base?: string): Outcome {
  const text = terms.trim().slice(0, MAX_SEARCH);
  const types = allPostTypes()
    .filter((t) => t.public && t.searchable)
    .map((t) => t.name);
  const view: ResolvedView = {
    kind: 'search',
    query: listQuery(r, page, { type: types, search: text, orderBy: text === '' ? 'date' : 'relevance' }),
    lang: r.lang,
    page,
    search: text,
  };
  if (base !== undefined) view.basePath = base;
  if (text === '') view.query = { ...view.query, ids: [] };
  return { view };
}

function termArchive(r: Req, taxonomy: 'category' | 'tag', slugs: string[], page: number): Outcome {
  const last = slugs[slugs.length - 1];
  if (last === undefined) return null;
  const term = r.db.prepare('SELECT id, taxonomy, name, slug, description, parent_id FROM terms WHERE taxonomy = ? AND slug = ?').get(taxonomy, last) as
    | TermRow
    | undefined;
  if (!term) return null;
  // A category path names its parents: /category/news/local/.
  const chain = [term.slug];
  let parent = term.parent_id;
  const seen = new Set<number>([term.id]);
  while (taxonomy === 'category' && parent !== null && !seen.has(parent) && chain.length <= 10) {
    seen.add(parent);
    const p = r.db.prepare('SELECT id, slug, parent_id FROM terms WHERE id = ?').get(parent) as { id: number; slug: string; parent_id: number | null } | undefined;
    if (!p) break;
    chain.unshift(p.slug);
    parent = p.parent_id;
  }
  if (chain.join('/') !== slugs.join('/')) return null;
  const base = withTrailing(`${r.prefix}/${getOption<string>(r.db, taxonomy === 'category' ? 'category_base' : 'tag_base', taxonomy)}/${chain.join('/')}`, r.slash);
  return {
    view: {
      kind: taxonomy,
      query: listQuery(r, page, { terms: [{ taxonomy, ids: [term.id] }] }),
      lang: r.lang,
      page,
      basePath: base,
      term,
    },
  };
}

function authorArchive(r: Req, nicename: string, page: number): Outcome {
  const author = r.db.prepare('SELECT id, display_name, nicename, bio, avatar_media_id FROM users WHERE nicename = ?').get(nicename) as AuthorRow | undefined;
  if (!author) return null;
  const base = withTrailing(`${r.prefix}/author/${encodeURIComponent(author.nicename)}`, r.slash);
  return { view: { kind: 'author', query: listQuery(r, page, { authorId: author.id }), lang: r.lang, page, basePath: base, author } };
}

function dateArchive(r: Req, segs: string[], page: number): Outcome {
  const [y, m, d] = segs;
  if (y === undefined || !/^\d{4}$/.test(y) || (m !== undefined && !/^\d{2}$/.test(m)) || (d !== undefined && !/^\d{2}$/.test(d))) return null;
  const year = Number(y);
  const month = m === undefined ? undefined : Number(m);
  const day = d === undefined ? undefined : Number(d);
  if (month !== undefined && (month < 1 || month > 12)) return null;
  if (day !== undefined && month !== undefined) {
    const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
    if (day < 1 || day > days) return null;
  }
  const date: { year: number; month?: number; day?: number } = { year };
  if (month !== undefined) date.month = month;
  if (day !== undefined) date.day = day;
  const base = withTrailing(`${r.prefix}/${segs.join('/')}`, r.slash);
  return { view: { kind: 'date', query: listQuery(r, page, { year, ...(month !== undefined ? { month } : {}), ...(day !== undefined ? { day } : {}) }), lang: r.lang, page, basePath: base, date } };
}

/** A post of a type with a rewrite slug: `/<rewrite slug>/<slug>/`, parents included for hierarchical types. */
function typedSingle(r: Req, segs: string[]): Outcome {
  const [first, ...slugs] = segs;
  const type = allPostTypes().find((t) => t.public && t.rewrite.slug !== '' && t.rewrite.slug === first);
  if (!type || slugs.length === 0) return null;
  if (!type.hierarchical && slugs.length !== 1) return null;
  const last = slugs[slugs.length - 1];
  const rows = r.db
    .prepare(`SELECT * FROM posts WHERE type = ? AND slug = ? AND lang = ? AND status IN ${ROUTED_STATUSES} ORDER BY id`)
    .all(type.name, last, r.lang) as PostRow[];
  const row = rows.find((p) => slugChain(r.db, p).join('/') === slugs.join('/'));
  return row ? atCanonical(r, row, `${r.prefix}${r.rest}`) : null;
}

/** The post permalink structure (8.2 step 6). */
function structurePost(r: Req): Outcome {
  const m = matchStructure(permalinkStructure(r.db), r.rest);
  if (!m) return null;
  let row: PostRow | undefined;
  if (m.id !== undefined) {
    row = r.db.prepare(`SELECT * FROM posts WHERE id = ? AND type = 'post' AND status IN ${ROUTED_STATUSES}`).get(m.id) as PostRow | undefined;
  } else if (m.slug !== undefined) {
    row = r.db
      .prepare(`SELECT * FROM posts WHERE type = 'post' AND slug = ? AND lang = ? AND status IN ${ROUTED_STATUSES} ORDER BY published_at DESC, id LIMIT 1`)
      .get(m.slug, r.lang) as PostRow | undefined;
  }
  if (!row || row.lang !== r.lang) return null;
  return atCanonical(r, row, `${r.prefix}${r.rest}`);
}

/** Page paths walked through parent slugs (8.2 step 7). */
function pagePath(r: Req, segs: string[], page: number): Outcome {
  const last = segs[segs.length - 1];
  if (last === undefined) return null;
  const rows = r.db
    .prepare(`SELECT * FROM posts WHERE type = 'page' AND slug = ? AND lang = ? AND status IN ${ROUTED_STATUSES} ORDER BY id`)
    .all(last, r.lang) as PostRow[];
  const row = rows.find((p) => slugChain(r.db, p).join('/') === segs.join('/'));
  if (!row) return null;
  const posts = postsPage(r.db, r.lang);
  if (posts && posts.id === row.id) {
    const path = postPath(r.db, row);
    if (page === 1 && `${r.prefix}${r.rest}` !== path) return { redirect: `${path}${r.search}` };
    return postsIndex(r, page, row);
  }
  if (page > 1) return null;
  return atCanonical(r, row, `${r.prefix}${r.rest}`);
}

function oldPath(r: Req): Outcome {
  const full = `${r.prefix}${r.rest}`;
  for (const candidate of new Set([full, withTrailing(full, true), withTrailing(full, false)])) {
    const hit = r.db.prepare('SELECT post_id FROM old_paths WHERE path = ?').get(candidate) as { post_id: number } | undefined;
    if (!hit) continue;
    const row = r.db.prepare(`SELECT * FROM posts WHERE id = ? AND status = 'published'`).get(hit.post_id) as PostRow | undefined;
    if (row) return { redirect: `${postPath(r.db, row)}${r.search}` };
  }
  return null;
}

/** 8.2 steps 2 to 8 for a GET; null is a 404. */
function resolve(req: Request, r: Req): Outcome {
  const segs = r.rest.split('/').filter((s) => s !== '');

  // 2. ?p=<id> and ?s=<terms>.
  const p = queryParam(req, 'p');
  if (p !== undefined && segs.length === 0) {
    if (!/^[1-9]\d{0,14}$/.test(p)) return null;
    const row = r.db.prepare(`SELECT * FROM posts WHERE id = ? AND status = 'published'`).get(Number(p)) as PostRow | undefined;
    return row && getPostType(row.type)?.public ? { redirect: postPath(r.db, row) } : null;
  }

  let page = 1;
  if (segs.length >= 2 && segs[segs.length - 2] === 'page') {
    const n = segs[segs.length - 1] ?? '';
    if (!/^\d{1,6}$/.test(n)) return null;
    page = Number(n);
    if (page < 1 || page > MAX_PAGE) return null;
    segs.splice(-2, 2);
    const base = segs.length === 0 ? homePath(r.prefix) : withTrailing(`${r.prefix}/${segs.join('/')}`, r.slash);
    if (page === 1) return { redirect: `${base}${r.search}` };
  }

  const s = queryParam(req, 's');
  if (s !== undefined && segs.length === 0) return searchView(r, s, page);

  if (segs.length === 0) return home(r, page, homePath(r.prefix));

  // 3. Archives.
  const [first, ...more] = segs;
  const categoryBase = getOption<string>(r.db, 'category_base', 'category');
  const tagBase = getOption<string>(r.db, 'tag_base', 'tag');
  if (first === categoryBase && more.length > 0) return termArchive(r, 'category', more, page);
  if (first === tagBase && more.length === 1) return termArchive(r, 'tag', more, page);
  if (first === 'author' && more.length === 1 && more[0] !== undefined) return authorArchive(r, more[0], page);
  if (first === 'search' && more.length === 1 && more[0] !== undefined) {
    return searchView(r, more[0], page, withTrailing(`${r.prefix}/search/${encodeURIComponent(more[0])}`, r.slash));
  }
  if (segs.length <= 3 && segs.every((x) => /^\d+$/.test(x)) && /^\d{4}$/.test(first ?? '')) {
    const date = dateArchive(r, segs, page);
    if (date) return date;
  }

  // 4. Post type archives of plugin types (P3; core's types have none).
  // 5. Singles of registered types with a rewrite slug.
  if (page === 1) {
    const typed = typedSingle(r, segs);
    if (typed) return typed;
    // 6. The post permalink structure.
    const post = structurePost(r);
    if (post) return post;
  }

  // 7. Page paths.
  const pageHit = pagePath(r, segs, page);
  if (pageHit) return pageHit;

  // 8. Old paths.
  return page === 1 ? oldPath(r) : null;
}

/** The theme's 404 (8.1 step 12) after the `site.not_found` action. */
export async function renderNotFound(req: Request, res: Response, lang: string): Promise<void> {
  void doAction('site.not_found', { path: redactPath(req.path), lang, referrer: redactReferrer(req.get('referer') ?? ''), ip: req.ip ?? '' });
  await renderSitePage(req, res, { kind: '404', query: { ids: [] }, lang });
}

function requestOf(db: Database, req: Request, res: Response): Req | null {
  const language = languageOf(req, res);
  const rest = decodePath(language.rest);
  if (rest === null || rest.includes('\0')) return null;
  return {
    db,
    lang: language.lang,
    prefix: language.prefix,
    rest: rest === '' ? '/' : rest,
    rawRest: language.rest === '' ? '/' : language.rest,
    slash: slashPaths(db),
    search: queryString(req),
  };
}

/** A redirect target on this site: '//host' and '/\\host' would leave it, so leading slashes collapse to one. */
function local(url: string): string {
  return url.replace(/^[/\\]+/, '/');
}

/** The trailing slash rule (8.2): the other form 301s; paths that look like files keep theirs. */
function trailingRedirect(r: Req): string | null {
  if (r.rest === '/') return null;
  const last = r.rest.split('/').filter((x) => x !== '').pop() ?? '';
  if (last.includes('.')) return null;
  const wanted = withTrailing(r.rawRest, r.slash);
  if (wanted === r.rawRest) return null;
  return local(`${r.prefix}${wanted}${r.search}`);
}

/**
 * The site router; app.ts mounts it after the other routers (8.1 step 11). Building it sets the site context and
 * loads the themes, so app.ts builds it before it serves `/_folio/theme.css` (step 2).
 */
export function siteRouter(deps: AppDeps): Router {
  setSiteContext({ db: deps.db, registry: deps.registry, log: deps.log, config: { dataDir: deps.config.dataDir, version: deps.config.version } });
  initThemes({ dataDir: deps.config.dataDir, log: deps.log, version: deps.config.version });
  const db = deps.db;
  const router = express.Router({ caseSensitive: true });

  router.get('/preview/:token', async (req, res, next) => {
    try {
      noStore(res);
      noReferrer(res);
      const preview = await openPreview(db, req.params.token);
      if (!preview) {
        await renderSitePage(req, res, { kind: '404', query: { ids: [] }, lang: defaultLanguage(db) });
        return;
      }
      const { row, token } = preview;
      const kind = row.type === 'page' ? 'page' : 'single';
      await renderSitePage(req, res, { kind, query: singleQuery(row), lang: row.lang, row, preview: token.payload });
    } catch (err) {
      next(err);
    }
  });

  router.use((_req, res, next) => {
    if (areaOf(res) === 'site') next();
    else next('router');
  });

  router.use(express.urlencoded({ extended: false, limit: '64kb', parameterLimit: 20 }));

  router.post(['/comments', '/comments/'], commentsFormHandler);

  const handle = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const r = requestOf(db, req, res);
      if (r === null) {
        await renderNotFound(req, res, languageOf(req, res).lang);
        return;
      }
      if (req.method === 'GET' && (r.rest === '/login' || r.rest === '/login/')) {
        res.redirect(302, '/admin/login');
        return;
      }
      if (req.method === 'POST') {
        // The password form posts to the post's own path (8.3 step 1).
        const outcome = resolve(req, r);
        const row = outcome && 'view' in outcome ? outcome.view.row : undefined;
        if (!row || row.password_hash === null) {
          next();
          return;
        }
        await handlePasswordPost(db, req, res, row, postPath(db, row));
        return;
      }
      const redirect = trailingRedirect(r);
      if (redirect !== null) {
        res.redirect(301, redirect);
        return;
      }
      const outcome = resolve(req, r);
      if (outcome === null) {
        await renderNotFound(req, res, r.lang);
        return;
      }
      if ('redirect' in outcome) {
        // res.redirect encodes what is not allowed in a URL and leaves existing escapes alone.
        res.redirect(301, local(outcome.redirect));
        return;
      }
      const pp = queryParam(req, 'pp');
      if (pp === 'wrong' || pp === 'expired') outcome.view.passwordNotice = pp;
      await renderSitePage(req, res, outcome.view);
    } catch (err) {
      next(err);
    }
  };
  router.get('/{*splat}', handle);
  router.post('/{*splat}', handle);
  return router;
}
