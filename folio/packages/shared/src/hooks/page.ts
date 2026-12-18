// The page a site hook runs for (PLAN 9.7 `PageCtx`) and the template context of 8.4. Types only.
import type { TextDirection } from '../lang/types.js';
import type { SafeHtml } from '../render/html.js';
import type {
  ArchiveView,
  ImageView,
  LanguageLinkView,
  MenuItemView,
  PageKind,
  PostView,
} from '../render/types.js';

/**
 * The parts of the incoming request a page hook may read. The server passes its Express request, which has all
 * of these; @folio/shared has no Express types, so the hooks name only what plugins use (`req.path`).
 */
export interface HookRequest {
  method: string;
  /** The path without the query string, language prefix included. */
  path: string;
  originalUrl: string;
  headers: Record<string, string | string[] | undefined>;
  /** The client address after the trusted proxy rules (15.4). */
  ip?: string | undefined;
}

/** `PageCtx['theme']`: the active theme. */
export interface PageTheme {
  id: string;
  parent: string | null;
  settings: Record<string, unknown>;
  /** The layout key chosen for this page (8.6.5). */
  layout: string;
}

/** `TemplateContext['query']` (8.4). */
export interface PageQuery {
  kind: PageKind;
  archive?: ArchiveView;
  total: number;
  totalPages: number;
}

/**
 * The page being rendered (9.7): the context of `document.title`, `site.head`, `site.body_open`, `site.footer`,
 * `body.class`, `template.hierarchy`, `template.context` and `response.html`, and of `when` in asset definitions.
 */
export interface PageCtx {
  req: HookRequest;
  lang: string;
  query: PageQuery;
  /** The PostView of singular views, else null. */
  post: PostView | null;
  theme: PageTheme;
  area: 'site' | 'preview';
}

/** 8.4. `form` and `avatarHtml` are escaped HTML; the server turns them into nunjucks SafeStrings. */
export interface CommentView {
  id: number;
  authorName: string;
  authorUrl: string | null;
  avatarHtml: SafeHtml;
  date: number;
  dateText: string;
  dateIso: string;
  content: SafeHtml;
  children: CommentView[];
  replyUrl: string;
}

/** 8.4. */
export interface CommentsView {
  list: CommentView[];
  count: number;
  open: boolean;
  form: SafeHtml;
  notice: string | null;
}

/**
 * The variables every view receives (8.4), the value of the `template.context` filter. Where 8.4 says SafeString
 * this type says SafeHtml: hooks see SafeHtml, and core turns every SafeHtml (in `ext` at any depth of plain
 * objects and arrays too) into a nunjucks SafeString after the filter ran.
 */
export interface TemplateContext {
  site: {
    title: string;
    tagline: string;
    url: string;
    homeUrl: string;
    lang: string;
    locale: string;
    /** From languageDir(lang) (8.4). */
    dir: TextDirection;
    logo: ImageView | null;
    iconUrl: string | null;
    languages: LanguageLinkView[];
  };
  request: {
    path: string;
    search: string | null;
    page: number;
    isPreview: boolean;
    user: { id: number; displayName: string; canEdit: boolean } | null;
  };
  query: PageQuery;
  /**
   * Singular views; on a posts page (posts_page_group) that page, whose title the home view shows; null when the
   * front page lists posts.
   */
  post: PostView | null;
  /** Home, archives and search. */
  posts: PostView[];
  pagination: {
    current: number;
    total: number;
    prevUrl: string | null;
    nextUrl: string | null;
    pages: { n: number; url: string; current: boolean }[];
  } | null;
  /** Singular views of types that support comments. */
  comments: CommentsView | null;
  /** By theme location, in the current language. */
  menus: Record<string, MenuItemView[]>;
  theme: {
    id: string;
    parent: string | null;
    settings: Record<string, unknown>;
    layout: string;
    layoutParts: Record<string, boolean>;
  };
  /** The chosen layout's `file`, for {% extends layoutFile %} (8.6.5). */
  layoutFile: string;
  bodyClass: string;
  /** Every page must output all three. */
  head: SafeHtml;
  bodyOpen: SafeHtml;
  footer: SafeHtml;
  /** Values plugins add in template.context, keyed by plugin id; starts as {}. */
  ext: Record<string, Record<string, unknown>>;
}
