// Options (PLAN 5.4): site settings as JSON in `options`, with per-language rows in `option_translations` for the
// options marked "per language". Reads fall back to the defaults below; only changed values are stored.
import { randomBytes } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import type { UserRef } from '@folio/shared/hooks';
import { doAction } from '../runtime/hooks.js';

/** The defaults of 5.4. Options set by the install wizard (`site_title`, `admin_email`, ...) have none. */
export const OPTION_DEFAULTS = {
  site_tagline: '',
  site_logo_media_id: null,
  site_icon_media_id: null,
  date_style: 'long',
  time_style: 'short',
  week_start: 1,
  users_can_register: false,
  default_role: 'subscriber',
  update_check: true,
  invite_days: 7,
  default_layout: 'default',
  front_page: 'posts',
  front_page_group: null,
  posts_page_group: null,
  privacy_page_group: null,
  posts_per_page: 10,
  feed_items: 10,
  feed_full_text: true,
  search_engines_visible: true,
  comments_default_open: true,
  comments_require_name_email: true,
  comments_registration: false,
  comments_close_after_days: 0,
  comments_threaded: true,
  comments_thread_depth: 5,
  comments_per_page: 50,
  comments_order: 'asc',
  comments_moderation: 'first_time',
  comments_max_links: 2,
  comments_hold_words: [],
  comments_block_words: [],
  comments_ip_retention_days: 30,
  avatars: 'initials',
  media_max_px: 2560,
  media_jpeg_quality: 82,
  media_year_month_folders: true,
  permalink_structure: '/%year%/%monthnum%/%postname%/',
  category_base: 'category',
  tag_base: 'tag',
  missing_translation: 'fallback',
  browser_language_redirect: false,
  previous_default_language: null,
  revisions_keep: 50,
  trash_days: 30,
  active_theme: 'base',
  menu_locations: {},
  mail_from_name: '',
  mail_from_address: '',
  cache_epoch: 0,
} as const satisfies Record<string, unknown>;

/** Options that may have rows in option_translations (5.4). */
export const TRANSLATABLE_OPTIONS: readonly string[] = ['site_title', 'site_tagline'];

/** Values that never leave the server: not in hooks, API responses, exports or logs (5.4, 14.4). */
export const SECRET_OPTIONS: readonly string[] = ['site_secret'];

function parse(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch (_e) {
    return null;
  }
}

/** The stored value, else the default of 5.4, else `fallback`, else null. */
export function getOption<T = unknown>(db: Database, name: string, fallback?: T): T {
  const row = db.prepare('SELECT value FROM options WHERE name = ?').get(name) as { value: string } | undefined;
  if (row) return parse(row.value) as T;
  if (name in OPTION_DEFAULTS) return OPTION_DEFAULTS[name as keyof typeof OPTION_DEFAULTS] as T;
  return (fallback ?? null) as T;
}

/** True when the option has a stored row (defaults do not count). */
export function hasOption(db: Database, name: string): boolean {
  return db.prepare('SELECT 1 FROM options WHERE name = ?').get(name) !== undefined;
}

/** Every stored autoload option merged over the defaults, for a request that reads many. */
export function getOptions(db: Database): Record<string, unknown> {
  const out: Record<string, unknown> = { ...OPTION_DEFAULTS };
  const rows = db.prepare('SELECT name, value FROM options WHERE autoload = 1').all() as { name: string; value: string }[];
  for (const row of rows) if (!SECRET_OPTIONS.includes(row.name)) out[row.name] = parse(row.value);
  return out;
}

export interface SetOptionOptions {
  /** Who made the change, for `option.updated`; null for the CLI, tasks and the install wizard. */
  by?: UserRef | null;
  autoload?: boolean;
  /** Skip the `option.updated` action (the install transaction fires none). */
  silent?: boolean;
}

/** Stores a value and fires `option.updated` (9.7) with `'[secret]'` in place of secret values. */
export function setOption(db: Database, name: string, value: unknown, opts: SetOptionOptions = {}): void {
  const previous = getOption(db, name);
  db.prepare(
    `INSERT INTO options (name, value, autoload) VALUES (?, ?, ?)
     ON CONFLICT(name) DO UPDATE SET value = excluded.value, autoload = excluded.autoload`,
  ).run(name, JSON.stringify(value), opts.autoload === false ? 0 : 1);
  if (opts.silent) return;
  const secret = SECRET_OPTIONS.includes(name);
  void doAction('option.updated', {
    name,
    value: secret ? '[secret]' : value,
    previous: secret ? '[secret]' : previous,
    by: opts.by ?? null,
  });
}

export function deleteOption(db: Database, name: string): void {
  db.prepare('DELETE FROM options WHERE name = ?').run(name);
  db.prepare('DELETE FROM option_translations WHERE name = ?').run(name);
}

/** A per-language value (5.4): the option_translations row for `lang`, else the option itself. */
export function getOptionIn<T = unknown>(db: Database, name: string, lang: string, fallback?: T): T {
  if (TRANSLATABLE_OPTIONS.includes(name)) {
    const row = db.prepare('SELECT value FROM option_translations WHERE name = ? AND lang = ?').get(name, lang) as
      | { value: string }
      | undefined;
    if (row) return parse(row.value) as T;
  }
  return getOption<T>(db, name, fallback);
}

/** Stores the value of a per-language option in one language. */
export function setOptionIn(db: Database, name: string, lang: string, value: unknown): void {
  if (!TRANSLATABLE_OPTIONS.includes(name)) throw new Error(`Option ${name} has no per-language values`);
  db.prepare(
    `INSERT INTO option_translations (name, lang, value) VALUES (?, ?, ?)
     ON CONFLICT(name, lang) DO UPDATE SET value = excluded.value`,
  ).run(name, lang, JSON.stringify(value));
}

/** The 32-byte `site_secret` (5.4), made at first start. It keys form tokens, install cookies and sealed settings. */
export function ensureSiteSecret(db: Database): Buffer {
  const stored = db.prepare("SELECT value FROM options WHERE name = 'site_secret'").get() as { value: string } | undefined;
  if (stored) {
    const value = parse(stored.value);
    if (typeof value === 'string') {
      const key = Buffer.from(value, 'base64');
      if (key.length === 32) return key;
    }
  }
  const key = randomBytes(32);
  setOption(db, 'site_secret', key.toString('base64'), { autoload: false, silent: true });
  return key;
}

/** The site secret, made when missing. */
export function siteSecret(db: Database): Buffer {
  return ensureSiteSecret(db);
}
