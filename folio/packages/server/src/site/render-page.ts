// Rendering a page of the public site (PLAN 8.3, 8.4, 3.5): the query and its read check, the password form, the
// template hierarchy and layout, the post's blocks, the template parts, the template context, head items, the
// page CSP and headers, then `response.page_sent`. The site router (router.ts) resolves the request first.
import type { Database } from 'better-sqlite3';
import type { Request, Response } from 'express';
import { embedPlaceholder } from '@folio/shared/blocks';
import type { PageCtx, PageQuery, Post, TemplateContext, User } from '@folio/shared/hooks';
import { formatDate } from '@folio/shared/i18n';
import { languageDir, localeFor } from '@folio/shared/lang';
import {
  EMPTY,
  attrs,
  html,
  isSafeHtml,
  renderDocument,
  safeUrl,
  type ArchiveView,
  type HeadItem,
  type ImageView,
  type MenuItemView,
  type PageKind,
  type PostQuery,
  type PostView,
  type RenderContext,
  type RenderHooks,
  type SafeHtml,
} from '@folio/shared/render';
import type { FolioDoc } from '@folio/shared/schema';
import { COOKIE_PLAIN, COOKIE_SECURE } from '../auth/sessions.js';
import { can } from '../auth/users.js';
import { commentsView } from '../comments/view.js';
import { contentText } from '../content/content-text.js';
import { languagePrefix, postPath } from '../content/permalink.js';
import type { PreviewPayload } from '../content/preview.js';
import { getPostType, supports } from '../content/post-types.js';
import { parseDoc, type PostRow } from '../content/rows.js';
import { getOption, getOptionIn } from '../db/options.js';
import { pageAssets } from '../extensions/assets.js';
import { translatorFor } from '../i18n/catalogs.js';
import { imageSources, mediaInfo } from '../media/serve.js';
import { siteUrl } from '../runtime/context.js';
import { applyFilters, doAction, RENDER_TIMEOUT_MS } from '../runtime/hooks.js';
import { buildCsp, cspAdditions } from '../security/csp.js';
import { safeString, toTemplateValue, renderTemplate, viewExists } from '../themes/engine.js';
import { activeTheme, type MergedTheme, type ThemeLayout } from '../themes/loader.js';
import { themeAssetUrl, themeScriptUrls, themeStyleUrls } from '../themes/assets.js';
import { renderParts } from '../themes/parts.js';
import { settingBodyClasses, themeSettingValues } from '../themes/settings.js';
import { themeCssUrl } from '../themes/tokens.js';
import { siteContext } from './context.js';
import { dedupeHeadItems, joinTrusted, renderHeadItems } from './head.js';
import { pickView, templateCandidates, type HierarchyRequest } from './hierarchy.js';
import { isUnlocked, passwordFormHtml, type PasswordNotice } from './password.js';
import { authorPath, homePath, pagedPath, slashPaths, withTrailing } from './permalinks.js';
import { canReadRow, queryRows, rowsToPosts } from './query.js';
import {
  authorView,
  imageHtml,
  imageView,
  languageLinks,
  menuGroupItems,
  menuItems,
  pathOf,
  postView,
  resolveFolioLink,
  termView,
  themeSlot,
  type AuthorRow,
  type TermRow,
  type ViewEnv,
} from './views.js';

/** What the site router (8.2) resolved a request to: the template hierarchy request (8.5) and its query. */
export interface ResolvedView {
  kind:
    | 'front-page'
    | 'home'
    | 'single'
    | 'page'
    | 'category'
    | 'tag'
    | 'taxonomy'
    | 'post-type-archive'
    | 'author'
    | 'date'
    | 'search'
    | '404';
  query: PostQuery;
  lang: string;
  /** The post of a singular view, or the page a front page shows; its query is `ids: [row.id]`. */
  row?: PostRow;
  /** On the posts page (`posts_page_group`): that page, whose title the home view shows (8.4). */
  postsPage?: PostRow;
  /** The page of a list, from `page/<n>/`; 1 when absent. */
  page?: number;
  /** The list's path without `page/<n>/`, for pagination links. */
  basePath?: string;
  /** The terms of a search. */
  search?: string;
  author?: AuthorRow;
  /** The term of a category or tag archive. */
  term?: TermRow;
  date?: { year: number; month?: number; day?: number };
  /** A preview: the unsaved state over `row`, which may have any status. */
  preview?: PreviewPayload;
  /** The notice of the password form, from `?pp=` after a failed post. */
  passwordNotice?: PasswordNotice;
}

export interface RenderContextOptions {
  mode: 'site' | 'preview' | 'editor';
  lang: string;
  post?: Post;
  /** The PostView of `post` when the caller built it already. */
  postView?: PostView;
  /** The site page (4.7 `ctx.page`); null outside a page. */
  page?: RenderContext['page'];
}

const TITLE_SEPARATOR = ' - ';
const PAGINATION_WINDOW = 2;
/** Options no block or theme reads through ctx.data.option (5.4 secrets and mail settings). */
const PRIVATE_OPTION_RE = /secret|password|token|smtp|mail_|admin_email/i;

// The request's environment ------------------------------------------------------------------------------------

function userOf(req: Request): User | null {
  const user: unknown = req.res?.locals['user'];
  return user !== null && typeof user === 'object' ? (user as User) : null;
}

function localeOf(db: Database, lang: string): string {
  try {
    const row = db.prepare('SELECT locale FROM languages WHERE code = ?').get(lang) as { locale: string | null } | undefined;
    if (row && typeof row.locale === 'string' && row.locale !== '') return row.locale;
  } catch (_e) {
    // no languages table yet
  }
  return localeFor(lang);
}

function viewEnv(db: Database, theme: MergedTheme, mode: ViewEnv['mode'], lang: string): ViewEnv {
  const tz = getOption<string>(db, 'timezone', 'UTC');
  const style = getOption<string>(db, 'date_style', 'long');
  return {
    db,
    mode,
    lang,
    locale: localeOf(db, lang),
    timeZone: typeof tz === 'string' && tz !== '' ? tz : 'UTC',
    dateStyle: style === 'medium' || style === 'short' ? style : 'long',
    prefix: languagePrefix(db, lang),
    slash: slashPaths(db),
    tokens: theme.tokens,
    t: translatorFor(`theme.${theme.id}`, lang),
  };
}

function siteTitle(db: Database, lang: string): string {
  const v = getOptionIn<string>(db, 'site_title', lang, '');
  return typeof v === 'string' ? v : '';
}

function siteTagline(db: Database, lang: string): string {
  const v = getOptionIn<string>(db, 'site_tagline', lang, '');
  return typeof v === 'string' ? v : '';
}

function mediaOption(db: Database, name: string): number | null {
  const v = getOption<unknown>(db, name, null);
  return typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null;
}

function defaultLanguage(db: Database): string {
  const v = getOption<string>(db, 'default_language', 'en');
  return typeof v === 'string' && v !== '' ? v : 'en';
}

/**
 * The site origin for absolute links: the configured URL, else '' so canonical and hreflang links stay relative. The
 * Host header is never used: a shared cache that does not key on it would hand a spoofed one to every visitor.
 */
function originOf(db: Database): string {
  return siteUrl(db) ?? '';
}

// ctx.resolveLink, ctx.pattern, ctx.token -----------------------------------------------------------------------

/** A synced pattern (`core/pattern-ref`, 4.4): the published `pattern` post of the group in the page language, else the default. */
function syncedPattern(db: Database, ref: string, lang: string): FolioDoc | undefined {
  const row = db
    .prepare("SELECT doc FROM posts WHERE type = 'pattern' AND translation_group = ? AND status = 'published' AND lang IN (?, ?) ORDER BY lang = ? DESC LIMIT 1")
    .get(ref, lang, defaultLanguage(db), lang) as { doc: string } | undefined;
  return row ? parseDoc(row.doc) : undefined;
}

/** Core's inline tokens (4.3): `core/year`, `core/date` and `core/site-title`. Others render as nothing. */
function coreToken(env: ViewEnv, title: string, name: string, args: Record<string, string> = {}): string {
  const now = Date.now();
  if (name === 'core/year') return new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone: env.timeZone }).format(now);
  if (name === 'core/date') {
    const style = args['style'];
    const s = style === 'medium' || style === 'short' || style === 'iso' || style === 'long' ? style : env.dateStyle;
    return formatDate(now, s, { locale: env.locale, timeZone: env.timeZone });
  }
  if (name === 'core/site-title') return title;
  return '';
}

function publicOption(db: Database, name: string): unknown {
  if (typeof name !== 'string' || PRIVATE_OPTION_RE.test(name)) return undefined;
  return getOption<unknown>(db, name, undefined);
}

/** The other published languages of a post, with their URLs (11.9). */
function translationsOf(db: Database, post: Pick<PostView, 'id'>): { lang: string; url: string }[] {
  const row = db.prepare('SELECT translation_group FROM posts WHERE id = ?').get(post.id) as { translation_group: string } | undefined;
  if (!row) return [];
  const rows = db
    .prepare("SELECT * FROM posts WHERE translation_group = ? AND status = 'published' AND id != ?")
    .all(row.translation_group, post.id) as PostRow[];
  return rows.map((r) => ({ lang: r.lang, url: pathOf(db, r) }));
}

/** The RenderContext (4.7) of a site, preview or editor render. Synchronous: blocks query through ctx.data. */
export function createRenderContext(req: Request, opts: RenderContextOptions): RenderContext {
  const { db, registry } = siteContext();
  const theme = activeTheme();
  const env = viewEnv(db, theme, opts.mode, opts.lang);
  const user = userOf(req);
  const title = siteTitle(db, opts.lang);
  let main: PostView | null = opts.postView ?? null;
  if (main === null && opts.post) {
    const row = db.prepare('SELECT * FROM posts WHERE id = ?').get(opts.post.id) as PostRow | undefined;
    if (row) main = postView(env, row, opts.post);
  }
  const currentPath = opts.page?.path ?? req.path;
  const menuDepth = theme.menuDepth ?? 3;
  const site = {
    title,
    tagline: siteTagline(db, opts.lang),
    url: siteUrl(db) ?? '',
    logoMediaId: mediaOption(db, 'site_logo_media_id'),
    defaultLang: defaultLanguage(db),
    // Read by homeUrl() in @folio/shared/blocks.
    homeUrl: homePath(env.prefix),
  };
  const ctx: RenderContext = {
    mode: opts.mode,
    lang: opts.lang,
    locale: env.locale,
    site,
    post: main,
    root: opts.post?.doc.blocks ?? [],
    page: opts.page ?? null,
    tokens: theme.tokens,
    registry,
    media: (id) => mediaInfo(id),
    imageSources: (m, size, sizesAttr) => imageSources(m, size, sizesAttr),
    resolveLink: (href) => resolveFolioLink(env, href),
    pattern: (ref) => syncedPattern(db, ref, opts.lang),
    data: {
      posts: (q) => {
        const { rows, total } = queryRows(db, q, user, { lang: opts.lang });
        const posts = rowsToPosts(db, rows);
        const slot = themeSlot(theme.tokens, 'content');
        const items = rows.map((r, i) => postView(env, r, posts[i] as Post, { imageSlot: slot, imageSize: 'medium' }));
        return { items, total };
      },
      menu: (sel) =>
        typeof sel.group === 'string' && sel.group !== ''
          ? menuGroupItems(env, sel.group, currentPath, menuDepth)
          : menuItems(env, sel.location ?? '', currentPath, menuDepth),
      languageLinks: () => languageLinks(env, main ? translationsOf(db, main) : []),
      option: <T>(name: string): T => publicOption(db, name) as T,
    },
    t: env.t,
    token: (name, args) => coreToken(env, title, name, args),
    formatDate: (ms, style) => formatDate(ms, style ?? env.dateStyle, { locale: env.locale, timeZone: env.timeZone }),
    depth: 0,
    seenPatterns: new Set(),
    scriptHashes: new Set(),
    assets: new Set(),
    head: [],
    cache: {},
    firstImageDone: false,
    embedPlaceholder: (e) => embedPlaceholder(e, ctx),
  };
  return ctx;
}

// Template helpers ----------------------------------------------------------------------------------------------

function pageKindOf(kind: ResolvedView['kind'], hasRow: boolean): PageKind {
  switch (kind) {
    case 'front-page':
      return 'front';
    case 'home':
    case 'single':
    case 'page':
    case 'search':
    case '404':
      return kind;
    default:
      return hasRow ? 'page' : 'archive';
  }
}

function hierarchyOf(view: ResolvedView, row: PostRow | null): HierarchyRequest {
  switch (view.kind) {
    case 'front-page':
      return { kind: 'front-page', page: row ? { id: row.id, slug: row.slug } : null };
    case 'single':
      return row ? { kind: 'single', type: row.type, slug: row.slug } : { kind: '404' };
    case 'page':
      return row ? { kind: 'page', id: row.id, slug: row.slug } : { kind: '404' };
    case 'author':
      return view.author ? { kind: 'author', id: view.author.id, nicename: view.author.nicename } : { kind: '404' };
    case 'category':
    case 'tag':
      return view.term ? { kind: view.kind, id: view.term.id, slug: view.term.slug } : { kind: '404' };
    case 'home':
    case 'date':
    case 'search':
    case '404':
      return { kind: view.kind };
    default:
      return { kind: '404' };
  }
}

function archiveOf(env: ViewEnv, view: ResolvedView): ArchiveView | undefined {
  if (view.kind === 'author' && view.author) {
    const author = authorView(env, view.author);
    return { kind: 'author', title: env.t('archive.author', { name: author.name }), description: '', author };
  }
  if ((view.kind === 'category' || view.kind === 'tag') && view.term) {
    const term = termView(env, view.term);
    return { kind: view.kind, title: term.name, description: term.description, term };
  }
  if (view.kind === 'date' && view.date) {
    const { year, month, day } = view.date;
    let label = String(year);
    if (month !== undefined && day !== undefined) {
      label = new Intl.DateTimeFormat(env.locale, { dateStyle: 'long', timeZone: 'UTC' }).format(Date.UTC(year, month - 1, day));
    } else if (month !== undefined) {
      label = new Intl.DateTimeFormat(env.locale, { year: 'numeric', month: 'long', timeZone: 'UTC' }).format(Date.UTC(year, month - 1, 1));
    }
    const out: ArchiveView = { kind: 'date', title: env.t('archive.date', { date: label }), description: '', year };
    if (month !== undefined) out.month = month;
    if (day !== undefined) out.day = day;
    return out;
  }
  return undefined;
}

function paginationOf(env: ViewEnv, view: ResolvedView, current: number, totalPages: number): TemplateContext['pagination'] {
  if (totalPages <= 1) return null;
  const base = view.basePath ?? homePath(env.prefix);
  const query = view.kind === 'search' && view.search !== undefined && view.basePath === undefined ? `?s=${encodeURIComponent(view.search)}` : '';
  const url = (n: number): string => `${pagedPath(base, n, env.slash)}${query}`;
  const shown = new Set<number>([1, totalPages]);
  for (let n = current - PAGINATION_WINDOW; n <= current + PAGINATION_WINDOW; n++) if (n >= 1 && n <= totalPages) shown.add(n);
  const pages = [...shown].sort((a, b) => a - b).map((n) => ({ n, url: url(n), current: n === current }));
  return {
    current,
    total: totalPages,
    prevUrl: current > 1 ? url(current - 1) : null,
    nextUrl: current < totalPages ? url(current + 1) : null,
    pages,
  };
}

/** `<ul class="fo-menu">` of menu items for `menu()` in views (8.4). */
function menuHtml(items: readonly MenuItemView[], depth: number, className: string, level = 1): SafeHtml {
  if (items.length === 0 || level > depth) return EMPTY;
  const lis = items.map((item) => {
    const cls = ['fo-menu-item', item.classes, item.current ? 'fo-menu-current' : '', item.currentAncestor ? 'fo-menu-ancestor' : '']
      .filter((c) => c !== '')
      .join(' ');
    const rel = [item.rel, item.target === '_blank' ? 'noopener' : ''].filter((r) => r !== '').join(' ');
    const a = attrs({
      href: safeUrl(item.url),
      target: item.target === '_blank' ? '_blank' : null,
      rel: rel === '' ? null : rel,
      'aria-current': item.current ? 'page' : null,
    });
    const sub = item.children.length > 0 ? menuHtml(item.children, depth, 'fo-menu fo-menu-sub', level + 1) : EMPTY;
    return html`<li${attrs({ class: cls })}><a${a}>${item.label}</a>${sub}</li>`;
  });
  return html`<ul${attrs({ class: className })}>${lis}</ul>`;
}

function cleanClasses(list: readonly unknown[]): string {
  const out: string[] = [];
  for (const c of list) {
    if (typeof c !== 'string') continue;
    for (const part of c.split(/\s+/)) if (/^[A-Za-z_][\w-]{0,80}$/.test(part) && !out.includes(part)) out.push(part);
  }
  return out.join(' ');
}

function sanitizeHeaderValue(v: unknown): string | null {
  return typeof v === 'string' && !/[\r\n\0]/.test(v) && v.length <= 8192 ? v : null;
}

/** The request query as RenderContext.page.query carries it: one string per name, the first of a repeated one. */
function queryStrings(query: Request['query']): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(query)) {
    const first: unknown = Array.isArray(value) ? value[0] : value;
    if (typeof first === 'string') out[name] = first;
  }
  return out;
}

const SESSION_COOKIES: ReadonlySet<string> = new Set([COOKIE_PLAIN, COOKIE_SECURE]);

/** True when the request carries a session cookie, known to the server or not (8.3 step 7: never cacheable). */
function hasSessionCookie(req: Request): boolean {
  const cookie = req.get('cookie') ?? '';
  return cookie.split(';').some((pair) => SESSION_COOKIES.has((pair.split('=', 1)[0] ?? '').trim()));
}

// The page --------------------------------------------------------------------------------------------------------

/** Renders and sends a site page (8.3). Throws for template errors; the app's error handler answers them. */
export async function renderSitePage(req: Request, res: Response, view: ResolvedView): Promise<void> {
  const { db, registry, log } = siteContext();
  const preview = view.preview !== undefined || res.locals['area'] === 'preview';
  const mode: 'site' | 'preview' = preview ? 'preview' : 'site';
  const user = userOf(req);
  const theme = activeTheme();
  const settings = themeSettingValues(db, theme);
  const env = viewEnv(db, theme, mode, view.lang);
  const pageNo = view.page !== undefined && view.page > 1 ? Math.floor(view.page) : 1;
  let kind = view.kind;
  let status = kind === '404' ? 404 : 200;

  // 1. The query, the read check and the password.
  let row: PostRow | null = null;
  let post: Post | null = null;
  let listRows: PostRow[] = [];
  let listPosts: Post[] = [];
  let total = 0;
  const singular = view.row !== undefined && (kind === 'single' || kind === 'page' || kind === 'front-page');
  if (singular && view.row) {
    if (preview && view.preview) {
      const p = view.preview;
      row = {
        ...view.row,
        title: p.title,
        excerpt: p.excerpt,
        doc: JSON.stringify(p.doc),
        content_text: contentText(p.doc, registry),
        layout: p.layout,
      };
      const [built] = rowsToPosts(db, [view.row]);
      if (built) post = { ...built, title: p.title, excerpt: p.excerpt, doc: p.doc, meta: p.meta, layout: p.layout };
    } else {
      const q = await applyFilters('query.posts', view.query, { area: mode, kind: pageKindOf(kind, true) });
      const found = queryRows(db, q, user, { lang: view.lang }).rows.find((r) => r.id === view.row?.id) ?? null;
      if (found && canReadRow(found, user)) {
        row = found;
        post = rowsToPosts(db, [found])[0] ?? null;
      }
    }
    if (row === null || post === null) {
      kind = '404';
      status = 404;
    }
  } else if (kind !== '404') {
    const q = await applyFilters('query.posts', view.query, { area: mode, kind: pageKindOf(kind, false) });
    const result = queryRows(db, q, user, { lang: view.lang });
    listRows = result.rows;
    total = result.total;
    if (pageNo > 1 && listRows.length === 0) {
      kind = '404';
      status = 404;
    } else {
      listPosts = rowsToPosts(db, listRows);
    }
  }
  if (status === 404) {
    row = null;
    post = null;
    listRows = [];
    listPosts = [];
    total = 0;
  }
  const isProtected = !preview && row !== null && row.password_hash !== null;
  const unlocked = !isProtected || (row !== null && isUnlocked(db, req, row));

  // 2. The view and the layout.
  const pageKind = pageKindOf(kind, row !== null);
  const limit = typeof view.query.limit === 'number' && view.query.limit > 0 ? view.query.limit : Number(getOption(db, 'posts_per_page', 10)) || 10;
  const totalPages = row !== null || status === 404 ? 0 : Math.max(1, Math.ceil(total / limit));
  const archive = status === 404 ? undefined : archiveOf(env, view);
  const query: PageQuery = { kind: pageKind, total, totalPages };
  if (archive) query.archive = archive;
  const layoutKey = (() => {
    if (row !== null) return Object.hasOwn(theme.layouts, row.layout) ? row.layout : 'default';
    const archiveLayout = theme.archiveLayout ?? 'default';
    return Object.hasOwn(theme.layouts, archiveLayout) ? archiveLayout : 'default';
  })();
  const layout: ThemeLayout = theme.layouts[layoutKey] ?? theme.layouts['default'] ?? { label: '', file: 'layouts/default.njk', parts: {} };

  const type = row ? getPostType(row.type) : undefined;
  const comments = row && post && type && supports(type, 'comments') && !preview ? commentsView(post, req) : null;
  const passwordForm =
    row && isProtected && !unlocked ? passwordFormHtml(db, env.t, row.id, pathOf(db, row), view.passwordNotice ?? null) : null;
  const featuredSlot = themeSlot(theme.tokens, 'wide');
  const mainView = row && post ? postView(env, row, post, { passwordForm, commentsOpen: comments?.open ?? false, imageSlot: featuredSlot, imageSize: 'xlarge' }) : null;
  if (mainView && isProtected && !unlocked) mainView.excerpt = '';
  if (mainView) mainView.translations = languageLinks(env, translationsOf(db, mainView)).filter((l) => !l.current && l.available);
  const postsPageView =
    view.postsPage && kind === 'home' ? postView(env, view.postsPage, rowsToPosts(db, [view.postsPage])[0] as Post) : null;
  const cols = typeof settings['blogColumns'] === 'number' ? settings['blogColumns'] : Number(settings['blogColumns']) || 2;
  const cardSlot = themeSlot(theme.tokens, 'wide', settings['blogLayout'] === 'list' ? 1 : cols);
  const items = listRows.map((r, i) => postView(env, r, listPosts[i] as Post, { imageSlot: cardSlot, imageSize: 'large' }));

  const pageCtx: PageCtx = {
    req,
    lang: view.lang,
    query,
    post: mainView ?? postsPageView,
    theme: { id: theme.id, parent: theme.parent ?? null, settings, layout: layoutKey },
    area: mode,
  };
  const hierarchy = await applyFilters('template.hierarchy', templateCandidates(hierarchyOf({ ...view, kind }, row)), pageCtx);
  const viewName = pickView(Array.isArray(hierarchy) ? hierarchy : ['index'], (v) => viewExists(theme, v));

  // 3. The RenderContext and the post's document.
  const pagePath = req.path;
  const ctx = createRenderContext(req, {
    mode,
    lang: view.lang,
    ...(post ? { post } : {}),
    postView: mainView ?? postsPageView ?? undefined,
    page: {
      kind: pageKind,
      path: pagePath,
      post: mainView,
      ...(archive ? { archive } : {}),
      ...(view.search !== undefined ? { search: view.search } : {}),
      // Read by core/post-list for its own pagination (`?<block id>=<n>`).
      query: queryStrings(req.query),
    },
  });
  if (mainView === null && postsPageView === null) ctx.post = null;
  const hooks: RenderHooks = {
    blocks: (blocks, c) => applyFilters('content.blocks', blocks, c),
    block: (out, block, c) => applyFilters('block.render', out, { ...c, block }),
    timeoutMs: RENDER_TIMEOUT_MS,
    onError: (e) => log.warn('block render failed', { blockId: e.blockId, type: e.type, kind: e.kind, error: e.error instanceof Error ? e.error.message : String(e.error) }),
  };
  if (mainView && post && unlocked) {
    // The featured image is the page's first image when the view shows it (templates.md 2.6).
    if (mainView.featuredImage && settings['showFeaturedImage'] === true && row?.type !== 'page') ctx.firstImageDone = true;
    const body = await renderDocument(post.doc, ctx, hooks);
    const filtered = await applyFilters('content.html', body, { ...ctx, post: mainView });
    mainView.content = isSafeHtml(filtered) ? filtered : body;
  }

  // 4. Template parts.
  const parts = await renderParts({ db, theme, layout, lang: view.lang, defaultLang: defaultLanguage(db), registry, ctx, hooks, log });

  // 5. The template context.
  const title = siteTitle(db, view.lang);
  const logoId = mediaOption(db, 'site_logo_media_id');
  const iconId = mediaOption(db, 'site_icon_media_id');
  const icon = iconId === null ? undefined : mediaInfo(iconId);
  const languages = languageLinks(env, mainView ? translationsOf(db, mainView) : []);
  const menus: Record<string, MenuItemView[]> = {};
  for (const location of Object.keys(theme.menus)) {
    const list = menuItems(env, location, pagePath, theme.menuDepth ?? 3);
    const filtered = await applyFilters('menu.items', list, { location, lang: view.lang });
    menus[location] = Array.isArray(filtered) ? filtered : list;
  }
  const bodyClassList = await applyFilters(
    'body.class',
    [
      'fo-site',
      `fo-page-${pageKind}`,
      `fo-view-${viewName}`,
      `fo-layout-${layoutKey}`,
      ...(row ? [`fo-type-${row.type}`] : []),
      ...(user ? ['fo-logged-in'] : []),
      ...settingBodyClasses(theme, settings),
    ],
    pageCtx,
  );

  // 6. Head, body open and footer.
  const titleParts = (() => {
    const site = title.trim();
    let first: string[];
    if (status === 404) first = [env.t('not_found.title')];
    else if (kind === 'search') first = [view.search ? env.t('search.title', { query: view.search }) : env.t('search.label')];
    else if (archive) first = [archive.title];
    else if (postsPageView) first = [postsPageView.title];
    else if (mainView && kind !== 'front-page') first = [mainView.title];
    else first = [];
    if (pageNo > 1) first.push(env.t('pagination.page', { n: pageNo }));
    if (first.length === 0) return [site, siteTagline(db, view.lang)];
    return [...first, site];
  })();
  const titleList = await applyFilters('document.title', titleParts, pageCtx);
  const documentTitle = (Array.isArray(titleList) ? titleList : titleParts)
    .filter((p): p is string => typeof p === 'string' && p.trim() !== '')
    .join(TITLE_SEPARATOR);

  const origin = originOf(db);
  const visible = getOption<boolean>(db, 'search_engines_visible', true) !== false;
  const noindex = preview || status === 404 || kind === 'search' || !visible;
  const description = mainView ? (isProtected ? '' : mainView.excerpt) : kind === 'front-page' || kind === 'home' ? siteTagline(db, view.lang) : '';
  const core: HeadItem[] = [
    { key: 'charset', tag: 'meta', attrs: { charset: 'utf-8' } },
    { key: 'viewport', tag: 'meta', attrs: { name: 'viewport', content: 'width=device-width, initial-scale=1' } },
    { key: 'title', tag: 'title', text: documentTitle },
  ];
  if (description.trim() !== '') core.push({ key: 'description', tag: 'meta', attrs: { name: 'description', content: description.trim() } });
  if (!noindex && status === 200) {
    const canonical = mainView ? mainView.url : pageNo > 1 ? pagedPath(view.basePath ?? homePath(env.prefix), pageNo, env.slash) : (view.basePath ?? pagePath);
    core.push({ key: 'canonical', tag: 'link', attrs: { rel: 'canonical', href: `${origin}${canonical}` } });
  }
  if (noindex) core.push({ key: 'robots', tag: 'meta', attrs: { name: 'robots', content: 'noindex' } });
  const available = languages.filter((l) => l.available);
  if (!noindex && available.length > 1) {
    for (const l of available) core.push({ key: `hreflang:${l.code}`, tag: 'link', attrs: { rel: 'alternate', hreflang: l.hreflang, href: `${origin}${l.url}` } });
  }
  if (icon && icon.mime.startsWith('image/')) core.push({ key: 'icon', tag: 'link', attrs: { rel: 'icon', href: imageSources(icon, 'thumbnail').src } });
  const version = encodeURIComponent(siteContext().config.version);
  core.push({ key: 'style:blocks', tag: 'style', href: `/_folio/blocks.css?v=${version}` });
  core.push({ key: 'style:theme-tokens', tag: 'style', href: themeCssUrl(db, theme) });
  [...themeStyleUrls(theme, 'content'), ...themeStyleUrls(theme, 'site')].forEach((href, i) => core.push({ key: `style:theme:${i}`, tag: 'style', href }));
  const assets = pageAssets(ctx, 'site');
  const headList = await applyFilters('site.head', dedupeHeadItems([...core, ...ctx.head, ...assets.head]), pageCtx);
  const head = renderHeadItems(Array.isArray(headList) ? headList : core);

  const bodyOpenList = await applyFilters('site.body_open', [], pageCtx);
  const bodyOpen = joinTrusted(Array.isArray(bodyOpenList) ? bodyOpenList : []);

  const pageHtml = [mainView?.content.toString() ?? '', ...Object.values(parts).map((p) => p.toString())].join('');
  const footerItems: SafeHtml[] = [];
  if (pageHtml.includes('data-folio-embed-src')) footerItems.push(html`<script src="/_folio/embed.js?v=${version}" defer></script>`);
  for (const src of themeScriptUrls(theme)) footerItems.push(html`<script src="${src}" defer></script>`);
  const assetFooter = renderHeadItems(assets.footer);
  if (assetFooter.html.toString() !== '') footerItems.push(assetFooter.html);
  const footerList = await applyFilters('site.footer', footerItems, pageCtx);
  const footer = joinTrusted(Array.isArray(footerList) ? footerList : footerItems);

  const templateContext: TemplateContext = {
    site: {
      title,
      tagline: siteTagline(db, view.lang),
      url: origin,
      homeUrl: homePath(env.prefix),
      lang: view.lang,
      locale: env.locale,
      dir: languageDir(view.lang),
      logo: logoId === null ? null : imageView(env, logoId, 'medium', { cap: null, desktop: 0.25, tablet: 0.5, mobile: 0.5 }),
      iconUrl: icon && icon.mime.startsWith('image/') ? imageSources(icon, 'thumbnail').src : null,
      languages,
    },
    request: {
      path: pagePath,
      search: view.search ?? null,
      page: pageNo,
      isPreview: preview,
      user: user ? { id: user.id, displayName: user.displayName, canEdit: await can(user, 'edit_posts') } : null,
    },
    query,
    post: mainView ?? postsPageView,
    posts: items,
    pagination: status === 404 ? null : paginationOf(env, view, pageNo, totalPages),
    comments,
    menus,
    theme: { id: theme.id, parent: theme.parent ?? null, settings, layout: layoutKey, layoutParts: { ...layout.parts } },
    layoutFile: layout.file,
    bodyClass: cleanClasses(Array.isArray(bodyClassList) ? bodyClassList : []),
    head: head.html,
    bodyOpen: bodyOpen.html,
    footer: footer.html,
    ext: {},
  };
  const filteredContext = await applyFilters('template.context', templateContext, pageCtx);
  const finalContext = filteredContext !== null && typeof filteredContext === 'object' ? filteredContext : templateContext;

  // 7. Render, CSP, headers, send.
  const values = toTemplateValue(finalContext) as Record<string, unknown>;
  const menuDepth = theme.menuDepth ?? 3;
  const helpers: Record<string, unknown> = {
    t: (key: unknown, vars?: Record<string, string | number>) => (typeof key === 'string' ? env.t(key, vars ?? {}) : ''),
    part: (area: unknown) => safeString(typeof area === 'string' ? (parts[area] ?? EMPTY) : EMPTY),
    menu: (location: unknown, o?: { depth?: number; class?: string }) => {
      const list = typeof location === 'string' ? (finalContext.menus[location] ?? []) : [];
      const depth = typeof o?.depth === 'number' && o.depth > 0 ? Math.min(o.depth, menuDepth) : menuDepth;
      const cls = cleanClasses(['fo-menu', typeof o?.class === 'string' ? o.class : '']);
      return safeString(menuHtml(list, depth, cls));
    },
    asset: (path: unknown) => (typeof path === 'string' ? themeAssetUrl(theme, path) : ''),
    image: (img: unknown, size: unknown, o?: { class?: string; loading?: string }) => {
      const sizeName = typeof size === 'string' ? (size as Parameters<typeof imageView>[2]) : 'large';
      const v: ImageView | null =
        typeof img === 'number' ? imageView(env, img, sizeName, featuredSlot) : img !== null && typeof img === 'object' && 'url' in img ? (img as ImageView) : null;
      if (v === null || typeof v.url !== 'string' || v.url === '') return safeString(EMPTY);
      const opts: { className?: string; eager?: boolean } = { eager: o?.loading === 'eager' };
      if (typeof o?.class === 'string') opts.className = o.class;
      return safeString(imageHtml(env, v, opts));
    },
    date: (ms: unknown, style?: unknown) =>
      typeof ms === 'number'
        ? formatDate(ms, style === 'medium' || style === 'short' || style === 'iso' || style === 'long' ? style : env.dateStyle, { locale: env.locale, timeZone: env.timeZone })
        : '',
    url: (what: unknown, arg?: unknown) => urlHelper(env, view, String(what), arg),
  };
  let out = renderTemplate(theme, `${viewName}.njk`, { ...values, ...helpers });
  const htmlFilter = await applyFilters('response.html', out, { ...pageCtx, status });
  if (typeof htmlFilter === 'string') out = htmlFilter;

  const hashes = [...ctx.scriptHashes, ...head.hashes, ...bodyOpen.hashes, ...footer.hashes];
  const csp = buildCsp(mode, { scriptHashes: hashes, directives: await cspAdditions(mode) });
  const privatePage = preview || user !== null || isProtected || ctx.cache.private === true || res.locals['folioPrivate'] === true;
  const headers: Record<string, string> = {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Language': view.lang,
    'Cache-Control': privatePage ? 'private, no-store' : 'no-cache',
  };
  const headerList = await applyFilters('http.headers', { ...headers }, { area: mode, status, path: pagePath });
  const finalHeaders: Record<string, string> = {};
  if (headerList !== null && typeof headerList === 'object') {
    for (const [name, value] of Object.entries(headerList)) {
      const v = sanitizeHeaderValue(value);
      if (v !== null && /^[A-Za-z0-9-]{1,64}$/.test(name) && name.toLowerCase() !== 'content-security-policy') finalHeaders[name] = v;
    }
  }
  // The CSP is core's (14.6); plugins add to it through csp.directives only. A preview URL holds its token, so no
  // plugin header may let the page's requests send it as Referer (14.5).
  finalHeaders['Content-Security-Policy'] = csp;
  if (preview) finalHeaders['Referrer-Policy'] = 'no-referrer';
  for (const [name, value] of Object.entries(finalHeaders)) res.setHeader(name, value);
  res.status(status).send(out);

  const cacheable =
    req.method === 'GET' &&
    user === null &&
    !hasSessionCookie(req) &&
    res.getHeader('set-cookie') === undefined &&
    (status === 200 || status === 404) &&
    !preview &&
    !isProtected &&
    ctx.cache.private !== true &&
    res.locals['folioPrivate'] !== true;
  const startedAt = typeof res.locals['startedAt'] === 'number' ? res.locals['startedAt'] : Date.now();
  const q = req.originalUrl.indexOf('?');
  void doAction('response.page_sent', {
    path: preview ? '/preview/:token' : pagePath,
    query: q >= 0 ? req.originalUrl.slice(q + 1) : '',
    lang: view.lang,
    status,
    html: out,
    headers: finalHeaders,
    cacheable,
    maxAgeS: typeof ctx.cache.maxAgeS === 'number' ? ctx.cache.maxAgeS : null,
    startedAt,
  });
}

/** `url(kind, arg)` in views (8.4). */
function urlHelper(env: ViewEnv, view: ResolvedView, kind: string, arg: unknown): string {
  switch (kind) {
    case 'home':
    case 'search':
      return homePath(env.prefix);
    case 'feed':
      return withTrailing(`${env.prefix}/feed`, true);
    case 'post': {
      const id = Number(arg);
      if (!Number.isInteger(id) || id <= 0) return '';
      const row = env.db.prepare("SELECT * FROM posts WHERE id = ? AND status = 'published'").get(id) as PostRow | undefined;
      return row ? postPath(env.db, row) : '';
    }
    case 'term': {
      const id = Number(arg);
      return Number.isInteger(id) && id > 0 ? resolveFolioLink(env, `folio:term/${id}`).replace(/^#$/, '') : '';
    }
    case 'author': {
      const id = Number(arg);
      if (!Number.isInteger(id) || id <= 0) return '';
      const u = env.db.prepare('SELECT nicename FROM users WHERE id = ?').get(id) as { nicename: string } | undefined;
      return u ? authorPath(env.prefix, u.nicename, env.slash) : '';
    }
    case 'page': {
      const n = Number(arg);
      return Number.isInteger(n) && n >= 1 ? pagedPath(view.basePath ?? homePath(env.prefix), n, env.slash) : '';
    }
    default:
      return '';
  }
}
