// The data shapes that hook payloads and contexts carry (PLAN 9.7): the REST shapes of 7.3 that hooks hand out,
// and the hook-only shapes 9.6 and 9.7 define (UserRef, SpamVerdict, FeedItem, SitemapEntry, HealthCheck, ...).
// Types only: this module has no runtime.
import type { Role } from '../caps/table.js';
import type { IconKey } from '../icons/index.js';
import type { ContentLanguage } from '../lang/types.js';
import type { SafeHtml } from '../render/html.js';
import type { FolioDoc, PostStatus } from '../schema/types.js';

// People ---------------------------------------------------------------------------------------------------

/** Who made a change (9.7). It survives in logs after the user is deleted. */
export interface UserRef {
  id: number;
  login: string;
  displayName: string;
}

/** A user as the plugin API helpers and hook payloads hand it out (7.3). No password hash, ever. */
export interface User {
  id: number;
  login: string;
  email: string;
  displayName: string;
  nicename: string;
  role: Role;
  locale: string | null;
  createdAt: number;
  lastLoginAt: number | null;
  disabledAt: number | null;
  /** Set while an invite is pending (13.1 Users). */
  invitedAt: number | null;
}

// Posts ----------------------------------------------------------------------------------------------------

/** 7.3. A row of `GET /api/v1/posts`. */
export interface PostSummary {
  id: number;
  type: string;
  status: PostStatus;
  lang: string;
  translationGroup: string;
  title: string;
  slug: string;
  link: string;
  authorId: number | null;
  authorName: string;
  parentId: number | null;
  menuOrder: number;
  featuredMediaId: number | null;
  sticky: boolean;
  hasPassword: boolean;
  commentCount: number;
  publishedAt: number | null;
  updatedAt: number;
  version: number;
  /** Taxonomy to term ids. */
  terms: Record<string, number[]>;
  translations: { lang: string; postId: number; status: PostStatus; outdated: boolean }[];
  lockedBy: { id: number; name: string } | null;
}

/** 7.3. */
export interface Post extends PostSummary {
  excerpt: string;
  doc: FolioDoc;
  layout: string;
  commentStatus: 'open' | 'closed';
  meta: Record<string, unknown>;
  translatedFrom: number | null;
  outdated: boolean;
  createdAt: number;
}

/** 7.3. PATCH sends any subset. */
export interface PostInput {
  title?: string;
  slug?: string;
  status?: PostStatus;
  publishedAt?: number | null;
  excerpt?: string;
  doc?: FolioDoc;
  authorId?: number;
  parentId?: number | null;
  menuOrder?: number;
  featuredMediaId?: number | null;
  layout?: string;
  commentStatus?: 'open' | 'closed';
  sticky?: boolean;
  /** null removes protection. */
  password?: string | null;
  terms?: Record<string, number[]>;
  meta?: Record<string, unknown>;
  saveReason?: 'restore';
}

/** 7.3. Name, slug and description are in `lang`. */
export interface Term {
  id: number;
  taxonomy: string;
  lang: string;
  name: string;
  slug: string;
  description: string;
  parentId: number | null;
  count: number;
}

/** 7.3 `Language`: a content language, the `languages` row (11.4). */
export type Language = ContentLanguage;

// Media ----------------------------------------------------------------------------------------------------

export type MediaKind = 'image' | 'video' | 'audio' | 'document' | 'other';

/** 7.3. */
export interface Media {
  id: number;
  kind: MediaKind;
  mime: string;
  url: string;
  originalName: string;
  width: number | null;
  height: number | null;
  filesize: number;
  sizes: Record<string, { url: string; width: number; height: number }>;
  title: string;
  alt: string;
  caption: string;
  description: string;
  /** 0-1 (13.6). */
  focal: { x: number; y: number };
  /** True once cropped, rotated or flipped (the original is kept). */
  edited: boolean;
  authorId: number | null;
  attachedPostId: number | null;
  usage?: { postId: number; title: string }[];
  createdAt: number;
}

/** 7.3. `limit` 1-200, default 50. */
export interface MediaQuery {
  kind?: MediaKind | MediaKind[];
  mime?: string[];
  search?: string;
  attachedPostId?: number;
  afterId?: number;
  order?: 'asc' | 'desc';
  limit?: number;
  offset?: number;
}

/** `media.upload_types` (9.7, 13.6): a file type a plugin adds to the upload checks. */
export interface UploadType {
  ext: string;
  mime: string;
  kind: MediaKind;
  /** Checks the first bytes of the file. The server passes a Buffer, which is a Uint8Array. */
  sniff(buf: Uint8Array): boolean;
  maxMb?: number;
}

/** The value of `media.before_store` (9.7): the file as it is about to be stored. */
export interface StoredFile {
  /** The server passes a Buffer; a callback may return any Uint8Array. */
  buffer: Uint8Array;
  mime: string;
  ext: string;
  name: string;
}

/** `media.image_sizes` (9.7, D19). */
export interface ImageSizeDef {
  name: string;
  width: number;
  height?: number;
  crop: boolean;
}

/**
 * `media.encode_options` (9.7). Core's defaults: `maxPx` from `media_max_px`, jpeg quality from
 * `media_jpeg_quality` with `mozjpeg: false` and `progressive: true`, png `compressionLevel: 9`, `palette: false`,
 * `quality: 90`, webp quality from `media_jpeg_quality`.
 */
export interface EncodeOptions {
  maxPx: number;
  jpeg: { quality: number; mozjpeg: boolean; progressive: boolean };
  png: { compressionLevel: number; palette: boolean; quality: number };
  webp: { quality: number };
}

/** What `media.edited` reports (13.6): the operations of one edit, as `POST /api/v1/media/:id/edit` takes them. */
export interface MediaEditOps {
  rotate?: 0 | 90 | 180 | 270;
  flip?: 'h' | 'v';
  crop?: { x: number; y: number; width: number; height: number };
  restore?: true;
}

// Comments and spam ----------------------------------------------------------------------------------------

export type CommentStatus = 'pending' | 'approved' | 'spam' | 'trash';

/** A `comments` row (5.1) as hook payloads carry it. Webhooks strip the email, IP and user agent (9.11). */
export interface Comment {
  id: number;
  postId: number;
  parentId: number | null;
  userId: number | null;
  authorName: string;
  authorEmail: string;
  authorUrl: string;
  /** Blanked after `comments_ip_retention_days`. */
  authorIp: string;
  userAgent: string;
  /** Plain text. */
  content: string;
  status: CommentStatus;
  /** From the spam.check filter, `<owner>.<code>`. */
  spamReasons: string[];
  createdAt: number;
  updatedAt: number;
}

/** 9.6. The value of `comment.before_save`. */
export interface CommentInput {
  postId: number;
  parentId: number | null;
  userId: number | null;
  authorName: string;
  authorEmail: string;
  authorUrl: string;
  content: string;
  lang: string;
}

/** 9.6. The context of `spam.check` and the argument of `api.spam.check`. */
export interface SpamContext {
  kind: 'comment' | 'register' | (string & {});
  text: string;
  fields: Record<string, string>;
  author: { name: string; email: string; url: string; ip: string; userAgent: string };
  postId: number | null;
  elapsedMs: number | null;
  honeypot: string;
  lang: string;
}

/** 9.7. A reason is `<owner>.<code>`: `core.honeypot`, `antispam.ip_blocklist`. */
export interface SpamVerdict {
  verdict: 'ok' | 'hold' | 'spam';
  score: number;
  reasons: string[];
}

// Menus, templates, feeds and sitemaps ---------------------------------------------------------------------

/** A `menus` row as `GET /api/v1/menus` lists it (7.4). */
export interface Menu {
  id: number;
  name: string;
  slug: string;
  lang: string;
  translationGroup: string;
  /** Theme menu locations this menu is assigned to. */
  locations: string[];
}

/** 9.6. The value of `feed.item`. */
export interface FeedItem {
  title: string;
  link: string;
  guid: string;
  pubDate: number;
  author: string;
  categories: string[];
  description: string;
  contentHtml: string | null;
  enclosure?: { url: string; length: number; type: string };
}

/** 9.7 `sitemap.entries`. `lastmod` in ms; `alternates` are the published translations (11.10). */
export interface SitemapEntry {
  loc: string;
  lastmod: number | null;
  alternates: { hreflang: string; href: string }[];
  postId?: number;
  termId?: number;
  userId?: number;
}

// Admin ----------------------------------------------------------------------------------------------------

/** 9.6. An entry of the `admin.menu` filter. The label is already translated. */
export interface AdminMenuItem {
  id: string;
  label: string;
  href: string;
  icon?: IconKey;
  badge?: number;
  /** One translated sentence on what the screen is for, shown in the side menu's help bubble (13.1). */
  description?: string;
  position: number;
  children: AdminMenuItem[];
}

export type HealthStatus = 'good' | 'recommended' | 'critical';

/**
 * 9.7 `site_health.checks`, 13.9. `label`, `message`, `fix` and `link.label` are keys of the owner's domain; `fix`
 * is one line on how to fix it. The screen shows good as Pass, recommended as Warn and critical as Fail.
 */
export interface HealthCheck {
  /** `<owner>.<name>`. */
  id: string;
  label: string;
  status: HealthStatus;
  message: string;
  vars?: Record<string, string | number>;
  fix?: string;
  link?: { label: string; href: string };
}

// Jobs, mail, webhooks, privacy and updates ----------------------------------------------------------------

export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

/** A job as `GET /api/v1/jobs/:id` returns it (7.4). */
export interface Job {
  id: number;
  owner: string;
  kind: string;
  status: JobStatus;
  progress: number;
  total: number;
  message: string;
  result: unknown;
  log: string[];
}

/** 9.11. `purpose` names the mail (`password-reset`, `forms.notify`); `lang` the language it is written in. */
export interface MailMessage {
  to: string | string[];
  cc?: string[];
  bcc?: string[];
  replyTo?: string;
  subject: string;
  text: string;
  html?: SafeHtml;
  purpose: string;
  lang?: string;
  headers?: Record<string, string>;
}

/** A message after core set `from` from `mail_from_name` and `mail_from_address` (9.11). */
export type SentMailMessage = MailMessage & { from: string };

/** A webhook as `GET /api/v1/webhooks` lists it (13.13). The secret is never in a payload. */
export interface Webhook {
  id: number;
  name: string;
  url: string;
  events: string[];
  enabled: boolean;
}

export type WebhookDeliveryState = 'pending' | 'ok' | 'retrying' | 'failed';

/** A `webhook_deliveries` row (5.1) without the body. */
export interface WebhookDelivery {
  id: number;
  webhookId: number;
  /** The uuid sent as X-Folio-Delivery. */
  deliveryId: string;
  event: string;
  attempt: number;
  state: WebhookDeliveryState;
  statusCode: number | null;
  durationMs: number | null;
  error: string | null;
  /** The first 2 KB of the response. */
  responseExcerpt: string | null;
  nextAttemptAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export type PrivacyRequestKind = 'export' | 'erase';
export type PrivacyRequestStatus = 'pending' | 'confirmed' | 'running' | 'done' | 'failed' | 'expired';

/** `request` in the privacy actions (9.7). The email address is never in the payload. */
export interface PrivacyRequestRef {
  id: number;
  kind: PrivacyRequestKind;
  status: PrivacyRequestStatus;
  lang: string;
}

/** An entry of the `privacy.exporters` and `privacy.erasers` filters, in run order (9.6, D64). */
export interface PrivacyRegistryEntry {
  /** `<owner>.<name>`. */
  id: string;
  /** A key in the owner's domain. */
  label: string;
  owner: string;
}

/** `UpdateStatus['state']` (7.3, 13.15). */
export type UpdateState = 'idle' | 'running' | 'done' | 'rolled_back' | 'failed';

// Import ---------------------------------------------------------------------------------------------------

/** `WxrReport['counts']` (3.5, 13.16). */
export interface ImportCounts {
  posts: number;
  pages: number;
  attachments: number;
  comments: number;
  terms: number;
  users: number;
}

/** One entry of `import.old_paths`: a published item whose WordPress path differs from its new path. */
export interface ImportOldPath {
  oldPath: string;
  postId: number;
  lang: string;
}

/** The parsed WXR item `import.post_meta` receives as `wpPost` (13.16). */
export interface WxrPost {
  wpId: number;
  guid: string;
  /** `post`, `page` or another WordPress post type. */
  postType: string;
  /** The WordPress status: `publish`, `future`, `draft`, `pending`, `private`. */
  status: string;
  title: string;
  slug: string;
  /** The item's WordPress URL. */
  link: string;
  /** `post_date_gmt` in ms. */
  date: number;
  /** The item's postmeta, key to value; a repeated key keeps its last value. */
  meta: Record<string, string>;
}

// Requests, logins and editor ------------------------------------------------------------------------------

/**
 * Where a request was handled: the areas of 8.1 step 4, plus `static` for the files of step 2 and `/healthz`,
 * which are served before areas are detected.
 */
export type RequestArea = 'site' | 'api' | 'admin' | 'install' | 'preview' | 'plugin-public' | 'uploads' | 'static';

export type LoginMethod = 'password' | 'challenge';

/** `password` also covers accounts with no password (pending invites, imported authors). */
export type LoginFailReason = 'password' | 'locked' | 'challenge' | 'disabled' | 'denied' | 'app_password';

/** The value of `auth.before_login`. `message` is a key in the plugin's domain. */
export type LoginDecision =
  | { allow: true }
  | { allow: false; code: string; message: string; vars?: Record<string, string | number> };

/** Where a text action runs in the editor (12.15). */
export type TextActionContext = 'selection' | 'block' | 'document' | 'excerpt' | 'title' | 'field' | 'alt';

/** `content.changed` kinds (9.7). */
export type ContentChangeKind =
  | 'post'
  | 'term'
  | 'menu'
  | 'option'
  | 'theme'
  | 'plugin'
  | 'part'
  | 'media'
  | 'comment'
  | 'language'
  | 'template';
