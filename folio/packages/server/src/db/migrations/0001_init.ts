// The core schema (PLAN 5.1): every table, column, index, constraint and trigger, including the columns and
// tables of the later plans. Merged migrations never change; a schema change is a new file (5.2).

export const sql = `
CREATE TABLE schema_migrations (
  version INTEGER PRIMARY KEY, name TEXT NOT NULL, sha256 TEXT NOT NULL,
  applied_at INTEGER NOT NULL, folio_version TEXT NOT NULL);

-- Settings
CREATE TABLE options (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  autoload INTEGER NOT NULL DEFAULT 1) WITHOUT ROWID;
CREATE TABLE option_translations (
  name TEXT NOT NULL, lang TEXT NOT NULL, value TEXT NOT NULL,
  PRIMARY KEY (name, lang)) WITHOUT ROWID;

-- People
CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  login TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT,
  display_name TEXT NOT NULL,
  nicename TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'subscriber'
    CHECK (role IN ('subscriber','contributor','author','editor','administrator')),
  locale TEXT,
  bio TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '',
  avatar_media_id INTEGER REFERENCES media(id) ON DELETE SET NULL,
  must_reset INTEGER NOT NULL DEFAULT 0,
  invited_at INTEGER,
  created_at INTEGER NOT NULL, last_login_at INTEGER, disabled_at INTEGER);
CREATE TABLE user_meta (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key TEXT NOT NULL, value TEXT NOT NULL,
  PRIMARY KEY (user_id, key)) WITHOUT ROWID;
CREATE TABLE sessions (
  id_hash BLOB PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_token TEXT NOT NULL,
  created_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
  reauth_until INTEGER,
  ip TEXT, user_agent TEXT) WITHOUT ROWID;
CREATE INDEX sessions_user ON sessions(user_id);
CREATE TABLE auth_challenges (
  id_hash BLOB PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kinds TEXT NOT NULL,
  remember INTEGER NOT NULL DEFAULT 0, next TEXT,
  attempts INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE login_throttle (
  key TEXT PRIMARY KEY,
  failures INTEGER NOT NULL, window_start INTEGER NOT NULL, locked_until INTEGER) WITHOUT ROWID;
CREATE TABLE reset_tokens (
  token_hash BLOB PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'reset' CHECK (kind IN ('reset','invite')),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  used_at INTEGER,
  expires_at INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE app_passwords (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  hash TEXT NOT NULL,
  last_used_at INTEGER, last_ip TEXT,
  created_at INTEGER NOT NULL);
CREATE INDEX app_passwords_user ON app_passwords(user_id);

-- Languages
CREATE TABLE languages (
  code TEXT PRIMARY KEY,
  locale TEXT NOT NULL,
  name TEXT NOT NULL,
  url_prefix TEXT NOT NULL UNIQUE,
  public INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID;
CREATE TABLE ui_languages (
  code TEXT PRIMARY KEY, added_at INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE string_translations (
  domain TEXT NOT NULL, lang TEXT NOT NULL, key TEXT NOT NULL,
  value TEXT NOT NULL,
  is_plural INTEGER NOT NULL DEFAULT 0,
  source_hash TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL, updated_at INTEGER NOT NULL,
  PRIMARY KEY (domain, lang, key)) WITHOUT ROWID;

-- Content
CREATE TABLE posts (
  id INTEGER PRIMARY KEY,
  type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN
    ('auto-draft','draft','pending','scheduled','published','private','trash')),
  lang TEXT NOT NULL,
  translation_group TEXT NOT NULL,
  translated_from INTEGER,
  translated_from_rev INTEGER,
  translated_from_hash TEXT,
  content_hash TEXT NOT NULL DEFAULT '',
  author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  parent_id INTEGER REFERENCES posts(id) ON DELETE SET NULL,
  menu_order INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL DEFAULT '',
  slug TEXT NOT NULL DEFAULT '',
  excerpt TEXT NOT NULL DEFAULT '',
  doc TEXT NOT NULL DEFAULT '{"v":1,"blocks":[]}',
  content_text TEXT NOT NULL DEFAULT '',
  featured_media_id INTEGER REFERENCES media(id) ON DELETE SET NULL,
  layout TEXT NOT NULL DEFAULT 'default',
  password_hash TEXT,
  comment_status TEXT NOT NULL DEFAULT 'open' CHECK (comment_status IN ('open','closed')),
  sticky INTEGER NOT NULL DEFAULT 0,
  comment_count INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  published_at INTEGER,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  trashed_at INTEGER, trash_prev_status TEXT);
CREATE UNIQUE INDEX posts_slug ON posts(type, lang, IFNULL(parent_id, 0), slug)
  WHERE status NOT IN ('auto-draft','trash') AND slug <> '';
CREATE UNIQUE INDEX posts_group_lang ON posts(translation_group, lang) WHERE status NOT IN ('auto-draft','trash');
CREATE INDEX posts_list ON posts(type, lang, status, published_at DESC);
CREATE INDEX posts_author ON posts(author_id, type, status);
CREATE INDEX posts_tree ON posts(parent_id, menu_order);
CREATE INDEX posts_scheduled ON posts(published_at) WHERE status = 'scheduled';
CREATE INDEX posts_group ON posts(translation_group);

CREATE TABLE post_meta (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  key TEXT NOT NULL, value TEXT NOT NULL,
  PRIMARY KEY (post_id, key)) WITHOUT ROWID;
CREATE INDEX post_meta_key ON post_meta(key);
CREATE TABLE post_terms (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  term_id INTEGER NOT NULL REFERENCES terms(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, term_id)) WITHOUT ROWID;
CREATE INDEX post_terms_term ON post_terms(term_id, post_id);
CREATE TABLE post_locks (
  post_id INTEGER PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  acquired_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE autosaves (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  base_version INTEGER NOT NULL,
  title TEXT NOT NULL, excerpt TEXT NOT NULL, doc TEXT NOT NULL,
  meta TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, user_id)) WITHOUT ROWID;
CREATE TABLE revisions (
  id INTEGER PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL CHECK (reason IN ('save','publish','restore','import')),
  title TEXT NOT NULL, excerpt TEXT NOT NULL, doc TEXT NOT NULL,
  meta TEXT NOT NULL DEFAULT '{}',
  content_hash TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL);
CREATE INDEX revisions_post ON revisions(post_id, id DESC);
CREATE TABLE old_paths (
  path TEXT PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE preview_tokens (
  token_hash BLOB PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('post','theme','template','part')),
  post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
  payload TEXT NOT NULL,
  expires_at INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE pattern_usage (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  pattern_group TEXT NOT NULL,
  PRIMARY KEY (post_id, pattern_group)) WITHOUT ROWID;
CREATE INDEX pattern_usage_group ON pattern_usage(pattern_group);
CREATE TABLE templates (
  id INTEGER PRIMARY KEY,
  uuid TEXT NOT NULL UNIQUE,
  scope TEXT NOT NULL CHECK (scope IN ('page','post','pattern')),
  name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'general',
  doc TEXT NOT NULL,
  layout TEXT,
  lang TEXT,
  thumbnail_media_id INTEGER REFERENCES media(id) ON DELETE SET NULL,
  source TEXT NOT NULL DEFAULT 'user' CHECK (source IN ('user','import')),
  author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);

-- Taxonomies
CREATE TABLE terms (
  id INTEGER PRIMARY KEY,
  taxonomy TEXT NOT NULL,
  name TEXT NOT NULL, slug TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  parent_id INTEGER REFERENCES terms(id) ON DELETE SET NULL,
  count INTEGER NOT NULL DEFAULT 0,
  UNIQUE (taxonomy, slug));
CREATE INDEX terms_tree ON terms(taxonomy, parent_id);
CREATE TABLE term_translations (
  term_id INTEGER NOT NULL REFERENCES terms(id) ON DELETE CASCADE,
  taxonomy TEXT NOT NULL, lang TEXT NOT NULL,
  name TEXT NOT NULL, slug TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (term_id, lang), UNIQUE (taxonomy, lang, slug)) WITHOUT ROWID;

-- Media
CREATE TABLE media (
  id INTEGER PRIMARY KEY,
  author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  attached_post_id INTEGER REFERENCES posts(id) ON DELETE SET NULL,
  file TEXT NOT NULL UNIQUE,
  original_name TEXT NOT NULL,
  mime TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('image','video','audio','document','other')),
  width INTEGER, height INTEGER, duration_ms INTEGER,
  filesize INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  sizes TEXT NOT NULL DEFAULT '{}',
  variants TEXT NOT NULL DEFAULT '{}',
  title TEXT NOT NULL DEFAULT '', alt TEXT NOT NULL DEFAULT '',
  caption TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
  meta TEXT NOT NULL DEFAULT '{}',
  focal_x REAL NOT NULL DEFAULT 0.5, focal_y REAL NOT NULL DEFAULT 0.5,
  original_file TEXT,
  edited_at INTEGER,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX media_list ON media(kind, created_at DESC);
CREATE INDEX media_sha ON media(sha256);
CREATE TABLE media_usage (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  media_id INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, media_id)) WITHOUT ROWID;
CREATE INDEX media_usage_media ON media_usage(media_id);

-- Comments
CREATE TABLE comments (
  id INTEGER PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  parent_id INTEGER REFERENCES comments(id) ON DELETE SET NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  author_name TEXT NOT NULL, author_email TEXT NOT NULL DEFAULT '', author_url TEXT NOT NULL DEFAULT '',
  author_ip TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','spam','trash')),
  spam_reasons TEXT NOT NULL DEFAULT '[]',
  trash_prev_status TEXT,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX comments_post ON comments(post_id, status, created_at);
CREATE INDEX comments_status ON comments(status, created_at DESC);
CREATE INDEX comments_email ON comments(author_email, status);

-- Menus
CREATE TABLE menus (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL, slug TEXT NOT NULL,
  lang TEXT NOT NULL, translation_group TEXT NOT NULL,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  UNIQUE (slug, lang), UNIQUE (translation_group, lang));
CREATE TABLE menu_items (
  id INTEGER PRIMARY KEY,
  menu_id INTEGER NOT NULL REFERENCES menus(id) ON DELETE CASCADE,
  parent_id INTEGER REFERENCES menu_items(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('custom','home','post','term','post_type_archive','language_switcher')),
  post_group TEXT,
  term_id INTEGER REFERENCES terms(id) ON DELETE CASCADE,
  object_type TEXT,
  url TEXT NOT NULL DEFAULT '',
  label TEXT NOT NULL DEFAULT '',
  title_attr TEXT NOT NULL DEFAULT '',
  target TEXT NOT NULL DEFAULT '' CHECK (target IN ('','_blank')),
  rel TEXT NOT NULL DEFAULT '',
  classes TEXT NOT NULL DEFAULT '');
CREATE INDEX menu_items_tree ON menu_items(menu_id, parent_id, position);

-- Extensions
CREATE TABLE extensions (
  kind TEXT NOT NULL CHECK (kind IN ('plugin','theme')),
  id TEXT NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('bundled','installed')),
  version TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'inactive' CHECK (status IN ('inactive','active','error')),
  error TEXT, error_at INTEGER,
  loading INTEGER NOT NULL DEFAULT 0,
  sha256 TEXT, installed_at INTEGER, activated_at INTEGER,
  PRIMARY KEY (kind, id)) WITHOUT ROWID;
CREATE TABLE plugin_migrations (
  plugin_id TEXT NOT NULL, version INTEGER NOT NULL, name TEXT NOT NULL,
  sha256 TEXT NOT NULL, applied_at INTEGER NOT NULL,
  PRIMARY KEY (plugin_id, version)) WITHOUT ROWID;
CREATE TABLE plugin_kv (
  plugin_id TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL,
  expires_at INTEGER, updated_at INTEGER NOT NULL,
  PRIMARY KEY (plugin_id, key)) WITHOUT ROWID;
CREATE TABLE plugin_records (
  id INTEGER PRIMARY KEY,
  plugin_id TEXT NOT NULL, collection TEXT NOT NULL,
  data TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX plugin_records_coll ON plugin_records(plugin_id, collection, created_at);
CREATE TABLE plugin_errors (
  id INTEGER PRIMARY KEY, plugin_id TEXT NOT NULL, hook TEXT,
  message TEXT NOT NULL, stack TEXT, at INTEGER NOT NULL);
CREATE INDEX plugin_errors_plugin ON plugin_errors(plugin_id, at DESC);
CREATE TABLE tasks (
  owner TEXT NOT NULL,
  name TEXT NOT NULL,
  schedule TEXT NOT NULL,
  next_run_at INTEGER NOT NULL,
  running_since INTEGER, last_run_at INTEGER,
  last_status TEXT CHECK (last_status IN ('ok','error','timeout')), last_error TEXT,
  PRIMARY KEY (owner, name)) WITHOUT ROWID;
CREATE TABLE jobs (
  id INTEGER PRIMARY KEY,
  owner TEXT NOT NULL, kind TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','done','failed','cancelled')),
  progress INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0,
  message TEXT NOT NULL DEFAULT '',
  payload TEXT NOT NULL DEFAULT '{}', result TEXT, log TEXT NOT NULL DEFAULT '[]',
  cancel_requested INTEGER NOT NULL DEFAULT 0,
  run_after INTEGER,
  lane TEXT NOT NULL DEFAULT 'default',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL, started_at INTEGER, finished_at INTEGER);
CREATE INDEX jobs_status ON jobs(status, created_at);
CREATE INDEX jobs_due ON jobs(lane, status, run_after);

-- Privacy (13.12)
CREATE TABLE privacy_requests (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE,
  kind TEXT NOT NULL CHECK (kind IN ('export','erase')),
  status TEXT NOT NULL CHECK (status IN ('pending','confirmed','running','done','failed','expired')),
  confirm_hash BLOB, confirm_expires_at INTEGER, confirmed_at INTEGER,
  skipped_confirmation INTEGER NOT NULL DEFAULT 0,
  requested_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  lang TEXT NOT NULL,
  file TEXT,
  download_hash BLOB, download_expires_at INTEGER,
  result TEXT,
  error TEXT,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, finished_at INTEGER);
CREATE INDEX privacy_requests_email ON privacy_requests(email);
CREATE INDEX privacy_requests_status ON privacy_requests(status, created_at);
CREATE UNIQUE INDEX privacy_requests_open ON privacy_requests(email, kind)
  WHERE status IN ('pending','confirmed','running');
CREATE TABLE consent_log (
  id INTEGER PRIMARY KEY,
  at INTEGER NOT NULL,
  email TEXT COLLATE NOCASE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  source TEXT NOT NULL,
  purpose TEXT NOT NULL, granted INTEGER NOT NULL,
  policy_version INTEGER, lang TEXT NOT NULL);
CREATE INDEX consent_log_email ON consent_log(email);

-- Webhooks (13.13)
CREATE TABLE webhooks (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL, url TEXT NOT NULL,
  secret TEXT NOT NULL,
  events TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE webhook_deliveries (
  id INTEGER PRIMARY KEY,
  webhook_id INTEGER NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
  delivery_id TEXT NOT NULL UNIQUE,
  event TEXT NOT NULL, payload TEXT NOT NULL,
  attempt INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL CHECK (state IN ('pending','ok','retrying','failed')),
  status_code INTEGER, duration_ms INTEGER, error TEXT,
  response_excerpt TEXT,
  next_attempt_at INTEGER,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX webhook_deliveries_hook ON webhook_deliveries(webhook_id, created_at DESC);

-- Search
CREATE VIRTUAL TABLE posts_fts USING fts5(
  title, excerpt, content_text, lang UNINDEXED,
  content='posts', content_rowid='id', tokenize='unicode61 remove_diacritics 0');
CREATE TRIGGER posts_fts_ai AFTER INSERT ON posts BEGIN
  INSERT INTO posts_fts(rowid, title, excerpt, content_text, lang)
    VALUES (new.id, new.title, new.excerpt, new.content_text, new.lang);
END;
CREATE TRIGGER posts_fts_ad AFTER DELETE ON posts BEGIN
  INSERT INTO posts_fts(posts_fts, rowid, title, excerpt, content_text, lang)
    VALUES ('delete', old.id, old.title, old.excerpt, old.content_text, old.lang);
END;
CREATE TRIGGER posts_fts_au AFTER UPDATE OF title, excerpt, content_text, lang ON posts BEGIN
  INSERT INTO posts_fts(posts_fts, rowid, title, excerpt, content_text, lang)
    VALUES ('delete', old.id, old.title, old.excerpt, old.content_text, old.lang);
  INSERT INTO posts_fts(rowid, title, excerpt, content_text, lang)
    VALUES (new.id, new.title, new.excerpt, new.content_text, new.lang);
END;
`;
