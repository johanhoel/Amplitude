# Folio build plan

Folio is a self-hosted CMS for people who know WordPress: posts and pages written in a block editor with inline
rich text and drag and drop, themes, plugins, templates and content in several languages. It runs as one Docker
container on amd64 or a 64-bit Raspberry Pi.

This file is the contract that parallel agents build from. Every name below (a type, table, column, route, hook,
capability, file, folder, environment variable or screenshot) is fixed. When code needs a different name, change
this file in the same pull request and say so in the commit message. Two other documents are written from this
one and must not add contracts of their own: `folio/docs/plugins.md` (one spec per bundled plugin) and
`folio/docs/templates.md` (themes, the 21 page templates and the 6 starter sites).

It merges four plans (editor-first, WordPress parity, ops and security, templates/plugins/languages) and the
user's two addenda. The first brought 23 bundled plugins in the end (the 20 from the WordPress research,
machine-translate, and from the second addendum activity-log and ai-assistant), five themes, 20 page templates (21
with the privacy-policy template added for the privacy tools), 6 starter sites, the admin UI in five languages and
multilingual content. The second brought 16 more v1 items: WCAG 2.2 AA accessibility, account recovery and invites
with a `folio` CLI, post locks with a 20 s heartbeat, side-by-side revision compare, privacy tools (export and
erase by email), one-click updates through a host helper, WordPress (WXR) import, HTTPS behind a reverse proxy,
focal points with crop and rotate, click-to-load embeds, trash auto-empty with bulk actions on every list,
application passwords and outgoing webhooks, a site health page, the activity-log and ai-assistant plugins, a
command palette and an admin dark mode. Section 0 lists every place where the plans disagreed and which one won.

Contents

- 0. Decisions where the plans disagreed
- 1. Research
- 2. Scope
- 3. Folder layout, packages and who owns what
- 4. Block model and rendering
- 5. Database
- 6. Roles and capabilities
- 7. REST API
- 8. Public site, URLs and themes
- 9. Plugins
- 10. Templates, patterns, template parts and starter sites
- 11. Languages
- 12. Editor architecture
- 13. Admin screens, install, dashboard, media, comments, feeds and search
- 14. Security model
- 15. Build, Docker, environment and logging
- 16. Testing and CI
- 17. Screenshots
- 18. Phased delivery
- 19. Risks
- 20. Roadmap

## 0. Decisions where the plans disagreed

| # | Topic | Decision | Why |
|---|---|---|---|
| D1 | Shared package | `@folio/shared` with subpath exports (`@folio/shared/blocks`, `/render`, `/fields`, ...), not `@folio/blocks` | It also holds capabilities, field schemas, i18n and template code; one subpath per folder keeps parallel agents apart |
| D2 | API prefix | `/api/v1` | Plugins and outside scripts can pin a version |
| D3 | Block type names | `core/<name>` for core, `<plugin-id>/<name>` for plugins | 23 bundled plugins and any installed ones register blocks; a namespace prevents clashes |
| D4 | Rich text storage | ProseMirror JSON limited by zod, not sanitized HTML strings | The renderer escapes every character, so stored text cannot carry markup; sanitize-html stays for html blocks, snippets, pasted and machine-translated HTML |
| D5 | Safe HTML type | `SafeHtml` is a class instance with a symbol brand, checked at run time | Installed plugins are plain JS; a plain string they return is escaped, so a bug shows as visible tags, not XSS |
| D6 | Post statuses | `auto-draft, draft, pending, scheduled, published, private, trash` | Readable in API and UI; auto-draft gives a new post an id before the first save, so uploads can attach to it |
| D7 | Timestamps | INTEGER Unix milliseconds, UTC, columns end in `_at` | One type, cheap comparisons, no parsing; the site timezone applies only on display |
| D8 | Hook names | Dotted names (`post.saved`, `site.head`), not WordPress names | Folio cannot run WordPress plugins, so WordPress names would promise compatibility it does not have; dotted names group by area and type-check in `FilterMap` |
| D9 | Capabilities | WordPress capability names and meta-capability rules | Fine-grained, documented, and they can express "an author edits their own published post"; the ops plan's seven coarse capabilities cannot |
| D10 | `unfiltered_html` | Administrators only | Site and admin share one origin, so an editor's script would be an administrator takeover |
| D11 | html block without `unfiltered_html` | Sanitized on save (WordPress behavior), not refused with 403; an unchanged block keeps its stored content | Editors can still paste simple markup, and an editor saving a page that holds an administrator's script block does not strip it |
| D12 | Unknown block types | Kept as opaque JSON, rendered as nothing, shown as a placeholder in the editor; no `core/missing` type is stored | Deactivating a plugin must not delete content |
| D13 | Nesting depth | 8 levels, 2,000 blocks, 2 MB of JSON per document | Plugin containers (tabs, accordion) add two levels on top of section, columns, column and group |
| D14 | Where templates live | Synced patterns and template parts are `posts` rows; starting-point templates and unsynced patterns are `templates` rows; built-ins stay in files | What is edited and translated over time gets revisions, locks and translation groups from core |
| D15 | Widget areas | Dropped; header, footer and sidebar are template parts | One concept instead of two |
| D16 | Install wizard | Server-rendered `/install`, guarded by a setup code from the log and `/data/setup-code.txt` | Works before the admin bundle loads, and closes the race where the first visitor owns a fresh site |
| D17 | Sessions and passwords | Cookie `folio_sid` (`__Host-folio_sid` on HTTPS), CSRF header `X-Folio-CSRF`, scrypt N=32768 r=8 p=1 with `maxmem` 64 MiB. When `FOLIO_PUBLIC_URL` (or the locked `site_url`) is `https`, the cookie is always `__Host-folio_sid` with `Secure`, whatever the request looks like, and admin and login traffic that arrives over plain http gets a 308 to the public URL (14.3) | The ops plan's values; about 200 ms per login on a Pi 4. Behind a reverse proxy the request alone cannot be trusted to say it was https |
| D18 | Autosave timing | Server 5 s after the last change and at most every 30 s while typing; localStorage copy every 1 s | The local copy covers a crash; fewer server writes spare Pi SD cards |
| D19 | Image sizes | `thumbnail` 300x300 crop, `medium` 768w, `large` 1280w, `xlarge` 1920w, `full` capped at 2560 px; same format as the original | Sizes fit current layouts; WebP and AVIF variants are the image-optimizer plugin's job, as the addendum says |
| D20 | Upload file names | `uploads/YYYY/MM/<ascii-slug-of-name>-<6 random [a-z0-9]>.<ext>` | Readable image URLs, no clashes, nothing to traverse or guess |
| D21 | Comment bodies | Plain text, rendered as paragraphs with auto-linked URLs (`rel="nofollow ugc"`) | No HTML parsing of visitor input at all |
| D22 | Content Security Policy | `'self'` plus sha256 hashes of inline scripts; no nonces; `style-src-attr 'unsafe-inline'` | Hashes survive the full-page cache, nonces would need rewriting on every hit; block markup sets custom properties from enums in `style` attributes |
| D23 | Plugin and theme uploads | Zip upload and delete only with `FOLIO_ALLOW_FILE_MODS=1` (off by default) | One origin means a stolen admin session would become code execution on the host; copying a folder into `/data/plugins` always works |
| D24 | Backups | Core keeps pre-migration snapshots and a CLI backup and restore; schedules, downloads, web restore and site migration are the backup plugin, which the install wizard activates by default | Upgrades stay safe with every plugin off, and the user asked for a backup plugin |
| D25 | Restore from the web | Allowed in the backup plugin, behind password confirmation, applied by a restart | The addendum asks for it; only administrators can reach it, and they already control the site |
| D26 | WXR import, WXR export, site export | WXR import is v1 (dry run, block conversion, media download, authors as users without passwords, old permalinks handed to the redirects plugin; 13.16). WXR export is roadmap. A Folio site export zip (`folio-export` v1, from the CLI `export` and Tools > Export) is v1; importing one is roadmap | The second addendum asks for a way off WordPress; the site export gives owners their content as JSON with every plugin off. The backup plugin still moves whole sites |
| D27 | Mail | Core mail service with no transport; the smtp plugin registers one | Forms, newsletter and password reset need one API |
| D28 | Date formats | Intl presets (`long`, `medium`, `short`, `iso`), not PHP tokens | Dates come out right in five languages; PHP tokens only help WXR import |
| D29 | Default permalink | `/%year%/%monthnum%/%postname%/` | Post slugs cannot collide with page slugs by default |
| D30 | Docker base and arm64 | `node:22-trixie-slim`; arm64 built and smoke-tested on native `ubuntu-24.04-arm` runners | Bookworm is past regular security support; QEMU is slow and hides nothing |
| D31 | Compose file name | `docker-compose.yml` and `docker-compose.staging.yml` | Matches CamWatch |
| D32 | Unit test runner | vitest everywhere (shared, server, admin stores, plugins) | One runner for TypeScript without a build step, with workspace projects |
| D33 | Search tokenizer | FTS5 `unicode61 remove_diacritics 0` | å, ä, ö, æ and ø are letters of their own in the Nordic languages |
| D34 | Terms in several languages | One term with per-language names and slugs (`term_translations`) | Editors assign "News" once; linked copies double every list |
| D35 | Menus in several languages | One menu per language, linked by translation group; items point at post translation groups | A copied menu already links to the translated pages |
| D36 | Block markup and themes | Themes ship CSS, nunjucks views and part defaults; they never override block markup | The editor canvas and the site render the same HTML |
| D37 | Customizer | Theme settings come from a schema in `theme.json`, edited on a Customize screen with a live preview; "Additional CSS" is the code-snippets plugin | One settings mechanism for every theme; CSS needs `unfiltered_html` anyway |
| D38 | Plugin module shape | Named exports `activate(api)` and `deactivate()`; bundled plugins are TypeScript workspace packages, installed plugins plain ESM | Types for the 23 bundled plugins, no build step for third parties |
| D39 | Plugin settings | Declared in `plugin.json`, not by a call | The settings form works before activation (enter the DeepL key, then activate) |
| D40 | Plugin tables | Plugins own prefixed tables with their own migrations in v1 (the fourth plan deferred this) | Analytics, redirects, forms, newsletter, mail log and backups need indexed tables |
| D41 | Declarative admin pages | v1 has list tables, edit forms, repeater and grid fields, action buttons, jobs with progress and chart widgets (the fourth plan had only a table) | The 23 bundled plugins need them, and a plugin admin page then needs no client build |
| D42 | Social profile links | Core block `core/social-links`; the share plugin only adds share buttons | Starter-site footers show social links with every plugin off |
| D43 | Example plugins | `toc` and `forms` replace `reading-time` and `contact-form` | The addendum's catalog supersedes the fourth plan's examples |
| D44 | Login screen | Part of the admin SPA at `/admin/login`; `/login` redirects there | One implementation of login, the 2FA challenge and password reset |
| D45 | List responses | `{items, total, page, perPage}` in the body | Plugin list views and the admin read one shape |
| D46 | Post routes | One collection `/api/v1/posts?type=` for every post type | Custom post types need no new routes |
| D47 | Revisions and autosaves | Revisions keep the last 50 plus every publish; autosaves live in their own table, one row per post and user | Autosaves overwrite; revisions stay append-only |
| D48 | Concurrency | `posts.version` with `If-Match` (409 on a stale save) plus a courtesy lock with a 20 s heartbeat and a 60 s expiry (three missed beats); the editor sends the heartbeat every 20 s while the post is open, also in a hidden tab | The lock tells people; the version check prevents lost updates. The second addendum asks for 20 s, and 60 s frees a closed tab's lock within a minute |
| D49 | Rendered HTML cache in `posts` | None; `content_text` only | Plugins filter rendering per request; the cache plugin caches whole pages |
| D50 | Comment spam | Honeypot, signed time token and flood limit in core; scoring, blocklists and stats in the antispam plugin | Comments are safe with plugins off; the plugin adds judgment |
| D51 | Admin login rate limits | Core: 10 failures per IP per 15 min, 5 per login with backoff capped at 15 min; the security plugin can tighten them | The ops plan's limits; a lockout cannot keep the owner out for long |
| D52 | Icons | Admin: a curated Lucide subset (ISC) behind fixed `IconKey` names; public icons (social, icon list) as SVG strings in `@folio/shared/icons` (Lucide, and Simple Icons CC0 for brands) | Plugins name icons without shipping a client build |
| D53 | Admin data layer | `react-router` 7, `@tanstack/react-query` 5, CSS Modules | Common, small, and agents do not invent a router or cache each |
| D54 | Where the image comes from | Compose names `ghcr.io/johanhoel/folio:main` built by CI and keeps `build: .`; the installer pulls and builds only if the pull fails | A Pi needs about 10 minutes to build the admin, a pull takes one |
| D55 | Editor canvas | A `.fo-content` element in the admin page, not an iframe; device widths through container queries | dnd-kit, focus and TipTap work in one document; container queries already give phone layouts |
| D56 | Rich text editors in the canvas | One live TipTap editor at a time; other fields render static with the server's `renderInline` | 250 TipTap instances cost memory and start-up time on the hardware Folio targets |
| D57 | Absolute URLs | Option `site_url` recorded by the install wizard, overridden by `FOLIO_PUBLIC_URL` | Mail links and feeds never trust the `Host` header, and no setting is needed for a LAN install |
| D58 | Browser-language redirect | Off by default; when on, only the bare `/` with a 302 | Crawlers, shared links and caches all break on a header-dependent home page |
| D59 | Accessibility target | WCAG 2.2 AA for the five themes, the admin and the editor (keyboard drag and drop with live announcements, 12.7) and the public output of the bundled plugins, checked by axe-core in CI on every theme view, the main admin screens and a page of every plugin block (13.11, 16.3, templates.md 2.5, plugins.md Conventions) | The European Accessibility Act has applied since June 2025, and the Web Accessibility Directive covers public bodies |
| D60 | Updates | Settings > Updates asks a host helper (systemd path unit) to back up, pull, restart and roll back; the container never gets the Docker socket. The request file is `/data/update/request.json`, on a bind mount `./update:/data/update`, and the "latest release" is the `version` in `folio/package.json` on main (13.15, 15.8) | Same pattern as CamWatch and Home Deck; root on the host stays outside the container. A host path unit cannot watch a file inside the named volume, and Folio publishes no GitHub releases |
| D61 | Headless access | Application passwords (HTTP Basic, `/api/v1` only) and outgoing webhooks are core | Static site builders and automation need both; they share auth and job code with core |
| D62 | Activity log | Bundled plugin `activity-log`; core fires hooks and keeps `api.audit.log` as an emitter (`audit.logged` plus a JSON log line) | Not every site wants a log; a plugin can be purged |
| D63 | Embeds on the site | Always a click-to-load placeholder; no request to the provider before the click; no setting turns it off | No cookies or IP leaks to YouTube, Vimeo, Spotify or map providers without an action by the visitor |
| D64 | Privacy requests | Core registry with exporters and erasers per owner, by email, confirmed by the data subject. `api.privacy.registerExporter` and `registerEraser` are canonical; the filters `privacy.exporters` and `privacy.erasers` run over the registered lists. Core owns a `consent_log` table, written through `api.consent.record`, for consents tied to a person | GDPR articles 15 and 17; plugins own their own data. The cookie-consent log is anonymous, so core needs its own log for the consents it is asked to export |
| D65 | AI | Optional bundled plugin `ai-assistant` on core text actions; output is a suggestion only; the key stays on the server. The addendum's `GET /api/plugins/ai-assistant/stream/:jobId` is the core stream `GET /api/v1/editor/text-actions/jobs/:jobId/stream` (12.15); the plugin adds no stream route of its own | No outside requests unless the owner adds a key; nothing changes until the editor accepts |
| D66 | Word diff for revision compare | `diff ^9` (jsdiff, no dependencies, types bundled) in `@folio/shared`, used by `diffDocs` | Writing a word diff by hand is easy to get wrong; the server and the editor share one implementation |
| D67 | Delayed and parallel jobs | `jobs.run_after` plus a `lane` column; the `default` lane runs one job at a time and the `webhooks` lane up to 4 | Webhook retries need delays up to 24 h, and a delivery must not wait behind a starter import |
| D68 | Ctrl/Cmd+K | Opens the command palette everywhere except inside a focused rich-text field, where it keeps opening the link popover; Ctrl+Shift+K and a top-bar button open the palette from anywhere | Writers expect Ctrl+K for links, and the palette needs a reachable shortcut too |
| D69 | Text action types | `fields?: FieldDef[]` with `type FieldDef = FieldSchema & { name: string }` exported from `@folio/shared/fields`; the run result and the SSE `done` event carry an optional `notice?: string` (a key) next to `text`; the run input also carries `userId: number`, the id of the person running the action, which core sets from the job and the client cannot send | Keeps the contract's names while reusing 9.5; the AI plugin needs a way to say a suggestion was cut short, and a per-user rate limit needs to know who asked |
| D70 | Accounts without a password | `users.password_hash` is nullable; NULL means an invite still pending or an author created by WXR import, and login refuses it | Invites and imported authors must not get a password nobody chose |
| D71 | Health routes | `/healthz` stays the cheap liveness check (Docker, the installer and the update helper use it); addendum2's "/api/health" means `/healthz`. Tools > Site health reads `GET /api/v1/site-health` | No second liveness route to keep in step |

## 1. Research

The addendum's research was done in December 2026. wordpress.org itself could not be fetched from the build
session (the network allowlist blocks it), so the install tiers come from trackers that copy the wordpress.org
figures. Counts are wordpress.org buckets ("5+ million"), not exact numbers.

Plugins by active installs:

| Tier | Plugins |
|---|---|
| 10M+ | Elementor, Yoast SEO, Contact Form 7 |
| 7-8M+ | Classic Editor, LiteSpeed Cache, WooCommerce |
| 5M+ | Akismet, WPForms, Wordfence Security, All-in-One WP Migration, Site Kit by Google |
| 4M+ | UpdraftPlus, WP Mail SMTP, Rank Math SEO |
| 3M+ | Really Simple Security, WPCode |
| 2M+ | Advanced Custom Fields, Redirection |
| Top tier, no figure found | Jetpack, Smush, Yoast Duplicate Post, Limit Login Attempts Reloaded, CookieYes/Complianz, MonsterInsights, Custom Post Type UI, TablePress, Easy Table of Contents, Mailchimp for WordPress/MailPoet, AddToAny, Coming Soon by SeedProd, Polylang/Loco Translate/TranslatePress, Spectra/Kadence Blocks/Essential Addons |

Themes: Twenty Twenty-Five (the bundled default) leads, then Hello Elementor and Astra (1M+), GeneratePress and
Kadence (500K+), Blocksy (300K+). Divi is the most used premium theme. The popular free themes are light
multipurpose bases sold through starter-template libraries (full starter sites for a business, agency,
restaurant, blog, portfolio).

Sources:

- https://wp.md/plugins (tracker, read 2026-12-14)
- https://isabelcastillo.com/plugins-active-installs
- https://wedevs.com (most popular plugins 2026)
- https://en-gb.wordpress.org/plugins/browse/popular/ (search-result snippet only; the page could not be fetched)
- https://wp.md/blog/state-of-wordpress-themes-2026
- https://theplusaddons.com (best WordPress themes)
- https://outstandingthemes.com (popular themes data study)

What follows from it:

- Core covers what WordPress sites get from Elementor, Classic Editor and Gutenberg (the block editor),
  Polylang, WPML, Loco Translate and TranslatePress (languages), and Yoast Duplicate Post (a Duplicate row action).
- The 23 bundled plugins cover the other popular slots (section 9.12): the 20 from this research, machine-translate,
  activity-log (the WP Activity Log and Simple History slot) and ai-assistant (the AI Engine and Jetpack AI slot).
  WooCommerce and the Jetpack bundle are out of scope for v1.
- Folio ships original code, names and designs. A plugin covers what a site gets from the popular plugin in its
  slot; it copies no name, branding, UI or code.

## 2. Scope

v1 is what this plan builds. "Later" items are on the roadmap (section 20) and must not be started in v1 pull
requests, but v1 code must not block them (for example, CSS uses logical properties so RTL can come later).

### 2.1 Install and accounts

| Feature | v1 | Later |
|---|---|---|
| Install wizard at `/install`: setup code, wizard language, site title, default content language, admin account, search engine visibility, starting point (blank or one of 6 starter sites), "Turn on daily backups" (activates the backup plugin), "Load demo posts" | v1 | |
| Login, logout, sessions in SQLite, CSRF, login throttling, password reset by admin link, CLI `reset-password`, and by email when a mail transport is active | v1 | |
| Two-factor login challenge hook in core (TOTP itself is the security plugin) | v1 | |
| Five roles (subscriber, contributor, author, editor, administrator), WordPress capability names, meta capabilities, plugin-declared capabilities | v1 | Custom roles, a role editor |
| Users screens: list, add, edit, profile, admin language per user, "log out everywhere", reset link | v1 | |
| Password reset by email: time-limited, single-use link (the form takes a login or an email address) | v1 | |
| Invite by email; the person sets their own password | v1 | |
| `folio` CLI in the container (13.9) | v1 | |
| Public registration when `users_can_register` is on | v1 | |
| Activity log: bundled plugin `activity-log` | v1 | |

### 2.2 Content

| Feature | v1 | Later |
|---|---|---|
| Post type registry with `post`, `page`, `pattern` (synced), `part` (template part); plugins register more | v1 | |
| Posts and pages: statuses, scheduling, sticky posts, password protection, private, trash with restore, page parents and order, excerpts, featured image, layouts, discussion on/off | v1 | Post formats |
| Trash emptied after a set number of days (Settings > Writing, default 30, also for media); bulk actions on every list (13.4) | v1 | |
| Duplicate row action | v1 | |
| Revisions with block-level diff and restore; side-by-side compare of any two revisions with a word diff; autosave per user; local browser backup; edit locks with a 20 s heartbeat and take-over; optimistic concurrency with `If-Match` | v1 | Real-time co-editing (2.3) |
| Categories (hierarchical) and tags; per-language term names | v1 | |
| Custom post types and taxonomies from plugins (content-types plugin gives a UI) | v1 | |
| Post meta registered by plugins and edited in editor document panels | v1 | |
| Inline dynamic tokens (`core/year`, `core/site-title`, `core/date`) | v1 | |
| Preview through the real theme with expiring tokens | v1 | |
| WordPress (WXR) import: dry run, block conversion, media download, authors as users without passwords, old permalinks handed to the redirects plugin (13.16) | v1 | WXR export |
| Folio site export zip (`folio export` and Tools > Export: JSON content plus uploads) | v1 | Importing a Folio export |

### 2.3 Block editor

| Feature | v1 | Later |
|---|---|---|
| Inline WYSIWYG rich text (TipTap 3): bold, italic, underline, strike, inline code, subscript, superscript, links (with nofollow/sponsored), markdown input rules, paste from Docs or Word | v1 | Text color marks, footnotes |
| Drag and drop with dnd-kit: reorder, nest into containers and columns, drag from the block library, drag patterns, drag media tiles, drop OS files, multi-select drag, keyboard drag, auto-scroll, list view with its own drag | v1 | |
| Nested layouts: section, group (stack, row, grid), columns 2-4 with ratio presets, cover | v1 | Columns inside columns |
| Block toolbar, inspector (color, spacing, width, font size, alignment, anchor, CSS class, hide on device), document panel | v1 | |
| Undo and redo (one stack, typing coalesced per second) | v1 | |
| Slash inserter, block library with search, "+" appenders, hover inserter | v1 | |
| Responsive preview (desktop 100%, tablet 820 px, mobile 390 px) through container queries | v1 | |
| Plugin blocks with schema-built inspectors and a server-rendered preview | v1 | Client-side plugin block editors |
| Language bar, side-by-side source column, out-of-date notice | v1 | |
| Real-time co-editing | | Later |

### 2.4 Templates

| Feature | v1 | Later |
|---|---|---|
| "Choose a starting point" gallery for new pages and posts (21 built-in page templates plus theme, plugin and user templates) | v1 | |
| Save as template; edit, duplicate, delete, export and import templates as JSON | v1 | Media inside a zip export |
| Unsynced patterns and synced patterns (`core/pattern-ref`), Detach, usage count | v1 | Overrides inside synced patterns |
| Template parts (header, footer, sidebar and theme-defined areas) per theme and language, edited in the same drag-and-drop editor | v1 | |
| Theme layouts per page (Layout select in the document panel) | v1 | Single and archive layouts built from blocks |
| 6 starter sites, imported in one click without overwriting anything | v1 | |

### 2.5 Appearance

| Feature | v1 | Later |
|---|---|---|
| Themes with parent and child inheritance: `base` (parent) and `journal`, `studio`, `harbor`, `fjord` (children) | v1 | Grandchild themes |
| Template hierarchy (WordPress order), nunjucks views with autoescape | v1 | |
| Customize screen with live preview (site identity, colors, typography, widths, header layout, homepage) | v1 | |
| Menus per language with a drag-and-drop tree builder and theme locations | v1 | Mega menus |
| Theme install from a zip (with `FOLIO_ALLOW_FILE_MODS=1`), activate, delete | v1 | Theme directory |

### 2.6 Plugins

| Feature | v1 | Later |
|---|---|---|
| Plugin loader with manifests, activation, crash marker, safe mode, error reporting, hook bus | v1 | Out-of-process plugins, signed updates, a directory |
| Plugin API (section 9): hooks, blocks, routes, middleware, assets, settings, storage, own tables with migrations, jobs, cron, mail, auth challenges, spam verdicts, translation providers, declarative admin pages and resources, admin commands, editor text actions, privacy exporters and erasers, webhook events, document panels, meta fields, post types, taxonomies, tokens | v1 | |
| 23 bundled plugins (the 20 from the research in section 1, machine-translate, activity-log and ai-assistant), all inactive until activated (backup is activated by the install wizard when its box stays ticked) | v1 | |
| Zip install (with `FOLIO_ALLOW_FILE_MODS=1`) | v1 | |

### 2.7 Languages

| Feature | v1 | Later |
|---|---|---|
| Admin UI in en, sv, nb, da, fi through `t()`; more admin languages added on the Translations screen | v1 | RTL admin |
| Translations screen for UI strings of admin, site, templates, themes and plugins, with export and import | v1 | PO and XLIFF |
| Multilingual content: languages table, translation groups, Add translation (copy or machine pre-fill), side-by-side source column, out-of-date tracking, language-prefixed URLs, hreflang, `core/language-switcher`, per-language menus, parts, feeds, sitemaps and search | v1 | A domain per language, translated archive bases (`/sv/kategori/`), translation memory, per-language permissions |

### 2.8 Media

| Feature | v1 | Later |
|---|---|---|
| Upload (drag onto the library or the canvas), magic-byte sniffing, EXIF orientation applied and metadata stripped, image sizes with sharp, `srcset` | v1 | |
| Library grid and list, filters by type and month, details modal (alt, caption, title, description), "Used in N posts", bulk trash, restore, delete and attach | v1 | Folders |
| Focal point per image; crop, rotate and flip in the media library; restore original | v1 | Filters and color edits |
| Video, audio and file blocks for uploaded files | v1 | Transcoding |

### 2.9 Comments

| Feature | v1 | Later |
|---|---|---|
| Public no-JS comment form, threading, moderation queue (pending, approved, spam, trash), first-time moderation, hold and block word lists, flood control, IP retention, initials avatars | v1 | Pingbacks, trackbacks, Gravatar (never: outside calls) |

### 2.10 Site and SEO basics

| Feature | v1 | Later |
|---|---|---|
| RSS 2.0 feeds per language (site, comments, category, tag, author, search) | v1 | Atom |
| `sitemap.xml` index per language with `xhtml:link` alternates; virtual `robots.txt` | v1 | |
| Full-text search with FTS5 per language | v1 | |
| Settings: General, Writing, Reading, Discussion, Media, Permalinks, Privacy, Languages | v1 | |
| Dashboard: welcome panel, At a glance, Activity, Quick draft, Site health, plugin widgets, drag to arrange | v1 | |
| REST API for everything the admin does | v1 | |
| Application passwords for outside clients (HTTP Basic on `/api/v1` only) and outgoing webhooks with signed payloads and retries (13.13, 13.14, 14.11) | v1 | |
| Privacy tools: export and erase personal data by email, confirmed by the data subject; a starter privacy policy page in five languages (13.12) | v1 | |
| Embeds (video, audio, maps) as click-to-load placeholders on the site; no request to the provider before the visitor clicks | v1 | |

### 2.11 Operations

| Feature | v1 | Later |
|---|---|---|
| One Docker image for amd64 and arm64, compose with a data volume, port 8070, staging compose on 8071 | v1 | |
| Migrations with checksums, pre-migration snapshot, refusal to start on a newer schema | v1 | |
| `/healthz`, JSON logs, audit events through `api.audit.log`, graceful shutdown | v1 | |
| Tools > Site health: pass, warn and fail checks with a fix line each, an Info tab and a copyable report (13.9) | v1 | |
| CLI `folio`: `setup-code`, `user create`, `user set-role`, `invite`, `reset-password`, `cache clear`, `safe-mode on\|off`, `export`, `import-wxr`, `backup`, `restore`, `migrate --status`, `plugins list`, `plugins deactivate` | v1 | |
| Settings > Updates: version check, Update now through the host helper, rollback on a failed health check; manual commands without the helper (13.15, 15.8) | v1 | |
| HTTPS behind a reverse proxy: Secure cookies and a 308 to the public URL when it is https, `FOLIO_TRUST_PROXY` with a CIDR list, a Caddy example (15.3) | v1 | |
| `installers/linux/setup.sh folio` | v1 | |
| Multisite, a shop, memberships and paywalls, email newsletters with campaigns, XML-RPC | | Later |

### 2.12 Admin experience and accessibility

| Feature | v1 | Later |
|---|---|---|
| WCAG 2.2 AA for the five themes, the admin and the editor; axe-core in CI on every theme view and the main admin screens (13.11, 16.3) | v1 | |
| Keyboard drag and drop in the editor with screen-reader announcements, a single-pointer alternative for every drag, 24x24 px targets, alt text prompts | v1 | |
| Command palette (Ctrl/Cmd+K): screens, commands and search across posts, pages, media and users (13.17) | v1 | |
| Admin dark mode (system, light or dark per user); the editor canvas keeps the theme colors (13.17) | v1 | Dark schemes for themes |
| Editor text actions: an Assist menu on selections, blocks, the title, the excerpt, fields and media alt text, with a suggestion the editor accepts or discards (12.15) | v1 | |
| AI assistant: bundled plugin `ai-assistant` that registers text actions and a translation provider on the Claude API, off until a key is added | v1 | Chat, image generation, automatic changes |

## 3. Folder layout, packages and who owns what

### 3.1 The tree

```
folio/
  package.json              private, "type":"module", workspaces ["packages/*", "plugins/*"],
                            engines.node ">=22 <23", devDependency typescript "~5.9.3"
  package-lock.json         one lockfile, regenerated so it records every platform's optional packages
  tsconfig.base.json        strict, target ES2023, module and moduleResolution NodeNext, composite
  tsconfig.json             project references to every package and plugin
  vitest.config.ts          test.projects: packages/shared, packages/plugin-api, packages/server, packages/admin, plugins/*
  playwright.config.ts      @playwright/test 1.63.0 (exact); no webServer: the worker fixture in
                            e2e/helpers/server.ts starts one e2e-server.mjs per worker on port 0 (16.3)
  Dockerfile  .dockerignore  docker-compose.yml  docker-compose.staging.yml  .env.example
  README.md  CHANGELOG.md  AGENTS.md  THIRD_PARTY.md (licenses and attribution of files shipped from elsewhere)
  docs/
    PLAN.md                 this file
    plugins.md              one spec per bundled plugin (written from this file)
    templates.md            themes, page templates, starter sites (written from this file)
    screenshots/*.jpg
  packages/
    shared/                 @folio/shared: no node:* imports, no DOM; runs in Node, browser and plugins
      src/schema/           Block, FolioDoc, ids, tree ops (normalize, denormalize, walk, cloneWithNewIds),
                            validate (parseDocument, validateTree), limits, migrate, diff.ts (diffDocs and
                            BlockDiff, word diff through jsdiff), text-to-blocks.ts (textToBlocks for Assist)
      src/richtext/         Mark, Inline, Paragraphs, ListJSON zod schemas, renderInline, inlineToHtml,
                            textOf (plain text), segment markers for machine translation
      src/render/           SafeHtml, html``, escapeHtml, escapeAttr, safeUrl, classes, styleVars,
                            RenderContext types, renderDocument, renderBlockStatic
      src/registry/         BlockDef, BlockRegistry, canInsert, supports -> attrs, translatable paths
      src/blocks/           one file per core block: <name>.ts (attrs schema, defaults, render, transforms)
      src/fields/           FieldSchema types, FieldDef alias, fieldsToZod, defaultsOf, field value helpers
      src/caps/             roles, capability table, can(), mapMetaCap()
      src/i18n/             createTranslator, plural rules, interpolation, formatDate, formatNumber
      src/lang/             languages.ts (built-in language list), slugify per language, hreflang helpers
      src/templates/        TemplateFile, StarterFile, marker resolver ($t, $media, $link, $fallback)
      src/hooks/            FilterMap and ActionMap types (names and value shapes, no runtime) and the shapes
                            they carry, including the REST shapes of 7.3 (User, Post, PostSummary, PostInput,
                            Term, Media, MediaQuery, Language)
      src/icons/            IconKey list, public SVG strings (social services, icon-list set)
      src/util/             url (checkUrl, isAllowedUrl, cleanUrl, parseInternalLink: the link check of 4.6),
                            csv (RFC 4180 + formula guard), uuid, hash (sha256 via WebCrypto), dates, net
                            (IP and CIDR parsing and matching)
      css/blocks.css        layout CSS for core blocks (grid, columns, spacing vars, container queries)
    plugin-api/             @folio/plugin-api: types for plugin authors, the manifest schema, HttpError and
                            ValidationError, definePlugin(), testing kit
      src/index.ts          PluginApi, PluginManifest, all option and context types (section 9)
      src/testing.ts        createTestApi(), createTestApp() (wrap server internals for plugin tests)
    server/                 @folio/server: Express 5, better-sqlite3, nunjucks, sharp, multer
      src/index.ts app.ts config.ts log.ts cli.ts paths.ts
      src/cli/              one module per CLI command (13.9): setup-code.ts user.ts invite.ts
                            reset-password.ts cache.ts safe-mode.ts export.ts import-wxr.ts backup.ts
                            restore.ts migrate.ts plugins.ts; cli.ts only parses argv and dispatches
      src/db/               open.ts (pragmas), migrate.ts, migrations/0001_init.ts, checksums.json, schema.sql
      src/auth/             passwords.ts common-passwords.txt (14.3) sessions.ts csrf.ts throttle.ts challenges.ts
                            setup-code.ts reset.ts (reset and invite tokens) invites.ts app-passwords.ts (14.11)
                            basic.ts (7.1)
      src/security/         headers.ts csp.ts paths.ts (within()), sniff.ts, ratelimit.ts, sanitize.ts
      src/api/              index.ts (mounts every module) + one module per area: posts.ts, revisions.ts,
                            terms.ts, media.ts, comments.ts, users.ts, menus.ts, settings.ts, themes.ts,
                            customize.ts, parts.ts, templates.ts, starters.ts, plugins.ts, ext.ts, jobs.ts,
                            languages.ts, i18n.ts, translations.ts, dashboard.ts, health.ts, blocks.ts,
                            search.ts, embed.ts, auth.ts, install.ts, privacy.ts, webhooks.ts, updates.ts,
                            import.ts (WXR import and site export), editor-actions.ts, commands.ts
                            (each exports register(router, deps), 3.5)
      src/runtime/          hooks.ts (filter and action bus) tasks.ts (scheduled tasks) jobs.ts (job runner)
                            mail.ts (transport registry and core mails); core uses them from phase 0
      src/comments/         create.ts (checks, spam, moderation, notifications) view.ts (CommentsView)
                            spam.ts (the core spam service) tasks.ts (IP purge)
      src/content/          post-types.ts taxonomies.ts save.ts (save pipeline) slugs.ts revisions.ts
                            autosave.ts locks.ts scheduler.ts meta.ts content-text.ts excerpt.ts
      src/media/            upload.ts sizes.ts queue.ts serve.ts usage.ts edit.ts (crop, rotate, flip,
                            restore original) focal.ts (focal point to extract box) remote.ts (importRemote)
      src/privacy/          registry.ts core-exporters.ts core-erasers.ts export-zip.ts export-html.ts
                            requests.ts (confirm and download tokens) public.ts (/_folio/privacy/*)
      src/webhooks/         events.ts (core events and the plugin registry) deliver.ts sign.ts store.ts
      src/updates/          check.ts (package.json on main) request.ts status.ts (reads status.json)
      src/health/           checks.ts (one function per check, 13.9) report.ts (plain-text report)
      src/import/wxr/       parse.ts blocks.ts html.ts map.ts report.ts run.ts (job and runWxrImport) (13.16)
      src/export/           site-export.ts (folio-export v1 zip for the CLI and Tools > Export)
      src/site/             router.ts permalinks.ts query.ts hierarchy.ts render-page.ts head.ts
                            feeds.ts sitemap.ts robots.ts search.ts comments-form.ts preview.ts
      src/themes/           loader.ts (manifest, parent/child merge) engine.ts (nunjucks env) tokens.ts
                            settings.ts parts.ts assets.ts
      src/extensions/       loader.ts installer.ts (zip) api.ts (PluginApi implementation; wraps runtime/)
                            resources.ts admin-pages.ts assets.ts middleware.ts http.ts kv.ts records.ts
                            plugin-db.ts antiforgery.ts consent.ts text-actions.ts (registry and in-memory
                            jobs, 12.15) commands.ts (admin.registerCommand)
      src/i18n/             catalogs.ts (load locales, merge overrides) bundle.ts check-placeholders.ts
      src/multilingual/     resolve-language.ts urls.ts translations.ts content-hash.ts machine.ts
      src/templates/        registry.ts (built-in, theme, plugin) store.ts import-export.ts parts.ts
                            starters.ts patterns.ts
      src/install/          wizard.ts views/*.njk (server-rendered, no admin JS)
      static/               files served under /_folio/ (favicon fallback, install.css, embed.js)
      demo/                 demo.ts (seed for e2e, staging and screenshots)
      test/fixtures/wxr/    WordPress exports: Gutenberg, classic, unknown blocks and shortcodes, malformed,
                            an entity bomb with a DOCTYPE (13.16)
    admin/                  @folio/admin: React 19 + Vite + TipTap 3 + dnd-kit, built to dist/, served at /admin
      src/main.tsx
      src/app/              router, layout, admin menu, notices, api client (CSRF, errors), auth screens,
                            i18n provider (t, formatDate), current user and can(), skip link, LiveRegion,
                            CommandPalette.tsx (13.17), color scheme switch
      src/ui/               design tokens (light and dark sets), Button, Field, Modal, Popover, Tabs, Toast,
                            ListTable, SchemaForm (every FieldSchema type), Chart (SVG line and bar), JobProgress,
                            MediaPicker, PostPicker, icons.ts (IconKey -> Lucide)
      src/screens/          one folder per screen (section 13.1)
      src/editor/           store/ canvas/ dnd/ toolbar/ inspector/ inserter/ list-view/ document/
                            history/ autosave/ translation/ templates/ assist/ (section 12; preview and
                            the device switch live in toolbar/)
      src/blocks/           one edit module per core block: <name>.tsx (Edit, Inspector)
      src/ext/              plugin admin pages renderer, resource views, window.Folio host object
  themes/
    base/ journal/ studio/ harbor/ fjord/        section 8.6
  plugins/
    seo/ forms/ antispam/ cache/ security/ backup/ smtp/ analytics/ code-snippets/ custom-fields/
    redirects/ image-optimizer/ cookie-consent/ extra-blocks/ content-types/ tables/ toc/ share/
    newsletter/ maintenance/ machine-translate/ activity-log/ ai-assistant/          section 9.12
  templates/
    pages/<slug>.json                        the 21 built-in page templates
    pages/thumbnails/<slug>.jpg              640 px wide, made by the screenshots spec
    patterns/<slug>.json                     core patterns (theme-independent)
    starters/<slug>/starter.json             the 6 starter sites
    art/<name>.svg                           abstract art, rasterized by sharp when imported
    art/art.json                             the list gen-art.mjs draws from (name, size, motif, palette, seed)
  locales/
    admin/<area>/<lang>.json                 admin UI strings, one folder per area (3.3)
    site/<lang>.json                         strings any theme needs
    templates/<group>/<lang>.json            built-in templates, patterns and starter-site copy
  docker/
    folio-cli.sh            the /usr/local/bin/folio wrapper (15.2)
  e2e/
    <area>/*.spec.ts  helpers/dnd.ts helpers/api.ts helpers/server.ts  screenshots/<area>.spec.ts
    a11y/themes.spec.ts a11y/admin.spec.ts a11y/keyboard.spec.ts       axe-core and keyboard checks (16.3)
    fixtures/plugins/echo-assist/            a text action that echoes its input, for the Assist specs
    fixtures/update/*.json                   status.json files for settings-updates.spec.ts
    e2e-server.mjs
    server-clock.mjs                         the screenshot server's fixed clock (17.1)
  scripts/                  plain Node 22 ESM (.mjs) or bash, no TS loader; scripts that need shared code
                            import the built @folio/shared, so `npm run check` runs after `npm run build`
    check-templates.mjs check-migrations.mjs check-screenshots.mjs check-plugins.mjs check-docs.mjs
    i18n-check.mjs gen-art.mjs write-version.mjs dev.mjs bump.mjs smoke-image.sh smoke-upgrade.sh
```

Runtime layout in the image: `/app` holds `package.json`, `node_modules`, `packages/*/dist` (plus
`packages/*/package.json`), `packages/shared/css`, `themes`, `plugins` (each with `plugin.json`, `dist`,
`assets`, `admin`, `migrations`, `i18n`, `templates`, `patterns`), `templates`, `locales` and `version.json`.
Everything under `/app` is read-only.

The data volume:

```
/data/
  folio.sqlite folio.sqlite-wal folio.sqlite-shm
  uploads/YYYY/MM/<name>-<rand>.<ext>          originals (re-encoded, metadata removed) and sizes
  uploads/.trash/                              deleted media, purged after 30 days
  backups/pre-migration-<from>-<to>-<ts>.sqlite   last 3 kept by core
  backups/folio-<YYYYMMDD>-<HHMM>.zip          written by the backup plugin
  backups/pre-update-<ts>/                     written by `folio backup` for the update helper, last 3 kept
  themes/<id>/                                 installed themes
  plugins/<id>/  plugins/.staging/  plugins/.trash/
  plugin-data/<id>/                            files a plugin writes (api.files)
  restore-pending/                             staged restore, applied at the next start
  tmp/                                         multer uploads, zip staging
  update/                                      bind mount ./update (15.3): request.json from the admin,
                                               status.json from the host helper (15.8)
  privacy/<id>-<random>.zip                    mode 700 folder, zips mode 600, deleted after 72 h (13.12)
  import/<uploadId>.xml                        WXR uploads, deleted after 24 h (13.16)
  exports/folio-export-<YYYYMMDD-HHMM>.zip     site exports from Tools > Export, deleted after 24 h
  safe-mode                                    present: start with every plugin off (`folio safe-mode on`)
  setup-code.txt                               mode 600, deleted when setup is done
```

### 3.2 Package exports

`@folio/shared/package.json` declares one export per folder, so no agent edits a shared barrel file:

```json
"exports": {
  "./schema": "./dist/schema/index.js",   "./richtext": "./dist/richtext/index.js",
  "./render": "./dist/render/index.js",   "./registry": "./dist/registry/index.js",
  "./blocks": "./dist/blocks/index.js",   "./fields": "./dist/fields/index.js",
  "./caps": "./dist/caps/index.js",       "./i18n": "./dist/i18n/index.js",
  "./lang": "./dist/lang/index.js",       "./templates": "./dist/templates/index.js",
  "./hooks": "./dist/hooks/index.js",     "./icons": "./dist/icons/index.js",
  "./util": "./dist/util/index.js",       "./css/blocks.css": "./css/blocks.css"
}
```

`packages/shared/src/blocks/index.ts` exports `registerCoreBlocks(registry)` and imports every block file; the
phase 0 scaffold writes it with all 31 imports, and each block file starts as a stub that later work fills in.
The same rule holds for `packages/server/src/api/index.ts` and `packages/admin/src/app/routes.tsx`: phase 0
writes the full list of modules and screens as stubs, so later pull requests only edit their own files.

### 3.3 Workstreams and the folders each one writes

Agents get disjoint folders. A workstream may read anything and write only its own folders (plus its own
locale area, e2e folder, screenshot spec and CHANGELOG lines).

| Id | Workstream | Writes |
|---|---|---|
| W0 | Scaffold and release | `folio/` root files, `folio/docker/` (the CLI wrapper), `scripts/` (except the scripts named for W10, W11 and W12), `.github/workflows/folio.yml`, `installers/linux/setup.sh` (folio case), `installers/linux/folio-update/` (the update helper, 15.8), `installers/tests/check.py`, `installers/tests/folio_update_test.py`, `installers/README.md` (Folio section), root `README.md` row, `folio/README.md`, `folio/AGENTS.md`, every stub in 3.2 |
| W1 | Block model | `shared/src/{schema,richtext,render,registry,util}` |
| W2 | Core blocks | `shared/src/blocks/`, `shared/src/icons/`, `shared/css/`, `admin/src/blocks/`, `locales/admin/blocks/` |
| W3 | Server core | `server/src/{index,app,config,log,cli,paths}.ts`, `server/src/{cli,db,auth,security,runtime,privacy,webhooks,updates,health,export}/`, `server/static/embed.js`, `shared/src/caps/`, `server/src/api/{auth,users,settings,health,install,jobs,privacy,webhooks,updates}.ts`, `server/src/install/`, `locales/admin/{install,server}/` |
| W4 | Content | `server/src/content/`, `server/src/import/`, `server/test/fixtures/wxr/`, `server/src/api/{posts,revisions,terms,search,embed,import}.ts`, `admin/src/screens/{Posts,Terms}/`, `locales/admin/content/` |
| W5 | Media | `server/src/media/`, `server/src/api/media.ts`, `admin/src/screens/Media/`, `admin/src/ui/MediaPicker*`, `locales/admin/media/` |
| W6 | Site and themes | `server/src/site/`, `server/src/themes/`, `server/src/api/{themes,customize,menus}.ts`, `themes/`, `locales/site/`, `admin/src/screens/{Themes,Customize,Menus}/`, `locales/admin/appearance/` |
| W7 | Comments and dashboard | `server/src/comments/`, `server/src/api/{comments,dashboard}.ts`, `admin/src/screens/{Comments,Dashboard}/`, `locales/admin/{comments,dashboard}/` |
| W8 | Admin shell and UI kit | `admin/src/{main.tsx,app,ui,ext}/`, `admin/src/screens/{Login,Profile,Users,Settings,Tools}/`, `shared/src/fields/`, `locales/admin/{shell,users,settings,tools}/` |
| W9 | Editor | `admin/src/editor/`, `locales/admin/editor/` |
| W10 | Extensions | `server/src/extensions/`, `server/src/api/{plugins,ext,blocks,editor-actions,commands}.ts`, `packages/plugin-api/`, `shared/src/hooks/`, `admin/src/screens/Plugins/`, `locales/admin/plugins/`, `scripts/check-plugins.mjs` |
| W11 | Templates | `server/src/templates/`, `server/src/api/{templates,parts,starters}.ts`, `shared/src/templates/`, `admin/src/screens/{Templates,SiteEditor,Starters}/`, `templates/`, `locales/templates/`, `locales/admin/templates/`, `scripts/gen-art.mjs`, `scripts/check-templates.mjs` |
| W12 | Languages | `server/src/{i18n,multilingual}/`, `server/src/api/{languages,i18n,translations}.ts`, `shared/src/{i18n,lang}/`, `admin/src/screens/{Translations,Languages}/`, `locales/admin/translations/`, `scripts/i18n-check.mjs` |
| W13 | Bundled plugins | `plugins/<id>/` (one agent per plugin or per group of plugins) |
| W14 | Tests and screenshots infrastructure | `e2e/helpers/`, `e2e/a11y/`, `e2e/fixtures/`, `e2e/e2e-server.mjs`, `playwright.config.ts`, `server/demo/` |

Admin locale areas: `shell`, `blocks`, `editor`, `content`, `media`, `comments`, `dashboard`, `appearance`,
`templates`, `plugins`, `users`, `settings`, `tools`, `translations`, `install`, `server`. Keys start with the area
name (`editor.toolbar.bold`). `server` holds what the server says rather than a screen: API error messages
(`server.errors.<code>`), zod issue messages (`server.validation.<code>`, 7.2) and the mails core sends (password
reset, new user, invite, privacy confirmation, export ready, erased: `server.mail.*`); comment notification mails are in `comments`, the Settings > Languages screen's
strings in `translations`. The loader merges every `locales/<domain>/**/<lang>.json`; a key defined twice fails
`npm run i18n:check`.

Shared files that several workstreams need from the first day (`server/src/runtime/`, the stubs of 3.2 and the
module interfaces of 3.5) are written in phase 0 with their final signatures, so a later workstream never waits for
another one's folder.

### 3.4 Dependencies

Pinned by major (caret) unless noted. Adding a runtime dependency to `@folio/server` or `@folio/shared` needs a
line in this table in the same pull request.

| Package | Dependencies |
|---|---|
| root | devDependencies: `typescript ~5.9.3`, `vitest ^5.1`, `@vitest/coverage-v8 ^5.1`, `@playwright/test 1.63.0` (exact), `supertest ^7`, `@axe-core/playwright ^4.14`, `jsdom`, `@testing-library/react ^16`, `eslint ^9`, `typescript-eslint ^8`, `eslint-plugin-react`, `eslint-plugin-react-hooks`, `@types/*` |
| `@folio/shared` | `zod ^4`, `diff ^9` (jsdiff: word diff for revision compare; ESM, types bundled, no dependencies) |
| `@folio/server` | `@folio/shared`, `@folio/plugin-api` (the manifest schema and error classes the extension loader uses, and the `PluginApi` types it implements), `express ^5.1`, `better-sqlite3 ^12`, `sharp ^0.35.6`, `nunjucks ^3.2.4`, `sanitize-html ^2.17`, `htmlparser2 ^10`, `zod ^4`, `multer ^2`, `yauzl ^3`, `yazl ^3` (privacy export and site export zips), `semver ^7` |
| `@folio/admin` (all devDependencies) | `@folio/shared`, `react ^19`, `react-dom ^19`, `vite ^7`, `@vitejs/plugin-react`, `@tiptap/react ^3`, `@tiptap/pm ^3`, `@tiptap/starter-kit ^3`, `@tiptap/extensions ^3` (Placeholder), `@tiptap/suggestion ^3`, `@tiptap/extension-subscript ^3`, `@tiptap/extension-superscript ^3`, `linkifyjs ^4.3` (the link schemes of 4.6 for typed addresses; the one TipTap's link extension uses), `@dnd-kit/core ^6.3`, `@dnd-kit/sortable ^10`, `@dnd-kit/utilities ^3`, `zustand ^5`, `immer ^10`, `@floating-ui/react-dom ^2`, `@tanstack/react-query ^5`, `react-router ^7`, `lucide-react` |
| `@folio/plugin-api` | `@folio/shared`, `zod ^4`; mostly types, with a small runtime: the manifest schema (`parsePluginManifest`), `HttpError`, `ValidationError` and `definePlugin` |
| plugins | pure-JS packages only (no native code): backup `yazl ^3`, `yauzl ^3`; smtp `nodemailer ^7`; security `qrcode ^1.5`; ai-assistant `@anthropic-ai/sdk ^1.22.0` (the official SDK; pure JS, so the no-native rule holds); activity-log and the others none |

No other native module. better-sqlite3 and sharp ship glibc prebuilds for linux-x64 and linux-arm64.

Upgrades since the table was first written, one line per package. After them `npm audit` reports no advisory.

- `sharp` 0.34.5 to 0.35.6 (phase 1): libvips 8.18.8, which fixes CVE-2026-33327, CVE-2026-33328, CVE-2026-35590
  and CVE-2026-35591, and the libheif and librsvg advisories against 0.34.5. Needs Node 20.9. Under ESM the types are
  named exports (`import sharp, { type Metadata, type Sharp } from 'sharp'`). npm also installs
  `@img/sharp-wasm32` (8.6 MB), a WebAssembly fallback that linux-x64 and linux-arm64 never load.
- `vitest` 3.2.7 to 5.1.2 (phase 1): 4.0 dropped tinypool (two critical advisories) and 5.0 fixes the
  `@vitest/mocker` advisories. Needs Node 22.12 and Vite 6.4, so the root `engines.node` is `>=22.12 <23`. Mocks
  are now cleared before every test and inline projects inherit the root config; neither changed a result, and
  every project runs the same tests as on 3.2.
- `@vitest/coverage-v8` 3.2.7 to 5.1.2 (phase 1), with vitest: test-exclude, glob and minimatch (moderate
  advisories) are gone. `coverage.extensions` was removed, so `coverage.include` names `*.{ts,tsx}`; the AST-based
  remapping counts about 2 points fewer covered lines for the same tests.

### 3.5 Server module interfaces between workstreams

Server workstreams call each other only through these exports. Phase 0 writes each file with these signatures and
a stub body (a stub that cannot work yet throws `not implemented`, which the API answers as 501 `not_implemented`
(7.2), or, where noted, returns a safe default), so callers compile and test against the final shape from the
start. `AppDeps` is what `app.ts` passes to every `register(router, deps)` in `api/` and to the site router.
The page renderer of P1 (8.3) calls `pageAssets`, `consentState` and `commentsView` on every page before W7 and
W10 build them, so those three stubs return safe defaults.

```ts
// server/src/app.ts (W3)
interface AppDeps { db: Database; config: Config; log: Logger; registry: BlockRegistry }
// Logger (server/src/log.ts, also the type of api.log, 9.6)
interface Logger { debug(msg: string, data?: object): void; info(...): void; warn(...): void; error(...): void;
                   child(fields: object): Logger }

// server/src/runtime/ (W3)
hooks.ts:  addFilter(name, fn, {priority?, owner?}); addAction(...); applyFilters<N>(name, value, ctx): Promise<FilterMap[N]>;
           applyFiltersOwned<N>(name, value, ctx): Promise<{value; owner: string | null}>  // owner of the last change
           doAction<N>(name, payload): Promise<void>; removeOwner(owner)          // names and shapes: 9.7
tasks.ts:  registerTask(def: TaskDef & {owner}); runDueTasks(now); unregisterOwner(owner)   // 13.10
jobs.ts:   registerJobKind(kind, handler: JobHandler, owner?);
           startJob(kind, input, {userId, lang, lane?: 'default' | 'webhooks', runAfter?: number}): number;
           getJob(id); cancelJob(id)                                                       // 9.11, D67
mail.ts:   registerTransport(t: MailTransport); sendMail(msg: MailMessage): Promise<MailResult>;
           sendCoreMail(kind: 'reset' | 'new_user' | 'invite' | 'comment_notify' | 'comment_moderate'
                          | 'privacy_confirm' | 'privacy_export_ready' | 'privacy_erased',
                        to: User | string, vars: Record<string, string>)
                        // subject and body from admin keys in the recipient's language

// server/src/content/ (W4)
save.ts:        runSavePipeline(input: PostInput & {id?: number; type: string; lang: string}, user: User,
                                opts?: {reason?: string; importing?: boolean}): Promise<{post: Post; warnings: Warning[]}>
post-types.ts:  registerPostType(def: PostTypeDef, owner?); getPostType(name); allPostTypes()
taxonomies.ts:  registerTaxonomy(def: TaxonomyDef, owner?); getTaxonomy(name)
meta.ts:        registerMetaField(postType, key, schema: FieldSchema, owner?); metaFieldsFor(postType)

// server/src/import/wxr/ (W4)
run.ts:         runWxrImport(file: string, opts: {dryRun: boolean; lang: string; downloadMedia: boolean;
                             authorMap?: Record<string, number | 'create'>}, user: User,
                             ctx?: {signal?: AbortSignal; progress?: (done: number, total: number) => void})
                  : Promise<WxrReport>       // 13.16; the import job and `folio import-wxr` both call it
interface WxrReport {                        // the job result; the screen builds the author table from `authors`
  dryRun: boolean;
  counts: {posts: number; pages: number; attachments: number; comments: number; terms: number; users: number};
  authors: {login: string; email: string; displayName: string; mapsTo: number | null}[];  // null: "Create"
  skipped: {wpId: number; title: string; reason: string}[];          // reason: a key in `admin`, area `server`
  htmlFallbacks: {wpId: number; title: string; blocks: number}[];    // `core/html` blocks per post
  media: {url: string; state: 'to_fetch' | 'fetched' | 'kept_remote'}[];
  oldPaths: {oldPath: string; postId: number | null; lang: string}[]; // postId null in a dry run
  warnings: string[];                                                 // translated into the user's admin language
}

// server/src/media/ (W5)
serve.ts:  mediaInfo(id): MediaInfo | undefined;
           imageSources(m: MediaInfo, size: ImageSizeName, sizesAttr?: string): ImageSources
                                                    // what RenderContext.media and imageSources call (4.7)
upload.ts: importFile(path: string, meta: {title?, alt?, originalName}, user: User | null): Promise<Media>
                                                    // starter art, demo seed, api.media.importFile
remote.ts: importRemote(url: string, meta: {title?, alt?}, user: User | null): Promise<Media | null>
                                                    // WXR import: http.fetch rules, then importFile; null when
                                                    // the file cannot be fetched or fails the upload checks

// server/src/site/ (W6)
render-page.ts: createRenderContext(req, opts: {mode: 'site' | 'preview' | 'editor'; lang: string; post?: Post}): RenderContext;
                renderSitePage(req, res, view: ResolvedView): Promise<void>    // 8.3
query.ts:       queryPosts(q: PostQuery, user: User | null): {posts: Post[]; total: number}   // api.posts.query too
comments-form.ts: the POST /comments handler; parses the form and calls createComment (W7)
// server/src/themes/ (W6)
loader.ts:      activeTheme(): MergedTheme; themeTokens(): ThemeTokens

// server/src/comments/ (W7)
create.ts: createComment(input: CommentInput, ctx: {user: User | null; ip: string; userAgent: string; lang: string}):
             Promise<{id: number; status: 'approved' | 'pending' | 'spam'}>
view.ts:   commentsView(post: Post, req): CommentsView                      // 8.4
           // phase 0 stub: an empty, closed view ({list: [], count: 0, open: false, form: '', notice: null})

// server/src/extensions/ (W10)
assets.ts:     pageAssets(ctx: RenderContext, area: 'site' | 'admin'): {head: HeadItem[]; footer: HeadItem[]}
               // phase 0 stub returns {head: [], footer: []}
consent.ts:    consentState(req): {statistics: boolean; marketing: boolean}
               // phase 0 stub returns {statistics: false, marketing: false}
middleware.ts: runMiddleware(phase: 'early' | 'after_session', req, res, next)   // phase 0 stub calls next()
text-actions.ts: registerTextAction(def: TextActionDef & {owner}); textActionsFor(user): TextActionInfo[];
                 startTextAction(id, input, user): string /* jobId; sets input.userId = user.id */  // 12.15, 9.6
                 // TextActionInfo = Omit<TextActionDef, 'run' | 'capability'> & {owner}: the GET row of 7.4
commands.ts:   registerCommand(def: CommandDef & {owner}); commandsFor(user, lang): CommandInfo[]   // 13.17
               // CommandDef = the argument of api.admin.registerCommand (9.6)
               // CommandInfo = Omit<CommandDef, 'capability' | 'action'> & {owner; action?: {id; path; label;
               //   confirm?; danger?; confirmPassword?; fields?: Record<string, FieldSchema>}}: the GET row of 7.4,
               //   with `action` resolved at request time from the plugin's registered pages and resources (9.8)
               // phase 0 stub: commandsFor returns [], and the api/commands.ts stub already serves the route

// server/src/export/ (W3)
site-export.ts: exportSite(opts: {out?: string; user: User | null; signal?: AbortSignal;
                                  progress?: (done: number, total: number) => void})
                  : Promise<{file: string; bytes: number}>   // folio-export v1 (13.9 `export`); the CLI and
                                                              // the POST /api/v1/export job (W4) call it

// server/src/privacy/ (W3)
registry.ts:   registerExporter(d: ExporterDef & {owner}); registerEraser(d: EraserDef & {owner});
               exporters(); erasers(); unregisterOwner(owner)                        // 9.6 privacy, 9.11
// server/src/webhooks/ (W3)
events.ts:     registerEvent(d: {name, label, owner}); emitEvent(name, data): void   // queues deliveries; 9.11

// server/src/multilingual/ and i18n/ (W12)
resolve-language.ts: resolveLanguage(path: string): {lang: string; prefix: string; rest: string; isPublic: boolean}
                     // 8.1 step 4; phase 0 stub returns the default language and the path unchanged
catalogs.ts:         t(domain: string, lang: string, key: string, vars?): string; translatorFor(domain, lang)

// server/src/templates/ (W11)
registry.ts:   resolveTemplateForPost(templateId: string, lang: string, user: User): Promise<{doc: FolioDoc; layout: string | null}>

// server/src/auth/ and security/ (W3)
challenges.ts: registerChallenge(def: ChallengeDef & {owner}); csp.ts: buildCsp(area, ctx): string
invites.ts:    createUser(input: {login, email, role, displayName?, password?: string | null}, by: User | null,
                          opts?: {invite?: boolean; mail?: boolean}): Promise<{user: User; link?: string}>
                          // admin route, invite route, CLI and WXR import (authors: password null, no mail)
```

These signatures are the contract; the bodies follow the sections named in the comments. A change to one of them is
a shared contract change (16.5).

## 4. Block model and rendering

A post, page, synced pattern, template part or template is a JSON tree of blocks. The editor canvas, the
editor preview, the public site, feeds and previews all render it with the same code from `@folio/shared`.

### 4.1 Document types (`@folio/shared/schema`)

```ts
export type BlockId = string;        // /^b_[a-z0-9]{10}$/, made with crypto.getRandomValues
export type BlockType = string;      // /^[a-z0-9-]{1,32}\/[a-z0-9-]{1,48}$/: 'core/paragraph', 'forms/form'

export interface Block<A extends Record<string, unknown> = Record<string, unknown>> {
  id: BlockId;
  type: BlockType;
  v?: number;                        // attribute schema version of this type; omitted means 1
  attrs: A;
  inner?: Block[];                   // only on container types; [] when empty
}

export interface FolioDoc { v: 1; blocks: Block[] }

export const LIMITS = {
  depth: 8,                          // root children are depth 1
  blocks: 2000,                      // per document
  bytes: 2 * 1024 * 1024,            // JSON.stringify(doc) in UTF-8
  textNode: 20000,                   // characters in one text node
};
```

Rules:

- Ids are stable for a block's whole life. They are the React key, the dnd-kit id, the revision diff key and the
  key that matches a translated block to its source. Only paste, duplicate, pattern insert and template insert
  make new ids (`cloneWithNewIds()`); a translation copies ids unchanged.
- The server rejects a document with a duplicate id (422 `validation_failed`, path of the second one).
- Tree helpers in `schema/tree.ts`: `walk`, `findById`, `normalize(doc) -> NormalizedDoc`,
  `denormalize(n) -> FolioDoc`, `cloneWithNewIds(blocks)`, `collectMediaIds(doc)`, `collectPatternRefs(doc)`,
  `translatableText(doc, registry) -> {blockId, path, text}[]`.

### 4.2 Rich text (`@folio/shared/richtext`)

Rich text is ProseMirror JSON in TipTap 3's node and mark names, limited by zod to these shapes:

```ts
export type MarkType = 'bold' | 'italic' | 'underline' | 'strike' | 'code' | 'subscript' | 'superscript' | 'link';
export type Mark =
  | { type: Exclude<MarkType, 'link'> }
  | { type: 'link'; attrs: { href: string; target?: '_blank' | null; rel?: ('nofollow' | 'sponsored' | 'ugc')[] } };

export type InlineNode =
  | { type: 'text'; text: string; marks?: Mark[] }      // text is non-empty
  | { type: 'hardBreak' }
  | { type: 'token'; attrs: { name: string; args?: Record<string, string> } };   // inline dynamic value

export type Inline = InlineNode[];                                   // field kind "inline"
export type Paragraphs = { type: 'paragraph'; content?: Inline }[];  // field kind "paragraphs"
export interface ListJSON {                                          // field kind "list"
  type: 'bulletList' | 'orderedList';
  attrs?: { start?: number };
  content: { type: 'listItem'; content: [{ type: 'paragraph'; content?: Inline }, ...ListJSON[]] }[];
}                                                                    // lists nest at most 4 deep
```

- Text alignment, heading level and colors are block attributes, never marks, so turning a paragraph into a
  heading leaves the text untouched.
- Tokens (from the fourth plan, replacing shortcodes): core registers `core/year`, `core/date` (args
  `style`), `core/site-title`; plugins add more. A token renders as escaped text. Brackets in text stay text.
- `renderInline(inline, ctx)` escapes text and nests marks in a fixed order: `a > strong > em > u > s > sub|sup >
  code`. `hardBreak` is `<br>`. A link gets `rel` from its attrs plus `noopener` when `target="_blank"`.
- `inlineToHtml(inline)` and the server's `htmlToInline(html)` convert for machine translation (11.6): marks
  become `<b> <i> <u> <s> <code> <sub> <sup>`, links become `<a data-m="n">` with their attrs kept aside, tokens
  become `<x-t data-i="n"></x-t>`, `{name}` placeholders become `<x-p data-i="n"></x-p>`. `htmlToInline` uses
  htmlparser2, keeps only those tags and restores attrs by index.
- `textOf(inline)` gives plain text (search, excerpts, content hash, analysis).

### 4.3 Shared style attributes

A block definition's `supports` adds these optional top-level attributes. A block-specific attribute may reuse one
of these names only for a style attribute the block does not support and only when its schema refuses that style
attribute's values (`core/site-logo`'s `width` in pixels); `blockAttrs` reads a style attribute only when `supports`
names it, and `checkBlockDef` enforces the rule.

```ts
export type ColorRef = string;   // palette slug /^[a-z][a-z0-9-]{0,31}$/ or hex /^#[0-9a-f]{6}$/i
export type SpaceRef = '0' | 'xs' | 's' | 'm' | 'l' | 'xl' | '2xl';

export interface Supports {
  color?: true; spacing?: true; fontSize?: true; width?: true; textAlign?: true;
  anchor?: true; className?: true; hideOn?: true;
}
export interface StyleAttrs {
  color?: { text?: ColorRef; background?: ColorRef };
  spacing?: { padding?: [SpaceRef, SpaceRef, SpaceRef, SpaceRef]; margin?: [SpaceRef, SpaceRef] }; // TRBL; top, bottom
  fontSize?: string;                         // a slug from the theme's fontSizes
  width?: 'content' | 'wide' | 'full';
  textAlign?: 'start' | 'center' | 'end';
  anchor?: string;                           // /^[a-z][a-z0-9-]{0,63}$/, becomes id=""
  className?: string;                        // up to 5 classes, each /^[a-z][a-z0-9-]{0,40}$/
  hideOn?: ('mobile' | 'tablet' | 'desktop')[];
}
```

The renderer turns these into classes and custom properties, never free CSS: `fo-w-wide`, `fo-ta-center`,
`fo-fs-<slug>`, `fo-hide-mobile`, `fo-has-text`, `fo-has-bg`, and `style="--fo-text:var(--fo-color-accent);
--fo-pt:var(--fo-space-m)"`. A hex color is written as is after the regex check. Users never type CSS into a
block, which closes off CSS injection. Breakpoints are container widths: mobile up to 600 px, tablet 601 to
1024 px, desktop above.

### 4.4 Block definitions (`@folio/shared/registry`)

```ts
export interface BlockDef<A extends Record<string, unknown> = Record<string, unknown>> {
  type: BlockType;
  title: string;                       // i18n key ('blocks.paragraph.title' in admin; plugin domain for plugins)
  description?: string;                // i18n key
  category: 'text' | 'media' | 'layout' | 'site' | 'embed' | 'widgets' | 'advanced';
  icon: IconKey;                       // see @folio/shared/icons
  keywords: string[];                  // English; translated ones come from '<title>.keywords'
  version: number;                     // current attribute version
  attrs: z.ZodType<A>;                 // core: hand-written zod; plugins: fieldsToZod(fields)
  fields?: Record<string, FieldSchema>;   // plugin blocks: inspector and schema come from here
  defaults(): A;
  supports?: Supports;
  richText?: Record<string, { kind: 'inline' | 'paragraphs' | 'list'; marks?: MarkType[]; placeholder: string }>;
  translatable: string[];              // attr paths holding human text: 'text', 'items.*.alt', 'rows.*.*'
  container?: {
    orientation: 'vertical' | 'horizontal' | ((attrs: A) => 'vertical' | 'horizontal');
    allowedChildren?: BlockType[];     // if set, only these
    deniedChildren?: BlockType[];
    minChildren?: number; maxChildren?: number;
    defaultInner?(): Block[];
    editor?: 'flow' | 'tabs' | 'stack-labeled';    // how the editor lays out children of plugin containers
    childLabel?: string;               // attr of each child shown as its tab or label bar ('label', 'title')
  };
  allowedParents?: (BlockType | 'root')[];
  dynamic?: boolean;                   // reads ctx.data; the editor shows a server preview
  inserter?: boolean;                  // false: not in the library (core/pattern-ref)
  transforms?: { to: BlockType; convert(b: Block<A>): Block[] }[];
  migrations?: { from: number; migrate(attrs: unknown): unknown }[];   // each moves `from` to `from + 1`
  assets?: { style?: string[]; script?: string[] };   // handles enqueued when the block is on the page
  render(block: Block<A>, ctx: RenderContext, inner: SafeHtml): SafeHtml | Promise<SafeHtml>;
}

export class BlockRegistry {
  register(def: BlockDef, owner?: string): void;   // owner = plugin id; throws on a duplicate type
  unregister(type: BlockType): void;
  unregisterOwner(owner: string): void;
  get(type: BlockType): BlockDef | undefined;
  ownerOf(type: BlockType): string | undefined;    // plugin id that registered it; undefined for core and unknown
  all(): BlockDef[];
  canInsert(parent: BlockType | 'root', child: BlockType, depth: number): boolean;
}
```

`canInsert` is true when the depth is at most 8, the child's `allowedParents` (if set) contains the parent, and
the parent's `allowedChildren` (if set) contains the child and its `deniedChildren` does not. A type that is not
registered is opaque: it may stay where it is, but the editor offers no way to insert it.

Core block render functions are synchronous and pure, so the editor can call them. Plugin block renders run on the
server only and may be async.

`IconKey` values are Lucide icon names in kebab-case (`file-text`, `list-ordered`, `shield-check`).
`shared/src/icons/` exports the subset that core and the bundled plugins use; `docs/plugins.md` lists the keys each
plugin needs, and W2 adds them to the subset.

### 4.5 Core blocks (v1)

Defaults follow `=`. Attributes from `supports` are listed by name in the Supports column. Every block's root
element has the class `fo-<name>` (`core/` dropped; plugin blocks `fo-<plugin>-<name>`).

| Type | Attributes and defaults | Supports | Translatable | Nesting |
|---|---|---|---|---|
| `core/paragraph` | `text: Inline = []`, `dropCap: boolean = false` | color, spacing, fontSize, textAlign, anchor, className, hideOn | text | leaf |
| `core/heading` | `text: Inline = []`, `level: 1-6 = 2` | as paragraph | text | leaf |
| `core/list` | `items: ListJSON = one empty bullet item` | color, spacing, fontSize, anchor, className, hideOn | items | leaf |
| `core/quote` | `body: Paragraphs = [empty paragraph]`, `cite: Inline = []`, `variant: 'default' \| 'pull' = 'default'` | color, spacing, fontSize, textAlign, anchor, className, hideOn | body, cite | leaf |
| `core/code` | `code: string = ''` (max 100,000 chars), `language: string = ''` (/^[a-z0-9+#-]{0,20}$/), `wrap: boolean = false` | spacing, anchor, className | none | leaf |
| `core/table` | `rows: Inline[][] = 3 x 2 empty`, `headRow: boolean = true`, `headCol: boolean = false`, `footRow: boolean = false`, `colAlign: ('start'\|'center'\|'end')[] = []`, `caption: Inline = []`, `striped: boolean = false`; max 200 rows, 20 columns | color, spacing, width, anchor, className, hideOn | rows.*.*, caption | leaf |
| `core/html` | `html: string = ''` (max 200,000 chars), `trusted: boolean = false` (set by the server only, 4.8) | className | none | leaf |
| `core/section` | `tag: 'section' \| 'div' \| 'header' \| 'footer' \| 'aside' = 'section'`, `innerWidth: 'content' \| 'wide' \| 'full' = 'content'`, `minHeight: 'auto' \| '50vh' \| '75vh' \| '100vh' = 'auto'`, `vAlign: 'top' \| 'center' \| 'bottom' = 'top'`; `width` defaults to `'full'` | color, spacing, width, anchor, className, hideOn | none | container, vertical; denies `core/section`, `core/column` |
| `core/group` | `layout: 'stack' \| 'row' \| 'grid' = 'stack'`, `gap: SpaceRef = 'm'`, `justify: 'start' \| 'center' \| 'end' \| 'space-between' = 'start'`, `align: 'start' \| 'center' \| 'end' \| 'stretch' = 'stretch'`, `wrap: boolean = true`, `gridColumns: 2-6 = 3` | color, spacing, width, anchor, className, hideOn | none | container; vertical for stack, horizontal for row and grid; denies `core/column` |
| `core/columns` | `ratios: int 1-12 [], length 2-4 = [1,1]`, `gap: SpaceRef = 'l'`, `stackBelow: 'tablet' \| 'mobile' \| 'never' = 'mobile'`, `vAlign: 'top' \| 'center' \| 'bottom' \| 'stretch' = 'top'`, `reverseOnStack: boolean = false` | color, spacing, width, anchor, className, hideOn | none | container, horizontal; children `core/column` only, count equals `ratios.length`; default two empty columns |
| `core/column` | `vAlign: 'inherit' \| 'top' \| 'center' \| 'bottom' = 'inherit'` | color, spacing, anchor, className | none | container, vertical; parent `core/columns`; denies `core/columns`, `core/section`, `core/column`; `inserter: false` (columns are added through `setColumnsCount`) |
| `core/cover` | `mediaId: number \| null = null`, `focal: {x: 0-1, y: 0-1} \| null = null` (null: the media focal point, 13.6), `overlay: ColorRef = '#000000'`, `overlayOpacity: 0-100 = 40`, `minHeight: 'auto' \| '50vh' \| '75vh' \| '100vh' = '50vh'`, `contentPosition: 'top-start' \| 'top-center' \| 'top-end' \| 'center-start' \| 'center' \| 'center-end' \| 'bottom-start' \| 'bottom-center' \| 'bottom-end' = 'center'`, `tag: 'div' \| 'section' \| 'header' = 'section'`, `textColor: 'light' \| 'dark' = 'light'`; `width` defaults to `'full'` | spacing, width, anchor, className, hideOn | none | container, vertical; denies `core/section`, `core/cover`, `core/column` |
| `core/buttons` | `justify: 'start' \| 'center' \| 'end' \| 'space-between' = 'start'`, `stack: 'never' \| 'mobile' = 'never'` | spacing, anchor, className, hideOn | none | container, horizontal; children `core/button` only |
| `core/button` | `label: Inline = []` (marks bold, italic), `href: string = ''`, `newTab: boolean = false`, `rel: ('nofollow'\|'sponsored')[] = []`, `variant: 'fill' \| 'outline' \| 'link' = 'fill'`, `size: 's' \| 'm' \| 'l' = 'm'`, `fullWidth: boolean = false` | color, className | label | leaf; parent `core/buttons` |
| `core/spacer` | `height: SpaceRef \| int 8-400 = 'l'` | className, hideOn | none | leaf |
| `core/divider` | `style: 'line' \| 'dots' \| 'wide' = 'line'` | color, spacing, className, hideOn | none | leaf |
| `core/image` | `mediaId: number \| null = null`, `externalUrl: string = ''` (must be empty on save; kept so documents written before stay valid, see the render notes), `alt: string = ''` (max 500), `decorative: boolean = false`, `caption: Inline = []`, `linkTo: 'none' \| 'media' \| 'custom' = 'none'`, `href: string = ''`, `newTab: boolean = false`, `size: 'medium' \| 'large' \| 'xlarge' \| 'full' = 'large'`, `align: 'none' \| 'start' \| 'center' \| 'end' = 'none'`, `aspect: 'auto' \| '1/1' \| '4/3' \| '3/2' \| '16/9' \| '3/4' = 'auto'`, `rounded: boolean = false` | width, spacing, anchor, className, hideOn | alt, caption | leaf |
| `core/gallery` | `items: {mediaId: number, alt: string, caption: Inline}[] = []` (max 100), `columns: 2-6 = 3`, `crop: boolean = true`, `gap: SpaceRef = 's'`, `linkTo: 'none' \| 'media' = 'none'`, `size: 'medium' \| 'large' = 'medium'`, `caption: Inline = []` | width, spacing, anchor, className, hideOn | items.*.alt, items.*.caption, caption | leaf |
| `core/video` | `mediaId: number \| null = null`, `posterId: number \| null = null`, `autoplay: boolean = false` (forces muted), `loop: boolean = false`, `muted: boolean = false`, `controls: boolean = true`, `caption: Inline = []` | width, spacing, anchor, className, hideOn | caption | leaf |
| `core/audio` | `mediaId: number \| null = null`, `loop: boolean = false`, `caption: Inline = []` | spacing, anchor, className, hideOn | caption | leaf |
| `core/file` | `mediaId: number \| null = null`, `label: Inline = []` (empty shows the media title), `showButton: boolean = true` | spacing, anchor, className, hideOn | label | leaf |
| `core/embed` | `url: string = ''`, `provider: 'youtube' \| 'vimeo' \| 'spotify' \| 'soundcloud' \| 'openstreetmap' \| 'google-maps' \| null = null` and `embedId: string = ''` (both derived from `url` by `parseEmbedUrl` on save; for maps `embedId` holds the canonical query), `aspect: '16/9' \| '4/3' \| '1/1' \| '9/16' = '16/9'`, `title: string = ''`, `caption: Inline = []` | width, spacing, anchor, className, hideOn | title, caption | leaf |
| `core/post-list` | `postType: string = 'post'`, `categories: number[] = []`, `tags: number[] = []`, `authors: number[] = []`, `count: 1-24 = 6`, `offset: 0-100 = 0`, `orderBy: 'date' \| 'title' \| 'modified' \| 'menu_order' = 'date'`, `order: 'desc' \| 'asc' = 'desc'`, `stickyFirst: boolean = true`, `excludeCurrent: boolean = true`, `layout: 'list' \| 'grid' \| 'featured' = 'grid'`, `columns: 2-4 = 3`, `show: {image, date, excerpt, author, categories, readMore: boolean} = {true, true, true, false, false, false}`, `imageAspect: '16/9' \| '4/3' \| '1/1' = '16/9'`, `pagination: boolean = false`, `emptyText: Inline = []` | spacing, width, anchor, className, hideOn | emptyText | leaf, dynamic |
| `core/site-title` | `tag: 'p' \| 'h1' = 'p'`, `link: boolean = true` | color, fontSize, textAlign, className | none | leaf, dynamic, category site |
| `core/site-tagline` | none | color, fontSize, textAlign, className | none | leaf, dynamic, site |
| `core/site-logo` | `width: 32-400 = 120`, `link: boolean = true`, `fallbackToTitle: boolean = true` | className | none | leaf, dynamic, site |
| `core/navigation` | `location: string = 'primary'` (a theme menu location), `menuGroup: string \| null = null` (a menu translation group; overrides location), `orientation: 'horizontal' \| 'vertical' = 'horizontal'`, `collapse: 'never' \| 'mobile' \| 'always' = 'mobile'`, `submenus: 'dropdown' \| 'expanded' = 'dropdown'`, `justify: 'start' \| 'center' \| 'end' = 'start'` | color, fontSize, className | none | leaf, dynamic, site |
| `core/language-switcher` | `style: 'list' \| 'dropdown' = 'list'`, `label: 'name' \| 'code' = 'name'`, `missing: 'home' \| 'hide' = 'home'` | color, fontSize, className | none | leaf, dynamic, site |
| `core/search` | `label: string = ''`, `placeholder: string = ''`, `buttonText: string = ''` (empty strings use the `site` domain defaults), `showLabel: boolean = false`, `postType: string = ''` | spacing, width, className | label, placeholder, buttonText | leaf, site |
| `core/social-links` | `links: {service: SocialService, url: string, label: string}[] = []` (max 20), `size: 's' \| 'm' \| 'l' = 'm'`, `style: 'icon' \| 'icon-label' \| 'pill' = 'icon'`, `newTab: boolean = true` | color, spacing, className | links.*.label | leaf, site |
| `core/pattern-ref` | `ref: string` (a synced pattern's translation group, uuid) | none | none | leaf, dynamic, `inserter: false` |

`SocialService` is one of `email rss facebook instagram linkedin x bluesky mastodon threads youtube tiktok github
pinterest whatsapp telegram discord twitch spotify soundcloud vimeo link`.

`PublicIcon` (the icon-list set in `@folio/shared/icons`, Lucide SVG strings, listed by the `icons` option source of
9.5) is one of `check check-circle x x-circle plus minus star heart arrow-right chevron-right circle-dot info
alert-triangle phone mail map-pin clock calendar user users shield-check zap leaf coffee utensils music camera globe
home briefcase award gift truck lock smile thumbs-up sparkles wifi sun moon share copy`.

Render notes the block files must follow:

- Columns write `style="--fo-cols:2fr 1fr;--fo-gap:var(--fo-space-l)"` from integer ratios, and classes
  `fo-stack-mobile`, `fo-valign-top`. `setColumnsCount` (editor) changes ratios and children in one history
  entry and moves blocks of removed columns to the end of the last remaining column. Ratio presets: `[1,1]`,
  `[1,2]`, `[2,1]`, `[1,1,1]`, `[1,2,1]`, `[1,1,1,1]`.
- Image, gallery and cover use `ctx.imageSources()` and write `srcset`, `sizes`, `width`, `height`,
  `decoding="async"` and `loading="lazy"`, except the first image-like block of the document, which gets
  `loading="eager"` and `fetchpriority="high"` (`ctx.firstImageDone`, 13.6). When `imageSources` returns `sources` (image-optimizer plugin), the output is a
  `<picture>` with one `<source type>` per format. Every `<img>` has `draggable="false"` in editor mode.
- Focal point: cover (always) and image (when `aspect` is not `auto`) write `style="object-position:X% Y%"` on
  the `<img>`, from the block's own `focal` (cover) or else the media focal point (`MediaInfo.focal`, 13.6).
  `style-src-attr` already allows it (14.6). A cover with `focal` null and no media focal of its own renders 50% 50%.
- Images come from the media library only (decided in phase 1). An image at another site's address would make
  every reader's browser call that host when the page opens, which is the request embeds hold back until a
  click (14.9). So a save with a non-empty `externalUrl` on `core/image` is a 422 at `attrs.externalUrl` with the
  block id and the message `content.validation.external_image_not_allowed` (4.9 step 7), `core/image` with
  `mediaId` null renders nothing whatever `externalUrl` holds, the
  `post` sanitize policy drops an `<img>` whose `src` is not a path on this site (4.8), and the site CSP has
  `img-src 'self' data:` (14.6). No other core block takes an image address. The inspector has no address field;
  an older image block with an `externalUrl` shows a notice on the canvas ("This image is from another site.
  Choose one from the media library.") with Replace, the media picker, which also clears `externalUrl`, and
  Remove. Fetching an image from a URL into
  the library, behind the outbound HTTP guard of 9.11 (`importRemote`), is a P3 item (18.6).
- Embeds never store or render provider HTML. `parseEmbedUrl` (shared, pure) accepts youtube.com, youtu.be,
  vimeo.com, open.spotify.com, soundcloud.com, openstreetmap.org and Google Maps embed URLs and builds the iframe
  `src`: `https://www.youtube-nocookie.com/embed/<id>`, `https://player.vimeo.com/video/<id>?dnt=1`,
  `https://open.spotify.com/embed/<kind>/<id>`, `https://w.soundcloud.com/player/?url=<encoded track URL>`,
  `https://www.openstreetmap.org/export/embed.html?bbox=<w,s,e,n>&layer=mapnik&marker=<lat,lon>` (from a
  `#map=<zoom>/<lat>/<lon>` fragment, `?mlat=&mlon=` parameters or an `/export/embed.html` URL, of which only
  `bbox`, `layer` and `marker` are kept) and `https://www.google.com/maps/embed?pb=<pb>` (only that form; the
  `pb` value is kept, nothing else). Any other URL is a 422 `embed_provider_not_allowed`.
- In `site` and `preview` mode every embed renders as a click-to-load placeholder through
  `ctx.embedPlaceholder()` (4.7), and the iframe `src` appears only in `data-folio-embed-src`. No image, script or
  frame is loaded from the provider before the click:

  ```html
  <figure class="fo-embed fo-embed--youtube" style="aspect-ratio:16/9"><div class="fo-embed-ph"
    data-folio-embed-src="https://www.youtube-nocookie.com/embed/<id>" data-folio-embed-title="<title>"
    data-folio-consent-embed="marketing"><p>Content from YouTube. Loading it sends data to YouTube.</p>
    <button type="button" data-folio-embed-load>Load video</button> <a href="<url>">Open on YouTube</a></div></figure>
  ```

  The text, button label (Load video, Load audio for Spotify and SoundCloud, Load map) and link come from the
  `site` strings (`site.embed.*`) in the page language. `/_folio/embed.js` (core static file, external, about
  1 KB, 8.1) swaps the placeholder for an iframe with `title`, `loading="lazy"`,
  `referrerpolicy="strict-origin-when-cross-origin"` and `allow="encrypted-media; picture-in-picture;
  fullscreen"` on click, and moves focus to it. Without JS the link still works. The cookie-consent plugin loads
  every placeholder at once after marketing consent (9.9). There is no setting to render iframes directly.
  `editor` mode shows the provider placeholder of 12.6; `feed` and `email` modes render the link only.
- `core/navigation` with `collapse` renders a `<details class="fo-nav-toggle">` so the mobile menu opens without
  JS; dropdown submenus open on `:hover` and `:focus-within`.
- `core/language-switcher` renders `<a hreflang lang>` links (11.9), the dropdown as `<details>`, and no flags.
- `core/search` renders `<form role="search" method="get" action="<language prefix>/">` with an input named `s`.
- `core/pattern-ref` renders the pattern in `ctx.lang`, else the default language. It renders nothing past
  depth 8 or when its ref is already in `ctx.seenPatterns`.

### 4.6 Internal links

Every link value (link marks, `button.href`, `image.href`, menu custom URLs) is one of: `http:` or `https:` URL,
`mailto:`, `tel:`, a path starting with `/` (not `//`), a fragment `#...`, or an internal link:

- `folio:post/<translation_group>`: the post in the language being rendered, else the default language
- `folio:term/<term_id>`: the term archive in the language being rendered
- `folio:media/<media_id>`: the original file

The editor's link picker inserts internal links, so a translated page links to the translated page without
editing. `safeUrl(href, ctx)` (`@folio/shared/render`) strips whitespace and control characters, checks the
scheme, resolves `folio:` through `ctx.resolveLink` (without a `ctx`, a `folio:` link gives `#`) and returns `#`
for anything else. Save rejects a disallowed link with a 422 and its path. Both use the link check in
`@folio/shared/util`, so a link the save accepts is a link the renderer writes: `checkUrl(href)` gives
`{kind, url}` or null, `isAllowedUrl(href)` is its boolean form, `cleanUrl(href)` removes control characters and
trims, and `parseInternalLink(href)` splits a `folio:` link into its kind, id or group, and fragment.

### 4.7 Renderer contract (`@folio/shared/render`)

```ts
const BRAND = Symbol.for('folio.SafeHtml');
export class SafeHtml {                     // constructed only by the factories below
  readonly [BRAND] = true;
  private constructor(readonly value: string) {}
  toString(): string;
}
export function isSafeHtml(x: unknown): x is SafeHtml;          // brand check, works across module copies
type Interp = SafeHtml | string | number | boolean | null | undefined | Interp[];
export function html(strings: TemplateStringsArray, ...values: Interp[]): SafeHtml;
  // strings and numbers are escaped; null, undefined and false give ''; arrays are joined; SafeHtml passes
export function escapeHtml(s: string): string;                  // & < > " ' 
export function attrs(a: Record<string, string | number | boolean | null | undefined>): SafeHtml;
export function blockAttrs(def: BlockDef, attrs: StyleAttrs, extra?: { class?: string[]; style?: Record<string, string> }): SafeHtml;
export function safeUrl(href: string, ctx?: Pick<RenderContext, 'resolveLink'> | null): string;   // 4.6
export function trustedHtml(s: string, why: 'trusted-html-block' | 'sanitized' | 'core-template'): SafeHtml;
export const EMPTY: SafeHtml;

export interface RenderContext {
  mode: 'site' | 'editor' | 'preview' | 'feed' | 'email';
  lang: string;                              // content language of the document
  locale: string;                            // Intl locale, 'sv-SE'
  site: { title: string; tagline: string; url: string; logoMediaId: number | null; defaultLang: string;
          homeUrl?: string };                // homeUrl: the home of the page language ('/', '/sv/'); the server sets
                                             // it, blocks fall back to '/' or '/<lang>/'
  post: PostView | null;                     // the document being rendered; null for parts and templates
  root: Block[];                             // top-level blocks of that document after content.blocks; for
                                             // POST /api/v1/blocks/render the saved doc of postId, else []
  page: { kind: 'front' | 'home' | 'single' | 'page' | 'archive' | 'search' | '404'; path: string;
          post: PostView | null; archive?: TemplateContext['query']['archive']; search?: string;
          query?: Record<string, string> } | null;
                                             // the site page being rendered, also inside its template parts;
                                             // null in the editor, feeds and email; query: the request's query
                                             // string, which core/post-list reads its page number from
  tokens: ThemeTokens;                       // palette, spacing, fontSizes, widths of the active theme
  registry: BlockRegistry;                   // the block definitions renderDocument looks types up in
  media(id: number): MediaInfo | undefined;
  imageSources(m: MediaInfo, size: ImageSizeName, sizesAttr?: string): ImageSources;
  resolveLink(href: string): string;
  pattern(ref: string): FolioDoc | undefined;
  data: DynamicData;                         // server: synchronous SQLite queries; editor: preloaded cache
  t(key: string, vars?: Record<string, string | number>): string;   // theme domain, then 'site'
  token(name: string, args?: Record<string, string>): string;
  formatDate(ms: number, style?: 'long' | 'medium' | 'short' | 'iso'): string;
  depth: number;
  seenPatterns: Set<string>;
  scriptHashes: Set<string>;                 // 'sha256-<base64>' of inline scripts on this page (CSP)
  assets: Set<string>;                       // asset handles blocks asked for
  head: HeadItem[];                          // head items blocks add (JSON-LD)
  cache: { maxAgeS?: number; private?: boolean };   // a block can lower the page's cacheability
  firstImageDone: boolean;
  embedPlaceholder(e: { provider: string; src: string; url: string; title: string; aspect: string }): SafeHtml;
                                             // the click-to-load markup of 4.5; plugins (extra-blocks map) use it
}
export interface DynamicData {
  posts(q: PostQuery): { items: PostView[]; total: number };
  menu(sel: { location?: string; group?: string }): MenuItemView[];
  languageLinks(): LanguageLinkView[];       // translations of ctx.post, or the home pages
  option<T = unknown>(name: string): T;
}
export interface RenderHooks {
  blocks?(blocks: Block[], ctx: RenderContext): Promise<Block[]>;               // filter content.blocks
  block?(html: SafeHtml, block: Block, ctx: RenderContext): Promise<SafeHtml>;  // filter block.render
  timeoutMs?: number;                                                           // plugin renders, default 2000
  onError?(e: RenderError): void;                                               // a block an error left EMPTY (steps 2, 4)
}
export interface RenderError {               // why renderDocument left a block out
  blockId: string; type: string;
  kind: 'invalid' | 'failed' | 'timeout';    // migration or attribute check failed; render threw; past timeoutMs
  error: unknown;
}
export interface MediaInfo {                 // what ctx.media() and the media.image_sources context carry
  id: number; url: string; mime: string; width: number | null; height: number | null; alt: string;
  focal: { x: number; y: number };           // 0-1, from media.focal_x and focal_y (default 0.5, 0.5)
  sizes: Record<string, { file: string; width: number; height: number; filesize: number }>;
  variants: Record<string, Record<string, { file: string; filesize: number }>>;   // media.variants (5.1)
}
export function renderDocument(doc: FolioDoc | Block[], ctx: RenderContext, hooks?: RenderHooks): Promise<SafeHtml>;
export function renderBlockStatic(block: Block, ctx: RenderContext): SafeHtml;   // sync, core non-dynamic blocks
```

`renderDocument` for each block, in document order:

1. Looks up the definition in `ctx.registry`. An unknown type renders `EMPTY` on the site and a placeholder in
   the editor.
2. Runs `migrations` when `block.v` is below `def.version`, then `def.attrs.safeParse`. A failure renders
   `EMPTY` (the editor shows the error on the block) and calls `hooks.onError` with kind `invalid`; the server's
   handler logs a warning with the block id.
3. Renders `inner` first for containers, then calls `render(block, ctx, inner)`.
4. A result that is not `SafeHtml` (a plugin returned a string) is escaped. A render that throws or runs past
   `timeoutMs` renders `EMPTY` and calls `hooks.onError` with kind `failed` or `timeout`; the server's handler
   writes a `plugin_errors` row for `ctx.registry.ownerOf(type)` when a plugin owns the type.
5. Applies the `block.render` filter, then joins siblings.

Themes never override block markup (D36). Theme CSS styles it.

### 4.8 Escaping and sanitizing rules

1. Every renderer builds markup with `html```. Attribute values are always double-quoted. String attributes and
   text are escaped by `html```; nothing is concatenated by hand.
2. URLs go through `safeUrl` (4.6). Image `src` and `srcset` come from `ctx.imageSources`, never from attributes.
3. CSS values come only from `blockAttrs()` and per-block `styleVars()` helpers that accept enum members, integers
   and regex-checked colors.
4. Rich text renders through `renderInline`. Stored rich text is JSON, so there is no HTML to sanitize.
5. `core/html` is the only block that outputs stored markup:
   - On save, each html block is compared by id with the stored document (or, for a new translation, the
     source). An unchanged block keeps its stored `html` and `trusted`.
   - A new or changed block gets `trusted = true` only when the saving user has `unfiltered_html`. Otherwise
     its `html` goes through sanitize-html with the `post` policy, and the response carries warning
     `html_sanitized` with the block id when that changed it. A client-sent `trusted` is ignored.
   - On render, a trusted block is output through `trustedHtml()`, and the sha256 of each inline `<script>` in
     it goes into `ctx.scriptHashes`. An untrusted block is sanitized again with the `post` policy.
   - The editor previews html blocks in `<iframe sandbox="allow-same-origin" srcdoc>` (no `allow-scripts`).
6. The `post` sanitize policy (`server/src/security/sanitize.ts`): tags `p br strong b em i u s sub sup code pre
   blockquote ul ol li a h2 h3 h4 h5 h6 hr img figure figcaption table thead tbody tfoot tr th td span div small
   mark abbr cite q dl dt dd`; attributes `a[href title target rel]`, `img[src alt width height loading]`,
   `th/td[colspan rowspan scope]`, `abbr[title]` and `class` matching `/^[a-z0-9 _-]{0,100}$/`; schemes `http
   https mailto tel` and relative URLs; `allowProtocolRelative: false`; no `style`; `target="_blank"` adds
   `rel="noopener noreferrer"`. An `img` keeps only a `src` that is a path on this site (`/uploads/...`, no
   scheme, not `//` or `/\`), and an `img` without one is removed (4.5).
7. Plugin output: `api.html```, `api.escape` and `api.sanitize(html, policy)` are the only ways a plugin builds
   markup. `scripts/check-plugins.mjs` fails a bundled plugin that imports `trustedHtml`.
8. Nunjucks runs with `autoescape: true`. Block output enters templates as `SafeString` from core (8.4), so no
   template needs `| safe`; `scripts/check-templates.mjs` fails on `| safe` or `{% autoescape false %}` in
   `themes/`.
9. Comments are plain text (D21). The admin never puts renderer output for html, embed or plugin blocks into its
   own DOM; those preview in sandboxed iframes (12.6).

### 4.9 Save pipeline (`server/src/content/save.ts`)

Used by posts, parts, synced patterns, templates and imports:

1. Validate the request body with zod (7.5).
2. Check `LIMITS` on the document's bytes, block count and depth.
3. `parseDocument()`: block shapes, id format, unique ids, type format.
4. `migrate()` old block versions.
5. For known types, `def.attrs.parse` (strict: unknown keys fail). Unknown types: `attrs` must be a JSON object.
6. `validateTree()`: `canInsert` for every parent and child, columns count equals `ratios.length`.
7. html block trust (4.8), embed provider check, no `externalUrl` on `core/image` (4.5), link check (4.6),
   `richText` marks allowed by the field.
8. Filter `post.before_save` (plugins may change the input or throw `api.ValidationError`).
9. Derive `content_text` (plain text of translatable attributes, title excluded), `content_hash` (11.7),
   `media_usage` and `pattern_usage` rows.

A 422 carries paths such as `doc.blocks[3].inner[1].attrs.level` and the block id; the editor outlines that block
in red and selects it.

### 4.10 Block CSS and responsive behavior

- `packages/shared/css/blocks.css`, served at `/_folio/blocks.css` and loaded by the site and the editor canvas,
  holds layout rules only (grids, widths, spacing, alignment, visibility). Themes do color and type.
- `.fo-content` sets `container: fo-content / inline-size`. Block CSS uses `@container fo-content (max-width:
  600px)` and `(max-width: 1024px)`, never media queries. The editor's device buttons (100%, 820 px, 390 px)
  then show what a phone shows, without an iframe.
- `.fo-content` wraps `<main>` content on the site, each template part (`<header class="fo-content fo-part
  fo-part-header">`) and the editor canvas.
- Theme tokens become custom properties in `/_folio/theme.css?v=<hash>` (8.6.4): `--fo-color-<slug>`,
  `--fo-space-<ref>`, `--fo-size-<slug>`, `--fo-font-<slug>`, `--fo-content-width`, `--fo-wide-width`, plus one
  `.fo-content .fo-fs-<slug>{font-size:var(--fo-size-<slug>)}` rule per font size.
- CSS uses logical properties (`margin-inline`, `padding-block`), so RTL can come later.

## 5. Database

One SQLite file, `/data/folio.sqlite`, one process, one better-sqlite3 connection.

Connection pragmas (`server/src/db/open.ts`): `journal_mode=WAL`, `synchronous=NORMAL`, `foreign_keys=ON`,
`busy_timeout=5000`, `temp_store=MEMORY`, `cache_size=-16000`. Writes that would happen on every request are
batched (`sessions.last_seen_at` at most every 5 minutes). The data directory must be on a local disk; WAL is
unsafe on NFS and SMB, and the README says so.

Conventions: timestamps are INTEGER Unix milliseconds in UTC (D7); JSON columns hold UTF-8 JSON text; booleans
are INTEGER 0 or 1; API fields are camelCase and columns snake_case.

### 5.1 Core schema (`server/src/db/migrations/0001_init.ts`)

The project is new, so the first migration holds the whole schema below, including the columns the fourth plan
added with ALTER TABLE.

```sql
CREATE TABLE schema_migrations (
  version INTEGER PRIMARY KEY, name TEXT NOT NULL, sha256 TEXT NOT NULL,
  applied_at INTEGER NOT NULL, folio_version TEXT NOT NULL);

-- Settings -----------------------------------------------------------------------------------------
CREATE TABLE options (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL,                       -- JSON
  autoload INTEGER NOT NULL DEFAULT 1) WITHOUT ROWID;
CREATE TABLE option_translations (           -- site_title, site_tagline (plugin settings: plugin_kv, 9.4)
  name TEXT NOT NULL, lang TEXT NOT NULL, value TEXT NOT NULL,
  PRIMARY KEY (name, lang)) WITHOUT ROWID;

-- People -------------------------------------------------------------------------------------------
CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  login TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT,                        -- scrypt$32768$8$1$<salt b64>$<hash b64>; NULL = no password yet
                                             --   (an invite still pending, or an author from WXR import, D70)
  display_name TEXT NOT NULL,
  nicename TEXT NOT NULL UNIQUE,             -- /author/<nicename>/
  role TEXT NOT NULL DEFAULT 'subscriber'
    CHECK (role IN ('subscriber','contributor','author','editor','administrator')),
  locale TEXT,                               -- admin UI language; NULL = option admin_language
  bio TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '',
  avatar_media_id INTEGER REFERENCES media(id) ON DELETE SET NULL,
  must_reset INTEGER NOT NULL DEFAULT 0,
  invited_at INTEGER,                        -- set by an invite, cleared when the person sets a password
  created_at INTEGER NOT NULL, last_login_at INTEGER, disabled_at INTEGER);
CREATE TABLE user_meta (                     -- keys: dashboard_layout, editor_prefs, dismissed_notices,
                                             --   admin_color_scheme ('system'|'light'|'dark', default system),
                                             --   command_recent (last 5 palette entries), <plugin>.<key>
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key TEXT NOT NULL, value TEXT NOT NULL,    -- JSON
  PRIMARY KEY (user_id, key)) WITHOUT ROWID;
CREATE TABLE sessions (
  id_hash BLOB PRIMARY KEY,                  -- sha256 of the cookie value; the value itself is never stored
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf_token TEXT NOT NULL,
  created_at INTEGER NOT NULL, last_seen_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
  reauth_until INTEGER,                      -- set by POST /auth/confirm-password
  ip TEXT, user_agent TEXT) WITHOUT ROWID;
CREATE INDEX sessions_user ON sessions(user_id);
CREATE TABLE auth_challenges (               -- a login waiting for a second factor
  id_hash BLOB PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kinds TEXT NOT NULL,                       -- JSON: challenge ids the user can answer
  remember INTEGER NOT NULL DEFAULT 0, next TEXT,
  attempts INTEGER NOT NULL DEFAULT 0, expires_at INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE login_throttle (
  key TEXT PRIMARY KEY,                      -- 'ip:<addr>' | 'user:<login lowercased>' | 'setup:<addr>'
  failures INTEGER NOT NULL, window_start INTEGER NOT NULL, locked_until INTEGER) WITHOUT ROWID;
CREATE TABLE reset_tokens (                  -- sha256 of the token; single use (14.3)
  token_hash BLOB PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'reset' CHECK (kind IN ('reset','invite')),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  used_at INTEGER,                           -- kept until expiry, so a second use answers 409 token_used
  expires_at INTEGER NOT NULL) WITHOUT ROWID;   -- reset: 24 h; invite: option invite_days
CREATE TABLE app_passwords (                 -- HTTP Basic on /api/v1 only (7.1, 14.11); at most 20 per user
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  hash TEXT NOT NULL,                        -- scrypt in the users.password_hash format; the password is shown once
  last_used_at INTEGER, last_ip TEXT,
  created_at INTEGER NOT NULL);
CREATE INDEX app_passwords_user ON app_passwords(user_id);

-- Languages ----------------------------------------------------------------------------------------
CREATE TABLE languages (                     -- content languages
  code TEXT PRIMARY KEY,                     -- /^[a-z]{2,3}(-[a-z0-9]{2,8})?$/: 'en','sv','nb','da','fi','is'
  locale TEXT NOT NULL,                      -- Intl locale 'sv-SE'
  name TEXT NOT NULL,                        -- native name 'Svenska'
  url_prefix TEXT NOT NULL UNIQUE,           -- 'sv'; not used for the default language
  public INTEGER NOT NULL DEFAULT 0,         -- 0 while it is being translated
  position INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID;
CREATE TABLE ui_languages (                  -- admin languages beyond the five shipped
  code TEXT PRIMARY KEY, added_at INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE string_translations (           -- UI string overrides from the Translations screen
  domain TEXT NOT NULL, lang TEXT NOT NULL, key TEXT NOT NULL,
  value TEXT NOT NULL,                       -- string, or JSON {one,other,...} when is_plural = 1
  is_plural INTEGER NOT NULL DEFAULT 0,
  source_hash TEXT NOT NULL,                 -- hash of the English source when saved ("changed in English")
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL, updated_at INTEGER NOT NULL,
  PRIMARY KEY (domain, lang, key)) WITHOUT ROWID;

-- Content ------------------------------------------------------------------------------------------
CREATE TABLE posts (
  id INTEGER PRIMARY KEY,
  type TEXT NOT NULL,                        -- post type registry: post, page, pattern, part, plugin types
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN
    ('auto-draft','draft','pending','scheduled','published','private','trash')),
  lang TEXT NOT NULL,                        -- a languages.code (checked by the app)
  translation_group TEXT NOT NULL,           -- uuid; a post without translations has a group of its own
  translated_from INTEGER,                   -- source post id when made as a translation
  translated_from_rev INTEGER,               -- source revision copied or last marked reviewed
  translated_from_hash TEXT,                 -- source content_hash at that time
  content_hash TEXT NOT NULL DEFAULT '',     -- 11.7
  author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  parent_id INTEGER REFERENCES posts(id) ON DELETE SET NULL,
  menu_order INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL DEFAULT '',
  slug TEXT NOT NULL DEFAULT '',             -- parts: '<theme>/<area>'
  excerpt TEXT NOT NULL DEFAULT '',
  doc TEXT NOT NULL DEFAULT '{"v":1,"blocks":[]}',
  content_text TEXT NOT NULL DEFAULT '',     -- plain text for search and excerpts; '' when password protected
  featured_media_id INTEGER REFERENCES media(id) ON DELETE SET NULL,
  layout TEXT NOT NULL DEFAULT 'default',    -- key of theme.json layouts
  password_hash TEXT,                        -- NULL = not protected
  comment_status TEXT NOT NULL DEFAULT 'open' CHECK (comment_status IN ('open','closed')),
  sticky INTEGER NOT NULL DEFAULT 0,
  comment_count INTEGER NOT NULL DEFAULT 0,  -- approved comments, kept by the comments code
  version INTEGER NOT NULL DEFAULT 1,        -- +1 on every save; If-Match
  published_at INTEGER,                      -- set when published or scheduled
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

CREATE TABLE post_meta (                     -- keys '<plugin-id>.<name>', registered with registerMetaFields
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  key TEXT NOT NULL, value TEXT NOT NULL,    -- JSON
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
CREATE TABLE autosaves (                     -- one per post and user, overwritten, never a revision
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  base_version INTEGER NOT NULL,
  title TEXT NOT NULL, excerpt TEXT NOT NULL, doc TEXT NOT NULL,
  meta TEXT NOT NULL DEFAULT '{}',           -- document fields and post_meta values, JSON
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
CREATE TABLE old_paths (                     -- 301 after a published post's path changes
  path TEXT PRIMARY KEY,                     -- '/sv/2026/12/old-slug/'
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE preview_tokens (
  token_hash BLOB PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('post','theme','template','part')),
  post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
  payload TEXT NOT NULL,                     -- JSON: unsaved doc and fields, or draft theme settings
  expires_at INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE pattern_usage (                 -- rebuilt for a post on each save
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  pattern_group TEXT NOT NULL,
  PRIMARY KEY (post_id, pattern_group)) WITHOUT ROWID;
CREATE INDEX pattern_usage_group ON pattern_usage(pattern_group);
CREATE TABLE templates (                     -- user templates and unsynced patterns; built-ins stay in files
  id INTEGER PRIMARY KEY,
  uuid TEXT NOT NULL UNIQUE,                 -- stable across export and import
  scope TEXT NOT NULL CHECK (scope IN ('page','post','pattern')),
  name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'general',
  doc TEXT NOT NULL,                         -- FolioDoc
  layout TEXT,                               -- suggested theme layout
  lang TEXT,                                 -- NULL = any language
  thumbnail_media_id INTEGER REFERENCES media(id) ON DELETE SET NULL,
  source TEXT NOT NULL DEFAULT 'user' CHECK (source IN ('user','import')),
  author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);

-- Taxonomies ---------------------------------------------------------------------------------------
CREATE TABLE terms (
  id INTEGER PRIMARY KEY,
  taxonomy TEXT NOT NULL,                    -- category | tag | plugin taxonomies
  name TEXT NOT NULL, slug TEXT NOT NULL,    -- in the default language
  description TEXT NOT NULL DEFAULT '',
  parent_id INTEGER REFERENCES terms(id) ON DELETE SET NULL,
  count INTEGER NOT NULL DEFAULT 0,          -- published posts in any language
  UNIQUE (taxonomy, slug));
CREATE INDEX terms_tree ON terms(taxonomy, parent_id);
CREATE TABLE term_translations (
  term_id INTEGER NOT NULL REFERENCES terms(id) ON DELETE CASCADE,
  taxonomy TEXT NOT NULL, lang TEXT NOT NULL,
  name TEXT NOT NULL, slug TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (term_id, lang), UNIQUE (taxonomy, lang, slug)) WITHOUT ROWID;

-- Media --------------------------------------------------------------------------------------------
CREATE TABLE media (
  id INTEGER PRIMARY KEY,
  author_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  attached_post_id INTEGER REFERENCES posts(id) ON DELETE SET NULL,   -- "Uploaded to"
  file TEXT NOT NULL UNIQUE,                 -- '2026/12/harbor-x7k2p9.jpg' under uploads/
  original_name TEXT NOT NULL,               -- display only
  mime TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('image','video','audio','document','other')),
  width INTEGER, height INTEGER, duration_ms INTEGER,
  filesize INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  sizes TEXT NOT NULL DEFAULT '{}',          -- {"thumbnail":{"file":"..","width":300,"height":300,"filesize":n},..}
  variants TEXT NOT NULL DEFAULT '{}',       -- {"large":{"image/webp":{"file":"..","filesize":n}},..} (plugins)
  title TEXT NOT NULL DEFAULT '', alt TEXT NOT NULL DEFAULT '',
  caption TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '',
  meta TEXT NOT NULL DEFAULT '{}',           -- plugin data keyed by plugin id
  focal_x REAL NOT NULL DEFAULT 0.5, focal_y REAL NOT NULL DEFAULT 0.5,   -- focal point, 0-1 (13.6)
  original_file TEXT,                        -- the untouched upload after the first edit; NULL = never edited
  edited_at INTEGER,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX media_list ON media(kind, created_at DESC);
CREATE INDEX media_sha ON media(sha256);
CREATE TABLE media_usage (                   -- rebuilt for a post on each save
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  media_id INTEGER NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, media_id)) WITHOUT ROWID;
CREATE INDEX media_usage_media ON media_usage(media_id);

-- Comments -----------------------------------------------------------------------------------------
CREATE TABLE comments (
  id INTEGER PRIMARY KEY,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  parent_id INTEGER REFERENCES comments(id) ON DELETE SET NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  author_name TEXT NOT NULL, author_email TEXT NOT NULL DEFAULT '', author_url TEXT NOT NULL DEFAULT '',
  author_ip TEXT NOT NULL DEFAULT '',        -- blanked after comments_ip_retention_days
  user_agent TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL,                     -- plain text, max 10,000 characters
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','spam','trash')),
  spam_reasons TEXT NOT NULL DEFAULT '[]',   -- JSON from the spam.check filter
  trash_prev_status TEXT,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX comments_post ON comments(post_id, status, created_at);
CREATE INDEX comments_status ON comments(status, created_at DESC);
CREATE INDEX comments_email ON comments(author_email, status);

-- Menus --------------------------------------------------------------------------------------------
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
  post_group TEXT,                           -- kind post: target translation group
  term_id INTEGER REFERENCES terms(id) ON DELETE CASCADE,   -- kind term
  object_type TEXT,                          -- kind post_type_archive: post type name
  url TEXT NOT NULL DEFAULT '',              -- kind custom; checked like any link (4.6)
  label TEXT NOT NULL DEFAULT '',            -- '' = target's title in the menu's language
  title_attr TEXT NOT NULL DEFAULT '',
  target TEXT NOT NULL DEFAULT '' CHECK (target IN ('','_blank')),
  rel TEXT NOT NULL DEFAULT '',              -- space-separated: nofollow sponsored
  classes TEXT NOT NULL DEFAULT '');
CREATE INDEX menu_items_tree ON menu_items(menu_id, parent_id, position);

-- Extensions ---------------------------------------------------------------------------------------
CREATE TABLE extensions (
  kind TEXT NOT NULL CHECK (kind IN ('plugin','theme')),
  id TEXT NOT NULL,                          -- /^[a-z0-9][a-z0-9-]{1,63}$/
  origin TEXT NOT NULL CHECK (origin IN ('bundled','installed')),
  version TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'inactive' CHECK (status IN ('inactive','active','error')),
  error TEXT, error_at INTEGER,              -- message and stack, max 4 KB
  loading INTEGER NOT NULL DEFAULT 0,        -- crash marker (9.4)
  sha256 TEXT, installed_at INTEGER, activated_at INTEGER,
  PRIMARY KEY (kind, id)) WITHOUT ROWID;
CREATE TABLE plugin_migrations (
  plugin_id TEXT NOT NULL, version INTEGER NOT NULL, name TEXT NOT NULL,
  sha256 TEXT NOT NULL, applied_at INTEGER NOT NULL,
  PRIMARY KEY (plugin_id, version)) WITHOUT ROWID;
CREATE TABLE plugin_kv (                     -- settings live under key '$settings', translations under '$settings:<lang>'
  plugin_id TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL,
  expires_at INTEGER, updated_at INTEGER NOT NULL,
  PRIMARY KEY (plugin_id, key)) WITHOUT ROWID;
CREATE TABLE plugin_records (                -- schemaless JSON collections (api.storage.collection)
  id INTEGER PRIMARY KEY,
  plugin_id TEXT NOT NULL, collection TEXT NOT NULL,
  data TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX plugin_records_coll ON plugin_records(plugin_id, collection, created_at);
CREATE TABLE plugin_errors (                 -- last 50 per plugin
  id INTEGER PRIMARY KEY, plugin_id TEXT NOT NULL, hook TEXT,
  message TEXT NOT NULL, stack TEXT, at INTEGER NOT NULL);
CREATE INDEX plugin_errors_plugin ON plugin_errors(plugin_id, at DESC);
CREATE TABLE tasks (                         -- recurring work, core and plugins
  owner TEXT NOT NULL,                       -- 'core' or a plugin id
  name TEXT NOT NULL,
  schedule TEXT NOT NULL,                    -- 'every:<seconds>' | 'daily:HH:MM' | 'weekly:<1-7>:HH:MM' (site timezone)
  next_run_at INTEGER NOT NULL,
  running_since INTEGER, last_run_at INTEGER,
  last_status TEXT CHECK (last_status IN ('ok','error','timeout')), last_error TEXT,
  PRIMARY KEY (owner, name)) WITHOUT ROWID;
CREATE TABLE jobs (                          -- one-off work with progress (bulk optimize, backups, imports)
  id INTEGER PRIMARY KEY,
  owner TEXT NOT NULL, kind TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','done','failed','cancelled')),
  progress INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0,
  message TEXT NOT NULL DEFAULT '',
  payload TEXT NOT NULL DEFAULT '{}', result TEXT, log TEXT NOT NULL DEFAULT '[]',
  cancel_requested INTEGER NOT NULL DEFAULT 0,
  run_after INTEGER,                         -- not started before this time (webhook retries, D67)
  lane TEXT NOT NULL DEFAULT 'default',      -- 'default': one at a time; 'webhooks': up to 4 next to it
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL, started_at INTEGER, finished_at INTEGER);
CREATE INDEX jobs_status ON jobs(status, created_at);
CREATE INDEX jobs_due ON jobs(lane, status, run_after);

-- Privacy (13.12) ----------------------------------------------------------------------------------
CREATE TABLE privacy_requests (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE,
  kind TEXT NOT NULL CHECK (kind IN ('export','erase')),
  status TEXT NOT NULL CHECK (status IN ('pending','confirmed','running','done','failed','expired')),
  confirm_hash BLOB, confirm_expires_at INTEGER, confirmed_at INTEGER,   -- sha256 of the 72 h confirm token
  skipped_confirmation INTEGER NOT NULL DEFAULT 0,
  requested_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  lang TEXT NOT NULL,                        -- the data subject's language for mails and export labels
  file TEXT,                                 -- '<id>-<random>.zip' under /data/privacy/
  download_hash BLOB, download_expires_at INTEGER,   -- sha256 of the 72 h download token
  result TEXT,                               -- JSON: per exporter or eraser counts, messages and errors
  error TEXT,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, finished_at INTEGER);
CREATE INDEX privacy_requests_email ON privacy_requests(email);
CREATE INDEX privacy_requests_status ON privacy_requests(status, created_at);
CREATE UNIQUE INDEX privacy_requests_open ON privacy_requests(email, kind)
  WHERE status IN ('pending','confirmed','running');
CREATE TABLE consent_log (                   -- consents tied to a person (form boxes, newsletter signups,
  id INTEGER PRIMARY KEY,                    --   privacy confirmations); written by api.consent.record
  at INTEGER NOT NULL,
  email TEXT COLLATE NOCASE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  source TEXT NOT NULL,                      -- 'core' or a plugin id
  purpose TEXT NOT NULL, granted INTEGER NOT NULL,
  policy_version INTEGER, lang TEXT NOT NULL);
CREATE INDEX consent_log_email ON consent_log(email);

-- Webhooks (13.13) ---------------------------------------------------------------------------------
CREATE TABLE webhooks (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL, url TEXT NOT NULL,
  secret TEXT NOT NULL,                      -- sealed with a key derived from site_secret, like secret settings
  events TEXT NOT NULL,                      -- JSON array of event names
  enabled INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE webhook_deliveries (            -- kept 14 days (core.webhook_deliveries_purge)
  id INTEGER PRIMARY KEY,
  webhook_id INTEGER NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
  delivery_id TEXT NOT NULL UNIQUE,          -- uuid, sent as X-Folio-Delivery
  event TEXT NOT NULL, payload TEXT NOT NULL,   -- the exact body that was signed
  attempt INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL CHECK (state IN ('pending','ok','retrying','failed')),
  status_code INTEGER, duration_ms INTEGER, error TEXT,
  response_excerpt TEXT,                     -- first 2 KB of the response body
  next_attempt_at INTEGER,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX webhook_deliveries_hook ON webhook_deliveries(webhook_id, created_at DESC);

-- Search -------------------------------------------------------------------------------------------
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
```

Rules kept in code rather than SQL:

- Deleting a post deletes menu items whose `post_group` has no remaining row.
- Deleting a category moves its posts to `default_category` and its children to its parent; the default category
  cannot be deleted.
- Deleting a comment re-parents its replies.
- A password-protected post stores `content_text = ''`, so search and feeds never show its body.
- With `/%postname%/` in the permalink structure, post slugs must also be unique against top-level page slugs of
  the same language. Clashes get `-2`, `-3`.

### 5.2 Migrations

Core migrations are TypeScript modules in `server/src/db/migrations/NNNN_name.ts`:

```ts
export const sql = `...`;                    // optional
export function up(db: Database): void {}    // optional, runs after sql in the same transaction
```

The runner (`db/migrate.ts`) runs at every start, before `listen()`:

1. Read `PRAGMA user_version`. If it is higher than the newest migration in the code, refuse to start: "This
   database was written by Folio <x> (schema 9). This version knows schema 7. Install <x> or newer, or restore
   backups/pre-migration-...".
2. If migrations are pending and the database is not new, write `db.backup('backups/pre-migration-<from>-<to>-
   <ts>.sqlite')` first. Keep the last 3.
3. Per migration: `PRAGMA foreign_keys=OFF`, `BEGIN`, apply `sql` and `up(db)`, `PRAGMA foreign_key_check` (any
   row aborts), insert into `schema_migrations`, `PRAGMA user_version=N`, `COMMIT`, `foreign_keys=ON`. A failure
   rolls back, logs the migration name and exits 1; the database stays on the old schema.
4. Column changes use SQLite's 12-step table rebuild. Migrations only move forward and are never edited after
   they are merged.

`scripts/check-migrations.mjs` (CI) fails when numbering has a gap or a duplicate (two sessions adding `0005` on
one day), when a merged migration's sha256 differs from `db/checksums.json`, or when a fresh database migrated to
the newest version differs from the committed `db/schema.sql`.

Block JSON versions are separate from SQL migrations: each block def has `version` and `migrations` (4.4),
applied when a document is read and when it is saved.

### 5.3 Plugin tables and migrations

- A plugin may create tables, indexes, triggers and FTS tables whose names start with
  `p_<plugin id with - replaced by _>_`, for example `p_redirects_rules`, `p_image_optimizer_queue`.
- Migrations are files `plugins/<id>/migrations/NNNN_<name>.sql`, applied in order when the plugin is activated
  and at every boot while it is active, each in its own transaction, recorded in `plugin_migrations`.
- The runner snapshots `sqlite_master` before and after each file. Every object that appeared, changed or
  disappeared must have a `name` and a `tbl_name` with the plugin's prefix. Anything else (a trigger on `posts`,
  an ALTER of a core table) rolls the migration back and sets the plugin's status to `error`.
- A changed checksum of an applied plugin migration also sets `error`.
- `POST /api/v1/plugins/:id/purge` drops every object with the prefix and deletes the plugin's rows in
  `plugin_kv`, `plugin_records`, `plugin_migrations`, `plugin_errors`, `tasks`, `jobs`, `post_meta` (keys
  `<id>.*`), `user_meta` (keys `<id>.*`) and `extensions`.
- Plugins reach their tables through `api.db` (9.6). They read core data through the API helpers, not SQL.
- Table names a bundled plugin uses are listed in `docs/plugins.md` under that plugin.

### 5.4 Options

`options.value` is JSON. Names are snake_case. Options marked "per language" may have rows in
`option_translations`; reads in a non-default language fall back to `options`.

| Name | Type | Default | Notes |
|---|---|---|---|
| `site_url` | origin, no trailing slash | the browser's origin during install | base of every absolute URL (canonical, hreflang, feeds, sitemaps, mail links), never the request's `Host` (while it is empty those links stay relative); `FOLIO_PUBLIC_URL` overrides it and locks the field (15.4) |
| `site_title` | string | set by the install wizard | per language |
| `site_tagline` | string | `''` | per language |
| `site_logo_media_id`, `site_icon_media_id` | int or null | null | |
| `admin_email` | string | install | |
| `timezone` | IANA name | `TZ` from the environment, else `UTC` | |
| `date_style`, `time_style` | `long medium short iso`, `short medium` | `long`, `short` | Intl presets (D28) |
| `week_start` | 0-6 | 1 | |
| `admin_language` | string | wizard language | users.locale overrides |
| `users_can_register`, `default_role` | bool, role | false, `subscriber` | |
| `update_check` | bool | true | daily check of `folio/package.json` on `main` (13.9); the toggle is on Settings > Updates (13.15) |
| `invite_days` | int 1-30 | 7 | how long an invite link stays valid (14.3) |
| `default_category` | term id | the "Uncategorized" term | |
| `default_layout` | string | `default` | |
| `front_page` | `posts` or `page` | `posts` | |
| `front_page_group`, `posts_page_group`, `privacy_page_group` | uuid or null | null | translation groups |
| `posts_per_page`, `feed_items` | int | 10, 10 | |
| `feed_full_text` | bool | true | |
| `search_engines_visible` | bool | true | false: noindex everywhere, robots `Disallow: /`, sitemaps 404 |
| `comments_default_open`, `comments_require_name_email`, `comments_registration` | bool | true, true, false | |
| `comments_close_after_days` | int | 0 (never) | |
| `comments_threaded`, `comments_thread_depth` | bool, 2-10 | true, 5 | |
| `comments_per_page`, `comments_order` | int, `asc desc` | 50, `asc` | |
| `comments_moderation` | `all first_time none` | `first_time` | |
| `comments_max_links` | int | 2 | more links hold the comment |
| `comments_hold_words`, `comments_block_words` | string[] | [] | block words send to trash |
| `comments_ip_retention_days` | int | 30 | |
| `avatars` | `initials none` | `initials` | no Gravatar |
| `media_max_px`, `media_jpeg_quality`, `media_year_month_folders` | int, int, bool | 2560, 82, true | |
| `permalink_structure` | string | `/%year%/%monthnum%/%postname%/` | tags `%year% %monthnum% %day% %postname% %post_id% %category%` |
| `category_base`, `tag_base` | string | `category`, `tag` | |
| `default_language` | code | wizard choice | |
| `missing_translation` | `fallback 404` | `fallback` | |
| `browser_language_redirect` | bool | false | 11.9 |
| `previous_default_language` | code or null | null | |
| `revisions_keep`, `trash_days` | int, int 1-365 | 50, 30 | `revisions_keep` -1 keeps all; `trash_days` is "Empty trash after [n] days" on Settings > Writing and also applies to media in the trash (13.10) |
| `active_theme` | theme id | `base`, or the starter site's theme | |
| `theme_settings:<theme id>` | object | `{}` | values of theme.json settings |
| `menu_locations` | `{location: menu translation group}` | `{}` | |
| `mail_from_name`, `mail_from_address` | string | `''` (site title, admin_email) | |
| `site_secret` | base64, 32 bytes | made at first start | never in an API response, export or log |
| `cache_epoch` | int | 0 | bumped by `folio cache clear`; core and the cache plugin compare it on each request and drop what they cached before it |
| `demo_content_at` | int or null | null | internal: when the demo seed, `folio demo` or the wizard's "Load demo posts" added the demo content (15.4); while it is set, `folio demo` adds nothing |
| `installed_at`, `update_available`, `update_last_request_at`, `update_last_seen_run` | int, object, int, string | | internal: install time, the last check result `{version, checkedAt}`, the time of the last Update now (for the 10 min limit) and the id of the last finished run reported through `update.finished` (13.15) |

Plugin settings are not options: they live in `plugin_kv` under `$settings` (9.4).

## 6. Roles and capabilities

Defined once in `@folio/shared/caps` and used by the server (which always enforces) and the admin (which hides
what a user cannot do). Roles are fixed in v1; plugins add capabilities and grant them to existing roles.

### 6.1 Primitive capabilities by role

Each role has everything of the role to its left.

| Capability | Subscriber | Contributor | Author | Editor | Administrator |
|---|---|---|---|---|---|
| `read` | x | x | x | x | x |
| `edit_posts`, `delete_posts` | | x | x | x | x |
| `upload_files`, `publish_posts`, `edit_published_posts`, `delete_published_posts` | | | x | x | x |
| `edit_others_posts`, `delete_others_posts`, `read_private_posts`, `edit_private_posts`, `delete_private_posts` | | | | x | x |
| `edit_pages`, `edit_others_pages`, `edit_published_pages`, `publish_pages`, `delete_pages`, `delete_others_pages`, `delete_published_pages`, `read_private_pages`, `edit_private_pages`, `delete_private_pages` | | | | x | x |
| `manage_categories`, `moderate_comments`, `edit_templates`, `manage_translations` | | | | x | x |
| `unfiltered_html` (D10) | | | | | x |
| `edit_theme_options`, `switch_themes`, `install_themes`, `delete_themes` | | | | | x |
| `activate_plugins`, `install_plugins`, `delete_plugins` | | | | | x |
| `list_users`, `create_users`, `edit_users`, `delete_users`, `promote_users` | | | | | x |
| `manage_options`, `import`, `export` | | | | | x |
| `export_others_personal_data`, `erase_others_personal_data` (Tools > Privacy, 13.12) | | | | | x |
| `update_core` (Settings > Updates, 13.15) | | | | | x |

- `FOLIO_DISALLOW_UNFILTERED_HTML=1` removes `unfiltered_html` from everyone.
- `install_plugins`, `install_themes`, `delete_plugins` and `delete_themes` also need `FOLIO_ALLOW_FILE_MODS=1`
  (D23). Activation does not.
- Plugin capabilities come from the manifest (`"capabilities": {"forms_view_submissions": ["administrator",
  "editor"]}`). A name carries the plugin id with hyphens as underscores, either as a prefix and an underscore
  (`forms_view_submissions`) or after `use_` (`use_ai_assistant`); `scripts/check-plugins.mjs` checks it. They
  disappear when the plugin is inactive.
- Filter `user.capabilities` may add or remove capabilities per user (9.7). A plugin whose roles are a setting
  grants its capability this way: ai-assistant adds `use_ai_assistant` for the roles chosen in its settings
  (default administrator, editor and author).
- The new core capabilities (`export_others_personal_data`, `erase_others_personal_data`, `update_core`) are
  administrator only, and no filter may grant them to a role below administrator (`user.capabilities` results
  for them are ignored for non-administrators).

### 6.2 Post type capability mapping

`registerPostType({capabilityType})` takes `'post'` or `'page'`; the type then uses that set of capabilities.

| Post type | Capability set |
|---|---|
| `post` and plugin types with `capabilityType: 'post'` | `*_posts` |
| `page` and plugin types with `capabilityType: 'page'` | `*_pages` |
| `pattern` (synced patterns) | `edit_templates` for every action |
| `part` (template parts) | `edit_theme_options` for every action |

### 6.3 Meta capabilities (`mapMetaCap(cap, user, object)`)

| Meta capability | Needs |
|---|---|
| `edit_post(p)` | Own post: `edit_published_*` if published or scheduled, else `edit_*`. Another user's: `edit_others_*`, plus `edit_published_*` if published, plus `edit_private_*` if private |
| `delete_post(p)` | Same pattern with `delete_*` |
| `read_post(p)` | Published and public: anyone (a password-protected body still needs the password). Private: the author or `read_private_*`. Draft, pending, scheduled: `edit_post(p)` |
| `publish_post(p)` | `publish_*`. A save that asks for published, scheduled or private without it becomes `pending` (as WordPress does) |
| `edit_comment(c)` | `edit_post(c.post)`; a status change also needs `moderate_comments` |
| `edit_user(u)` | Self, or `edit_users`. Changing a role needs `promote_users`; nobody changes their own role |
| `delete_user(u)` | `delete_users`; never self; never the last administrator |
| `assign_term(t)` | `edit_posts`. Creating a tag needs `edit_posts`; creating a category needs `manage_categories` |
| `edit_term(t)`, `delete_term(t)` | `manage_categories` (plugin taxonomies name their own capability) |
| `edit_media(m)`, `delete_media(m)` | Own upload: `upload_files`; another user's: `edit_others_posts` / `delete_others_posts` |
| `edit_part(area)` | `edit_theme_options` |
| `use_plugin_page(page)` | The capability the page declares |

`can(user, cap, object?)` resolves meta capabilities through `mapMetaCap`, then applies the `caps.map_meta`
filter. Every API route names its capability in the tables of section 7; a route without one does not pass review.

## 7. REST API

### 7.1 Conventions

- Base path `/api/v1`. JSON request and response bodies, camelCase fields, timestamps as Unix milliseconds.
- Authentication: the session cookie (`folio_sid`, or `__Host-folio_sid` over HTTPS). `GET /api/v1/session`
  returns the CSRF token, which the admin keeps in memory.
- Every `POST`, `PUT`, `PATCH` and `DELETE` under `/api` needs the header `X-Folio-CSRF` equal to the session's
  token, and an `Origin` (when present) equal to the site origin (`site_url`, 15.4) or to the request's own
  scheme and `Host`; `Sec-Fetch-Site: cross-site` is refused. Login, register, lost-password and reset (no
  session yet) are checked by Origin alone. Multipart uploads need the header too. GET never changes state.
- JSON routes accept only `Content-Type: application/json` (`express.json({limit: '2.5mb'})`). Every body,
  query and param goes through a zod schema in the route module.
- Lists return `{items, total, page, perPage}`; `?page=1&perPage=20`, `perPage` at most 100.
- Saves of versioned objects (posts, parts) send `If-Match: <version>`; a stale version gets 409.
- `?context=edit` returns raw editable fields and needs the edit capability on each item; the default `view`
  returns what a reader may see.
- Error messages are translated into the user's admin language (or `Accept-Language` without a session).
- HTTPS: when the public URL (`FOLIO_PUBLIC_URL`, else the locked `site_url`) is https, a request to `/admin`,
  `/api/v1/auth/*` or `/install` that arrives over plain http (after any trusted proxy headers, 15.4) gets a 308 to
  the same path on the public URL (14.3).
- Streams (`text/event-stream`, 12.15) send `Cache-Control: no-store` and `X-Accel-Buffering: no`, and a comment
  line every 15 s, so nginx and Caddy pass them through unbuffered.

Application passwords (D61, 14.11):

- `Authorization: Basic base64(login:password)` with an application password is accepted on `/api/v1` only, and
  never on `/admin`, the site, `/install` or `/_folio`.
- When an `Authorization` header is present, the session cookie is ignored, and no CSRF, `Origin` or
  `Sec-Fetch-Site` check applies; the request acts as that user with that user's capabilities.
- A failure answers 401 `invalid_app_password` with `WWW-Authenticate: Basic realm="Folio API"`, and only when the
  header was sent; a request without credentials keeps the plain 401 `unauthenticated`.
- Routes that need a recent confirm-password (14.3), application password management, password and email
  changes and 2FA enrollment refuse Basic with 403 `session_required`.
- Over plain http, Basic is accepted only from private addresses (loopback, RFC 1918, fc00::/7).
- A verified password is cached in memory for 10 min under sha256(login:password); revoking clears the entry, so
  a revoke takes effect on the next request. Failures count on the same `login_throttle` keys as logins (7.6).
- Filter `auth.app_passwords_allowed` (9.7) can refuse Basic for a user (the security plugin's setting).

### 7.2 Error format

```json
{ "error": {
    "code": "validation_failed",
    "message": "Heading level must be between 1 and 6.",
    "status": 422,
    "requestId": "r_8f2k1x",
    "details": [ { "path": "doc.blocks[3].attrs.level", "message": "Must be 6 or less", "blockId": "b_k3j9x0q2ma" } ]
} }
```

| Status | Codes |
|---|---|
| 400 | `bad_request`, `invalid_json` |
| 401 | `unauthenticated`, `login_failed` (always "Wrong login or password"), `challenge_failed`, `invalid_app_password` |
| 403 | `forbidden`, `csrf_failed`, `origin_mismatch`, `file_mods_disabled`, `password_confirmation_required`, `session_required` (an application password on a route that needs a session) |
| 404 | `not_found` |
| 409 | `conflict` (stale version; `details` hold the current version, time and user), `exists`, `in_use` (with usage), `token_used` (a reset or invite token already used), `update_running`, `not_editable` (media edit on a type other than JPEG, PNG or WebP), `last_admin` (a change that would leave no active administrator) |
| 410 | `token_expired` (reset, invite, privacy confirm or download token past its time) |
| 413 | `payload_too_large` |
| 415 | `unsupported_media_type` |
| 422 | `validation_failed`, `embed_provider_not_allowed`, `link_not_allowed`, `image_too_large` |
| 423 | `locked` (`details`: `lockedBy`, `since`) |
| 429 | `rate_limited` (with `Retry-After`) |
| 500 | `internal` (stack trace in the log only), `plugin_error` |
| 501 | `not_implemented` (a route or module stub of a later phase; `vars`: `phase`, the phase that builds it, such as `P2`) |
| 503 | `not_installed`, `maintenance` |
| 507 | `insufficient_storage` |

Save responses may carry `warnings: [{code, message, blockId?}]` (for example `html_sanitized`,
`machine_translation_failed`) next to a 200.

`message` texts are translated on the server into the requester's admin language (7.1): `error.message` from the
admin key `server.errors.<code>`, `details[].message` from `server.validation.<zod issue code>` through
`zodIssueMessage(issue, t)` in `@folio/shared/fields`, which the admin's `SchemaForm` also uses, so a field shows
the same text before and after a round trip. A plugin's `HttpError` or `ValidationError` whose message is a key
in its own domain is translated the same way, with its `vars` (9.6); a message starting with `=` is sent as
written.

### 7.3 Shapes

```ts
type PostStatus = 'auto-draft' | 'draft' | 'pending' | 'scheduled' | 'published' | 'private' | 'trash';
interface PostSummary {
  id: number; type: string; status: PostStatus; lang: string; translationGroup: string;
  title: string; slug: string; link: string; authorId: number | null; authorName: string;
  parentId: number | null; menuOrder: number; featuredMediaId: number | null;
  sticky: boolean; hasPassword: boolean; commentCount: number;
  publishedAt: number | null; updatedAt: number; version: number;
  terms: Record<string, number[]>;                      // taxonomy -> term ids
  translations: { lang: string; postId: number; status: PostStatus; outdated: boolean }[];
  lockedBy: { id: number; name: string } | null;
}
interface Post extends PostSummary {
  excerpt: string; doc: FolioDoc; layout: string; commentStatus: 'open' | 'closed';
  meta: Record<string, unknown>; translatedFrom: number | null; outdated: boolean; createdAt: number;
}
interface PostInput {                                   // PATCH: every field optional
  title?: string; slug?: string; status?: PostStatus; publishedAt?: number | null; excerpt?: string;
  doc?: FolioDoc; authorId?: number; parentId?: number | null; menuOrder?: number;
  featuredMediaId?: number | null; layout?: string; commentStatus?: 'open' | 'closed'; sticky?: boolean;
  password?: string | null;                             // null removes protection
  terms?: Record<string, number[]>; meta?: Record<string, unknown>; saveReason?: 'restore';
}
interface Media {
  id: number; kind: 'image' | 'video' | 'audio' | 'document' | 'other'; mime: string; url: string;
  originalName: string; width: number | null; height: number | null; filesize: number;
  sizes: Record<string, { url: string; width: number; height: number }>;
  title: string; alt: string; caption: string; description: string;
  focal: { x: number; y: number };                      // 0-1 (13.6)
  edited: boolean;                                      // true once cropped, rotated or flipped (original kept)
  authorId: number | null; attachedPostId: number | null; usage?: { postId: number; title: string }[];
  createdAt: number;
}
// Read shapes the plugin API helpers return (9.6); Role comes from @folio/shared/caps
interface User { id: number; login: string; email: string; displayName: string; nicename: string; role: Role;
                 locale: string | null; createdAt: number; lastLoginAt: number | null; disabledAt: number | null;
                 invitedAt: number | null }        // set while an invite is pending (13.1 Users)
// Revision compare (12.11); BlockDiff is computed by diffDocs in @folio/shared/schema
interface RevisionMeta { id: number | 'current'; reason: 'save' | 'publish' | 'restore' | 'import' | 'current';
                         authorId: number | null; authorName: string; createdAt: number }
interface BlockDiff {
  id: string; type: string;
  status: 'added' | 'removed' | 'changed' | 'moved' | 'same';
  fromPath?: string; toPath?: string;                   // 'Columns > Column 2 > 3' style paths for moves
  words?: Array<{ op: 'eq' | 'ins' | 'del'; text: string }>;     // text changes, word level (jsdiff)
  attrs?: Array<{ name: string; from: unknown; to: unknown }>;    // attribute changes ('alt', 'level')
}
// Settings > Updates (13.15); written by the host helper to /data/update/status.json
interface UpdateStatus {
  state: 'idle' | 'running' | 'done' | 'rolled_back' | 'failed';
  step: 'backup' | 'pull' | 'build' | 'restart' | 'health' | 'rollback' | null;
  message: string; log: string[];                       // the last 100 lines
  id: string | null;                                    // the request id it answers
  from: string | null; to: string | null;               // versions
  started: number | null; finished: number | null;
  helper: true; hello: number;                          // the helper's last --hello time
}
interface Term { id: number; taxonomy: string; lang: string; name: string; slug: string; description: string;
                 parentId: number | null; count: number }          // name, slug, description in `lang`
interface Language { code: string; locale: string; name: string; urlPrefix: string; public: boolean;
                     position: number; isDefault: boolean }
interface PostQuery {
  type?: string | string[];                // default 'post'
  status?: PostStatus | PostStatus[];      // default 'published'
  lang?: string;                           // default: the language being rendered, else the default language
  ids?: number[]; groups?: string[]; exclude?: number[]; slug?: string;
  parentId?: number | null; authorId?: number | number[];
  terms?: { taxonomy: string; ids: number[]; op?: 'in' | 'and' | 'not' }[];
  search?: string;                         // FTS as in 13.8
  year?: number; month?: number; day?: number;
  stickyFirst?: boolean;
  orderBy?: 'date' | 'title' | 'modified' | 'menu_order' | 'relevance' | 'id'; order?: 'asc' | 'desc';
  limit?: number; offset?: number;         // limit 1-100, default posts_per_page
}
interface MediaQuery {
  kind?: Media['kind'] | Media['kind'][]; mime?: string[]; search?: string; attachedPostId?: number;
  afterId?: number; order?: 'asc' | 'desc'; limit?: number; offset?: number;   // limit 1-200, default 50
}
interface Me {
  id: number; login: string; email: string; displayName: string; role: Role; locale: string;
  caps: string[]; avatarUrl: string | null;
  colorScheme: 'system' | 'light' | 'dark';             // user_meta admin_color_scheme (13.17)
}
```

`User`, `Post`, `PostSummary`, `PostInput`, `Term`, `Media`, `MediaQuery` and `Language` (the `ContentLanguage`
of `@folio/shared/lang`) are types in `@folio/shared/hooks`, next to the payload shapes of the hooks (9.7), and
`@folio/plugin-api` re-exports them. W4, W5 and W8 import them from there and do not define their own copies.

### 7.4 Routes

Capabilities name section 6 entries; "public" means no session needed.

Session and auth (`api/auth.ts`, W3):

| Method | Path | Capability | Request -> response |
|---|---|---|---|
| GET | `/api/v1/install/status` | public | -> `{installed}` |
| GET | `/api/v1/session` | public | -> `{user: Me \| null, csrf: string \| null, adminLanguage}` |
| POST | `/api/v1/auth/login` | public, throttled | `{login, password, remember}` -> `{user}` or `{challenge: {id, kinds: [{id, label, fields}]}}` |
| POST | `/api/v1/auth/challenge` | public, throttled | `{challengeId, kind, values}` -> `{user}` |
| POST | `/api/v1/auth/logout` | read | -> 204 |
| POST | `/api/v1/auth/register` | public when `users_can_register`, 5/h per IP | `{login, email, displayName, password}` -> 201 `{user}` |
| POST | `/api/v1/auth/lost-password` | public, 5/h per IP | `{login}` where `login` is a login or an email address -> 204 always, whether or not the account exists; mails a reset link when a transport is active |
| GET | `/api/v1/auth/token/:token` | public, 10/min per IP | -> `{kind: 'reset' \| 'invite', login, displayName}`; 410 `token_expired`, 409 `token_used` |
| POST | `/api/v1/auth/reset` | public with a token | `{token, password}` for both kinds. Reset -> 204 and ends the user's other sessions; invite -> `{user}`, clears `invited_at` and signs the person in. 410 `token_expired`, 409 `token_used` |
| POST | `/api/v1/auth/confirm-password` | read | `{password}` -> `{until}` (sets `sessions.reauth_until`, 5 min) |
| POST | `/api/v1/heartbeat` | read | `{locks: number[]}` -> `{locks: Record<id, {ok: true} \| {lockedBy: {id, displayName, avatarUrl}, since, takenOver: boolean}>, pendingComments, notices}`; `takenOver` is true when this user held the lock and someone took it over (12.10) |

Content (`api/posts.ts`, `api/revisions.ts`, `api/search.ts`, `api/embed.ts`, W4):

| Method | Path | Capability | Request -> response |
|---|---|---|---|
| GET | `/api/v1/post-types`, `/api/v1/taxonomies` | edit_posts | -> registries (names, labels, supports, capabilityType, taxonomies, hierarchical) |
| GET | `/api/v1/posts` | public for published; other statuses need `edit_*` of the type | `?type&status&lang&author&term&search&parent&sticky&translationGroup&orderBy&order&page&perPage&counts` -> list of `PostSummary`. `search` leaves out password-protected posts the user may not edit (`edit_post`), as the site search does: their excerpt is indexed but hidden. On a draft, pending, scheduled or trashed post that the user may list but not edit, `search` matches the title only, never the text or excerpt (`read_post`, 6.3), so the words of someone else's draft cannot be probed by prefix. `type=page` adds `frontPageGroup`: the translation group of the page set as the front page, or null when the front page lists the posts (the "Front page" label of 13.4). `counts=1` adds `counts`: for a signed-in user, the number of posts of the type (in `lang` when given, else in every language) in each status they may see, plus `all` and `mine` (the status views of 13.4 and the counts of the dashboard) |
| POST | `/api/v1/posts` | `edit_*` of the type | `{type, lang?, title?, doc?, templateId?, parentId?}` -> 201 `Post` (status `auto-draft`) |
| GET | `/api/v1/posts/:id` | read_post (edit_post with `context=edit`) | -> `Post` plus, in edit context, `autosave: {...} \| null` and `lock` |
| PATCH | `/api/v1/posts/:id` | edit_post (+ publish_post when publishing) | `If-Match` + `PostInput` -> `{post, revisionId, warnings}`; 409, 422 |
| DELETE | `/api/v1/posts/:id` | delete_post | `?force=1` deletes, else trash -> 204 |
| POST | `/api/v1/posts/:id/restore` | delete_post | -> `Post` (previous status back) |
| POST | `/api/v1/posts/:id/duplicate` | edit_post and `edit_*` of the type | -> 201 `Post` (draft, new block ids, title + " (copy)") |
| PUT | `/api/v1/posts/:id/autosave` | edit_post | `{baseVersion, title, excerpt, doc, meta}` -> 204 |
| DELETE | `/api/v1/posts/:id/autosave` | edit_post | -> 204 |
| POST | `/api/v1/posts/:id/lock` | edit_post | `{takeover?: boolean}` -> 200 `{expiresAt}` (free, own or taken over); a lock held by someone else without `takeover` -> 423 `{lockedBy, since}`. Expiry 60 s after the last heartbeat (D48) |
| DELETE | `/api/v1/posts/:id/lock` | edit_post | -> 204 |
| GET | `/api/v1/posts/:id/revisions` | edit_post | -> `[{id, reason, authorName, createdAt, stats: {added, removed, changed, moved}}]` |
| GET | `/api/v1/posts/:id/revisions/compare` | edit_post | `?from=<revisionId\|current>&to=<revisionId\|current>` -> `{from: RevisionMeta, to: RevisionMeta, diff: BlockDiff[], title: {from, to}, excerpt: {from, to}}` (7.3); 404 when either revision belongs to another post |
| GET | `/api/v1/revisions/:id` | edit_post of its post | -> `{id, postId, title, excerpt, doc, meta, createdAt}` |
| POST | `/api/v1/posts/:id/preview` | edit_post | `{title, excerpt, doc, meta, layout}` -> `{url, expiresAt}` (1 h) |
| POST | `/api/v1/posts/bulk` | per item | `{ids, action: 'trash' \| 'restore' \| 'delete' \| 'status' \| 'terms' \| 'author', value?}` -> `{done, failed: [{id, error}]}`; at most 500 ids; `status` with `published` or `draft` checks publish_post per item; `terms` value `{taxonomy, add?: number[], remove?: number[]}` |
| PUT | `/api/v1/posts/order` | edit_others_pages (or `edit_others_*` of the type) | `[{id, parentId, menuOrder}]` -> 204 |
| POST | `/api/v1/posts/:id/analyze/:panel` | edit_post | `{title, excerpt, doc, meta, slug, featuredMediaId}` (unsaved state) -> `Analysis` (9.6) |
| GET | `/api/v1/slugs/check` | edit_posts | `?type&lang&slug&parentId&exclude` -> `{available, suggestion}` |
| GET | `/api/v1/search` | edit_posts | `?q&lang&type` -> `[{id, type, title, link, lang, translationGroup}]` (link picker) |
| GET | `/api/v1/search/admin` | read | `?q` (at least 2 characters) -> `{posts: [{id, type, title, status, editUrl}], media: [{id, title, thumbUrl}], users: [{id, displayName, login}]}`, up to 5 each, filtered per item by edit_post, upload_files and list_users (command palette, 13.17) |
| GET | `/api/v1/embed/resolve` | edit_posts | `?url` -> `{provider, embedId, src, aspect}` or 422; covers the map providers (4.5) |
| POST | `/api/v1/sanitize` | edit_posts | `{html}` -> `{html}` (html block preview, `post` policy) |
| GET | `/api/v1/editor/context` | edit_posts | `?lang` -> `{site: {title, tagline, logo, icon, homeUrl}, menus: {[location]: MenuItemNode[]}, languages, socialDefaults, features: {tokens, blockRender, users}}` (client-side rendering of site blocks, 12.6). `features` is true for each route the server serves (`GET /tokens`, `POST /blocks/render`, `GET /users`); the editor makes no request for one that is false or missing, so a phase that still answers it with 501 shows no failed request. In phase 1 all three are false (`EDITOR_FEATURES` in `server/src/api/posts.ts`; a test checks each flag against the route's answer) |

Taxonomies (`api/terms.ts`, W4):

| Method | Path | Capability | Request -> response |
|---|---|---|---|
| GET | `/api/v1/terms` | public | `?taxonomy&parent&search&hideEmpty&lang&page&perPage` -> list of `{id, taxonomy, name, slug, description, parentId, count, link}` |
| POST | `/api/v1/terms` | assign_term / manage_categories (6.3) | `{taxonomy, name, slug?, parentId?, description?}` -> 201 |
| PATCH, DELETE | `/api/v1/terms/:id` | edit_term, delete_term | PATCH `{name?, slug?, parentId?, description?}` |
| GET, PUT | `/api/v1/terms/:id/translations` | edit_term | `{[lang]: {name, slug, description}}` |
| POST | `/api/v1/terms/bulk` | delete_term per item | `{ids, action: 'delete'}` -> `{done, failed: [{id, error}]}`; at most 500 ids |

Media (`api/media.ts`, W5):

| Method | Path | Capability | Request -> response |
|---|---|---|---|
| GET | `/api/v1/media` | upload_files | `?kind&month&search&attachedTo&ids&page&perPage` -> list of `Media` |
| POST | `/api/v1/media` | upload_files | multipart field `file` plus `title?`, `alt?`, `attachTo?` -> 201 `Media`; 413, 415, 422, 507 |
| GET | `/api/v1/media/:id` | upload_files | -> `Media` with `usage`; a post the caller may not read (`read_post`) is listed with its id and an empty title, here and in the 409 `in_use` of `DELETE` |
| PATCH | `/api/v1/media/:id` | edit_media | `{title?, alt?, caption?, description?, attachedPostId?, focal?: {x, y}}` -> `Media`; a focal change queues regeneration of the cropped sizes |
| DELETE | `/api/v1/media/:id` | delete_media | `?force=1`; without it 409 `in_use` when used -> 204 |
| POST | `/api/v1/media/:id/edit` | edit_media | `{rotate?: 0 \| 90 \| 180 \| 270, flip?: 'h' \| 'v' \| null, crop?: {x, y, width, height} \| null}` (crop in pixels of the current image, after rotate) -> `Media`; JPEG, PNG and WebP only, else 409 `not_editable`; a crop box outside the image is a 422 (13.6) |
| POST | `/api/v1/media/:id/restore-original` | edit_media | -> `Media`; 409 `not_editable` when there is no `original_file` |
| POST | `/api/v1/media/bulk` | per item: edit_media or delete_media | `{ids, action: 'trash' \| 'restore' \| 'delete' \| 'attach', value?}` (`attach`: a post id or null) -> `{done, failed: [{id, error}]}`; at most 500 ids |
| POST | `/api/v1/media/regenerate` | manage_options | `{ids?}` -> 202 `{jobId}` |

Comments (`api/comments.ts`, W7):

| Method | Path | Capability | Request -> response |
|---|---|---|---|
| GET | `/api/v1/comments` | public for approved; other statuses moderate_comments | `?status&post&search&page&perPage` -> list of `{id, postId, postTitle, parentId, authorName, authorEmail (moderators only), authorUrl, content, status, spamReasons, createdAt}` |
| POST | `/api/v1/comments` | read (admin replies, logged-in readers) | `{postId, parentId?, content}` -> 201 |
| PATCH | `/api/v1/comments/:id` | edit_comment (+ moderate_comments for status) | `{content?, status?}` |
| DELETE | `/api/v1/comments/:id` | edit_comment | `?force=1` deletes, else trash |
| POST | `/api/v1/comments/bulk` | moderate_comments | `{ids, action: 'approve' \| 'unapprove' \| 'spam' \| 'not-spam' \| 'trash' \| 'restore' \| 'delete'}` |

Users (`api/users.ts`, W3):

| Method | Path | Capability | Request -> response |
|---|---|---|---|
| GET | `/api/v1/users` | list_users; `?who=authors` needs edit_posts and returns `{id, displayName}` only | `?role&search&page&perPage` |
| POST | `/api/v1/users` | create_users | `{login, email, displayName, role, password?}` -> 201 `{user, mailed: boolean, link?: string}`; without a password it creates an invite (`password_hash` NULL) and mails it when a transport is active, else returns the link |
| POST | `/api/v1/users/invite` | create_users (role needs promote_users) | `{email, role, displayName?, login?}` -> 201 `{user, mailed: boolean, link?: string}`; `link` only when no mail transport is active; login defaults to the part of the email before `@`, made unique. Mounted before `/users/:id` |
| POST | `/api/v1/users/:id/invite` | create_users | -> `{mailed, link?, expiresAt}`; resends the invite and replaces the old token |
| DELETE | `/api/v1/users/:id/invite` | create_users | -> 204; revokes the invite (deletes its token) and deletes the user when they have no content |
| POST | `/api/v1/users/bulk` | per item: promote_users, edit_user or delete_user | `{ids, action: 'role' \| 'disable' \| 'enable' \| 'delete', value?, reassignTo?}` -> `{done, failed: [{id, error}]}`; at most 500 ids; a request that would leave no active administrator fails as a whole with 409 `last_admin` |
| GET, PATCH | `/api/v1/users/me` | read | `{displayName?, email?, bio?, url?, locale?, avatarMediaId?, password?: {current, next}}` |
| GET, PUT | `/api/v1/users/me/prefs/:key` | read | keys `dashboard_layout`, `editor_prefs`, `dismissed_notices`, `admin_color_scheme`, `command_recent` |
| GET | `/api/v1/users/me/app-passwords` | read | -> `[{id, name, createdAt, lastUsedAt, lastIp}]` |
| POST | `/api/v1/users/me/app-passwords` | read, a recent confirm-password, session only | `{name}` -> 201 `{id, name, password}`; the password is shown once as four groups of four (14.11); at most 20 per user |
| DELETE | `/api/v1/users/me/app-passwords/:id`, `/api/v1/users/me/app-passwords` | read, session only | revoke one, or all -> 204 |
| GET | `/api/v1/users/:id/app-passwords` | edit_user | -> as for `me` |
| DELETE | `/api/v1/users/:id/app-passwords/:pid`, `/api/v1/users/:id/app-passwords` | edit_user, session only | revoke one, or all -> 204 |
| GET, PATCH | `/api/v1/users/:id` | edit_user (role needs promote_users) | as `/users/me` plus `role`, `disabled`; demoting or disabling the last active administrator is 409 `last_admin` |
| DELETE | `/api/v1/users/:id` | delete_user | `?reassign=<userId>` moves their content |
| POST | `/api/v1/users/:id/logout-everywhere` | edit_user | -> 204 |
| POST | `/api/v1/users/:id/reset-link` | edit_users | -> `{url, expiresAt}` (24 h) |

Appearance (`api/menus.ts`, `api/themes.ts`, `api/customize.ts`, W6; `api/parts.ts`, W11):

| Method | Path | Capability | Request -> response |
|---|---|---|---|
| GET | `/api/v1/menus` | edit_theme_options | `?lang` -> `[{id, name, slug, lang, translationGroup, locations}]` |
| POST | `/api/v1/menus` | edit_theme_options | `{name, lang}` -> 201 |
| GET, PATCH, DELETE | `/api/v1/menus/:id` | edit_theme_options | GET -> `{menu, items: MenuItemNode[]}` |
| PUT | `/api/v1/menus/:id/items` | edit_theme_options | `{items: MenuItemNode[]}` (whole tree, one transaction) |
| POST | `/api/v1/menus/:id/translations` | edit_theme_options | `{lang}` -> 201 copy in that language |
| GET, PUT | `/api/v1/menu-locations` | edit_theme_options | `{[location]: menuTranslationGroup \| null}` |
| GET | `/api/v1/theme` | edit_posts | -> active theme for the editor: `{id, parent, tokens, layouts, areas, menuLocations, settings, cssUrls}` |
| GET | `/api/v1/themes` | switch_themes | -> `[{id, name, version, parent, description, screenshotUrl, origin, active, error}]` |
| POST | `/api/v1/themes/:id/activate` | switch_themes | `{copyParts?: boolean}` -> `{active}` |
| POST | `/api/v1/themes` | install_themes | zip -> 201 `{id, version, replaced}` |
| DELETE | `/api/v1/themes/:id` | delete_themes | installed, inactive, not a parent of an installed theme |
| GET, PUT | `/api/v1/customize` | edit_theme_options | GET -> `{sections, fields, values}`; PUT `{values, identity?: {siteTitle, siteTagline, logoMediaId, iconMediaId}, homepage?: {frontPage, frontPageGroup, postsPageGroup}}` |
| POST | `/api/v1/customize/preview` | edit_theme_options | `{values, identity?, homepage?}` -> `{url}` (preview token, 1 h) |
| GET | `/api/v1/parts` | edit_theme_options | `?lang` -> `[{area, label, lang, isDefault, postId}]` |
| GET | `/api/v1/parts/:area` | edit_theme_options | `?lang` -> `{area, lang, doc, isDefault, postId, version}` |
| PUT | `/api/v1/parts/:area` | edit_theme_options | `?lang`, `If-Match` when a row exists, `{doc}` -> `{postId, version}` |
| DELETE | `/api/v1/parts/:area` | edit_theme_options | `?lang` resets to the theme default |

Templates and starters (`api/templates.ts`, `api/starters.ts`, W11):

| Method | Path | Capability | Request -> response |
|---|---|---|---|
| GET | `/api/v1/templates` | edit_posts | `?scope&category&lang` -> `TemplateSummary[]` (10.2) |
| GET | `/api/v1/templates/:id` | edit_posts | `?lang` -> `Template` with markers resolved in that language |
| POST | `/api/v1/templates` | edit_templates | `{scope, name, description, category, layout?, lang?, doc}` -> 201 |
| PUT, DELETE | `/api/v1/templates/:id` | edit_templates | 403 on built-ins |
| POST | `/api/v1/templates/:id/duplicate` | edit_templates | -> 201 user copy (how built-ins are changed) |
| POST | `/api/v1/templates/:id/thumbnail` | edit_templates | image -> `{thumbnailUrl}` (sharp, 640 px JPEG) |
| GET | `/api/v1/templates/export` | edit_templates | `?ids` -> `TemplateFile` download |
| POST | `/api/v1/templates/import` | edit_templates | `?mode=skip\|copy`, file -> `{imported, skipped, warnings}` |
| GET | `/api/v1/patterns` | edit_posts | `?category&search&lang` -> `PatternSummary[]` (the `Pattern` of 10.3 with its `doc` in `lang`; theme, plugin, unsynced, synced) |
| GET | `/api/v1/patterns/:group/usage` | edit_posts | -> `[{postId, title, lang}]` |
| POST | `/api/v1/render/preview` | edit_posts | `{doc, lang, layout?, postId?}` -> `{html}` (full page through the theme, for gallery previews) |
| GET | `/api/v1/starters` | manage_options | -> `[{slug, name, description, theme, screenshotUrl, requires}]` |
| POST | `/api/v1/starters/:slug/plan` | manage_options | `{applyTheme, applySettings, applyOptions, setHomePage, useMenus, demoPosts, activatePlugins}` -> `{creates, changes, skipped}` |
| POST | `/api/v1/starters/:slug/import` | manage_options (+ switch_themes, activate_plugins and a recent confirm-password, 14.3, when `applyTheme` or `activatePlugins` is set) | `{applyTheme, applySettings, applyOptions, setHomePage, useMenus, demoPosts, activatePlugins: string[]}` -> 202 `{jobId}` |

Synced patterns are posts with `type=pattern` and use the post routes (capability `edit_templates`).

Extensions (`api/plugins.ts`, `api/ext.ts`, `api/blocks.ts`, W10; the two jobs routes are `api/jobs.ts`, W3):

| Method | Path | Capability | Request -> response |
|---|---|---|---|
| GET | `/api/v1/plugins` | activate_plugins | -> `[{id, name, description, version, author, origin, status, error, uses, capabilities, hasSettings}]` |
| POST | `/api/v1/plugins` | install_plugins | zip (20 MB) -> 201 `{id, version, replaced}`; 403 `file_mods_disabled` |
| POST | `/api/v1/plugins/:id/activate`, `/deactivate` | activate_plugins | -> `{status, error?}` |
| POST | `/api/v1/plugins/:id/purge` | delete_plugins | inactive plugin; drops its data (5.3) |
| POST | `/api/v1/plugins/bulk` | activate_plugins | `{ids, action: 'activate' \| 'deactivate'}` -> `{done, failed: [{id, error}]}`; activations run one after another in the order given |
| DELETE | `/api/v1/plugins/:id` | delete_plugins | installed, inactive; moves the folder to `.trash` |
| GET, PUT | `/api/v1/plugins/:id/settings` | manage_options (or the manifest's `settingsCapability`) | `?lang` -> `{fields, values}`; secrets read back as `{set: true}` |
| GET | `/api/v1/admin/menu` | read | -> `AdminMenuItem[]` for this user, with badges |
| GET | `/api/v1/admin/pages/:plugin/:page` | the page's capability | -> `AdminPage` schema (9.8) |
| GET | `/api/v1/admin/widgets` | read | -> dashboard widget definitions this user may see |
| GET | `/api/v1/admin/commands` | read | -> `CommandInfo[]` (3.5): `[{id, label, keywords, icon, href?, action?: {id, path, label, confirm?, danger?, confirmPassword?, fields?}, owner}]`, the commands registered with `api.admin.registerCommand` that this user may run (their `capability` and the action's own); labels translated. `action.path` is the 9.8 route that holds that action id: `/api/v1/ext/<plugin>/pages/<page>/actions/<id>` (`<page id>.<tab id>` for a tab) or `/api/v1/ext/<plugin>/res/<resource>/actions/<id>`; a command whose action id matches no `toolbar` or `form` action of its plugin is left out with a `warn` log line. The core commands of 13.17 are built into the admin and are not in this list; served by `api/commands.ts`, which answers `[]` until W10 fills the registry in P3 |
| GET, POST | `/api/v1/ext/:plugin/res/:resource` | resource read / write capability | list (`?search&filter.<f>&sort&page&perPage`) / create |
| GET, PATCH, DELETE | `/api/v1/ext/:plugin/res/:resource/:rowId` | resource capability | one row |
| POST | `/api/v1/ext/:plugin/res/:resource/actions/:action` | the action's capability | `{ids?, values?}` -> `ActionResult` (9.8) |
| POST | `/api/v1/ext/:plugin/pages/:page/actions/:action` | the action's capability | `{values?}` -> `ActionResult` (buttons on form, settings and dashboard pages, 9.8); form values and widget data come from the plugin's own routes named in `source` |
| GET | `/api/v1/ext/:plugin/res/:resource/export.csv` | resource read | CSV download |
| POST | `/api/v1/ext/:plugin/res/:resource/import.csv` | resource write | CSV -> `{created, updated, rejected: [{line, error}]}` |
| any | `/api/v1/ext/:plugin/<path>` | declared per route | plugin API routes |
| GET | `/api/v1/blocks` | edit_posts | -> plugin block definitions (`type, plugin, title, description, keywords, icon, category, version, fields, supports, container, allowedParents, translatable, dynamic`), titles and labels in the user's admin language |
| POST | `/api/v1/blocks/render` | edit_posts | `{block, postId?, lang}` -> `{html, styles: string[]}` |
| GET | `/api/v1/tokens` | edit_posts | -> `[{name, label, args}]` |
| GET | `/api/v1/document-panels` | edit_posts | `?type` -> `[{id, plugin, title, fields, analyze: boolean}]` |
| GET | `/api/v1/jobs/:id` | the job's creator or manage_options | -> `{id, owner, kind, status, progress, total, message, result, log}` |
| POST | `/api/v1/jobs/:id/cancel` | as above | -> 204 |

Editor text actions (`api/editor-actions.ts`, W10; 12.15):

| Method | Path | Capability | Request -> response |
|---|---|---|---|
| GET | `/api/v1/editor/text-actions` | edit_posts | -> `[{id, label, icon, contexts, fields, owner}]`, filtered by each action's capability |
| POST | `/api/v1/editor/text-actions/:id/run` | the action's capability, plus edit_post when `postId` is given | `{context, text?, html?, mediaId?, postId?, lang, values}` -> 202 `{jobId}`; `values` validated with `fieldsToZod` over the action's `fields`; `context` must be one of the action's contexts; at most 3 running per user, else 429 |
| GET | `/api/v1/editor/text-actions/jobs/:jobId/stream` | the job's owner | `text/event-stream`: `delta {text}`, then `done {text, notice?}` or `error {message}`; a comment every 15 s; `Cache-Control: no-store`, `X-Accel-Buffering: no` |
| DELETE | `/api/v1/editor/text-actions/jobs/:jobId` | the job's owner | -> 204; aborts the run's signal |

Text-action jobs live in memory (not the `jobs` table), keyed by a random 128-bit id, and are dropped 5 min after
they end. A stream opened after the job ended replays the full text and the final event.

Languages and translations (`api/languages.ts`, `api/i18n.ts`, `api/translations.ts`, W12):

| Method | Path | Capability | Request -> response |
|---|---|---|---|
| GET | `/api/v1/languages` | public | -> `[{code, locale, name, urlPrefix, public, position, isDefault}]` |
| POST | `/api/v1/languages` | manage_options | `{code}` (locale and name from the built-in list) -> 201 |
| PATCH, DELETE | `/api/v1/languages/:code` | manage_options | `{urlPrefix?, public?, position?}`; DELETE 409 for the default language or one with content |
| GET, PUT | `/api/v1/settings/languages` | manage_options | `{defaultLanguage, missingTranslation, browserRedirect}`; served by `api/languages.ts`, which `api/index.ts` mounts before `api/settings.ts`, whose `:section` list does not include `languages` |
| GET | `/api/v1/posts/:id/translations` | edit_post | -> `[{lang, postId, status, outdated}]` |
| POST | `/api/v1/posts/:id/translations` | edit_post and `edit_*` of the type | `{lang, prefill: 'copy' \| 'machine', provider?}` -> 201 `{post, warnings}`; 409 if it exists |
| POST | `/api/v1/posts/:id/translation-reviewed` | edit_post | -> `{translatedFromRev, translatedFromHash}` |
| GET | `/api/v1/posts/:id/source-changes` | edit_post | -> `[{blockId, kind: 'changed' \| 'added' \| 'removed', before, after}]` |
| GET | `/api/v1/translation-providers` | edit_posts | -> `[{id, label, languages}]` |
| POST | `/api/v1/translate` | edit_posts, 30/min per user, 100 KB | `{provider, source, target, format: 'text' \| 'html', segments}` -> `{segments}` |
| GET | `/api/v1/i18n/bundle` | public | `?lang&domains=admin,plugin.forms` -> merged catalogs, `ETag` |
| GET | `/api/v1/i18n/domains` | manage_translations | -> `[{domain, label, total, translated, changed}]` per language |
| GET | `/api/v1/i18n/strings` | manage_translations | `?domain&lang&filter=missing\|changed\|edited&search` -> `[{key, source, shipped, override, status, placeholders, plural}]` |
| PUT, DELETE | `/api/v1/i18n/strings` | manage_translations | `{domain, lang, key, value}`; DELETE resets to shipped |
| GET | `/api/v1/i18n/export` | manage_translations | `?domain&lang` -> file (11.3) |
| POST | `/api/v1/i18n/import` | manage_translations | file -> `{added, updated, rejected}` |
| GET, POST | `/api/v1/ui-languages` | manage_translations | `{code}` adds an admin language |
| GET, PUT | `/api/v1/options/:name/translations` | manage_options | `{[lang]: value}` for `site_title`, `site_tagline` |

Settings, dashboard and tools (`api/settings.ts`, `api/health.ts` W3; `api/dashboard.ts` W7):

| Method | Path | Capability | Request -> response |
|---|---|---|---|
| GET, PATCH | `/api/v1/settings/:section` | manage_options (`updates`: update_core) | sections `general writing reading discussion media permalinks privacy updates`; zod per section; `writing` holds `trash_days` (1-365), `privacy` holds `privacy_page_group`, `updates` holds `update_check` |
| POST | `/api/v1/settings/privacy/create-page` | manage_options and publish_pages | -> 201 `{postId, editUrl}`; inserts the `core:privacy-policy` pattern (10.3) as a draft page in the default language and sets `privacy_page_group` |
| GET | `/api/v1/dashboard` | read | -> `{glance, activity, drafts, welcome, health}` filtered by capability |
| GET | `/api/v1/site-health` | manage_options | -> `{checks: HealthCheck[], info: {node, folio: {version, commit, schema}, sqlite, dbBytes, walBytes, uploadsBytes, freeBytes, dirs: [{path, writable}], safeMode: {on, source: 'env' \| 'file' \| null}, lastTickAt, proxy: {trusted, scheme, clientIp}}}` (13.9) |
| GET | `/api/v1/site-health/report` | manage_options | -> `text/plain` report for support: versions, check results and info, with no secrets, email addresses or IP addresses |

Privacy (`api/privacy.ts`, W3; 13.12). Every route needs `export_others_personal_data` for an export request and
`erase_others_personal_data` for an erase request (the list needs either and shows the kinds the user may see):

| Method | Path | Request -> response |
|---|---|---|
| GET | `/api/v1/privacy/requests` | `?kind&status&page` -> list of requests (`id, email, kind, status, skippedConfirmation, createdAt, finishedAt, result`) |
| POST | `/api/v1/privacy/requests` | `{email, kind: 'export' \| 'erase', skipConfirmation?}` -> 201 request; `skipConfirmation` needs a recent confirm-password; otherwise mails `privacy_confirm` with a single-use 72 h link; 409 `exists` when an open request of that kind exists for the address |
| POST | `/api/v1/privacy/requests/:id/resend` | -> 204; new confirm token, old one deleted |
| POST | `/api/v1/privacy/requests/:id/run` | -> 202 `{jobId}`, only when confirmed or skipped; an export builds the zip, an erase runs every eraser (Erase now needs a recent confirm-password) |
| POST | `/api/v1/privacy/requests/:id/send` | -> 204; mails `privacy_export_ready` with a 72 h download link |
| GET | `/api/v1/privacy/requests/:id/download` | -> the zip (admin download) |
| DELETE | `/api/v1/privacy/requests/:id` | -> 204; deletes the request and its file |

Webhooks (`api/webhooks.ts`, W3; 13.13), all `manage_options`:

| Method | Path | Request -> response |
|---|---|---|
| GET | `/api/v1/webhooks` | -> `[{id, name, url, events, enabled, lastDelivery: {state, statusCode, at} \| null}]` |
| POST | `/api/v1/webhooks` | `{name, url, events, enabled?}` -> 201 `{webhook, secret}`; the secret is shown once; the URL is checked against the outbound rules (9.11) |
| PATCH, DELETE | `/api/v1/webhooks/:id` | PATCH `{name?, url?, events?, enabled?}` |
| POST | `/api/v1/webhooks/:id/rotate-secret` | -> `{secret}` |
| POST | `/api/v1/webhooks/:id/test` | -> `{delivery}`; sends event `webhook.test` at once, without retries |
| GET | `/api/v1/webhooks/:id/deliveries` | `?state&page` -> list of deliveries |
| GET | `/api/v1/webhook-deliveries/:id` | -> one delivery with payload, status code, duration, error and response excerpt |
| POST | `/api/v1/webhook-deliveries/:id/redeliver` | -> 202; a new attempt with the same `delivery_id` and body |
| GET | `/api/v1/webhooks/events` | -> `[{name, label, owner}]` (core events and registered plugin events) |

Updates (`api/updates.ts`, W3; 13.15), all `update_core`:

| Method | Path | Request -> response |
|---|---|---|
| GET | `/api/v1/updates` | -> `{current: {version, commit}, latest: {version, checkedAt} \| null, helper: {present, hello}, status: UpdateStatus \| null}` |
| POST | `/api/v1/updates/check` | -> the same, after fetching `folio/package.json` on main |
| POST | `/api/v1/updates/run` | needs a recent confirm-password; -> 202 `{id}`; writes `/data/update/request.json` `{id, target: 'main', requestedBy, at}`; 409 `update_running` while a run is active; 429 when the last request was under 10 min ago; 409 `conflict` when no helper is present |
| GET | `/api/v1/updates/status` | -> `UpdateStatus` (7.3) |

Import and export (`api/import.ts`, W4; 13.16):

| Method | Path | Capability | Request -> response |
|---|---|---|---|
| POST | `/api/v1/import/wxr` | import | multipart `file` -> 201 `{uploadId, size}`; stored as `/data/import/<uploadId>.xml`, deleted after 24 h; limit `FOLIO_IMPORT_MAX_MB` (413 above it) |
| POST | `/api/v1/import/wxr/:uploadId/run` | import, plus create_users when new authors are created | `{dryRun, lang, downloadMedia, authorMap?: Record<string, number \| 'create'>}` -> 202 `{jobId}`; the report is the job result |
| GET | `/api/v1/import/wxr/:jobId/report.csv` | import | old paths and warnings as CSV |
| POST | `/api/v1/export` | export | -> 202 `{jobId}`; builds the site export zip (13.9 `export`) |
| GET | `/api/v1/export/:jobId/download` | export | the zip, kept 24 h in `/data/exports/` |

Not under `/api`: `GET /healthz` (13.9), the install wizard (13.2) and the privacy confirm and download pages under
`/_folio/privacy/` (8.1, 13.12).

### 7.5 Validation

Each route module owns its zod schemas next to the handler (`posts.schema.ts`). Shared shapes (`FolioDoc`, field
schemas, `PostInput`) come from `@folio/shared`, so the admin validates with the same code before sending.
Unknown body keys are a 422.

### 7.6 Rate limits

| What | Limit |
|---|---|
| Login | 10 failures per IP per 15 min locks the IP 15 min; 5 failures per login start a lock of 1, 2, 4 up to 15 min. The lock is per account, whether its login or its email was typed. An attempt counts from its start, before scrypt, so parallel requests get no more tries than sequential ones |
| Setup code | 5 tries per IP per hour |
| Register, lost password | 5 per IP per hour |
| Token lookup (`GET /api/v1/auth/token/:token`) | 10 per IP per minute; failures also count on the `ip:` login key |
| Application passwords (HTTP Basic) | failures count on the same `login_throttle` keys `ip:` and `user:` as logins, with the same locks |
| Invites (`POST /users/invite`, `/users/:id/invite`, `POST /users` without a password) | 30 per hour per admin |
| 2FA challenge | 5 attempts per challenge, counted before the plugin checks the answer, then the challenge is void |
| Public comment form | 1 per 15 s per IP |
| Privacy pages under `/_folio/privacy/` | 10 per minute per IP |
| `/api/v1/translate` | 30 per minute per user |
| Text actions (`POST /api/v1/editor/text-actions/:id/run`) | 60 per minute per user in core, at most 3 running per user; plugins may add their own (ai-assistant: 20 per minute) |
| Update now (`POST /api/v1/updates/run`) | 1 per 10 min |
| Plugin public routes | as declared (`rateLimit: {windowS, max}`), keyed by IP |

Limits keep state in `login_throttle` (auth) or in memory (others). `req.ip` and `req.secure` use proxy headers
(`X-Forwarded-For`, `X-Forwarded-Proto`) only when `FOLIO_TRUST_PROXY` is set and the connection comes from one of
its addresses (15.4).

## 8. Public site, URLs and themes

The public site is server-rendered HTML. Reading it needs no JavaScript; themes and plugins may add scripts for
progressive enhancement only.

### 8.1 Request pipeline (`server/src/app.ts`)

In this order:

1. Request id (`X-Request-Id`), timer, and `res.on('finish')` firing the action `request.finished` (9.7) for
   every request, including cache hits.
2. Static files that are the same for every visitor, each with `security/headers.ts` applied: `/_folio/*`
   (blocks.css, theme.css, embed.js, install assets), `/admin/assets/*` (immutable), `/themes/:id/assets/*`,
   `/plugins/:id/assets/*`, `/plugins/:id/admin/*`.
3. `GET /healthz`. Then the HTTPS rule (7.1, 14.3): with an https public URL, a plain-http request to `/admin`,
   `/api/v1/auth/*` or `/install` gets a 308 to the public URL. The app and every router route by exact case
   (`case sensitive routing`, `Router({caseSensitive: true})`), as area detection and this rule read the path, so
   `/API/v1/...` or `/Admin` reach the site router, not the API or the admin.
4. Area detection (`site`, `api`, `admin`, `install`, `preview`, `plugin-public`, `uploads`) and, for `site` and
   `plugin-public`, the language from the path prefix (`resolveLanguage`, 11.8). Early middleware and cache keys
   need both.
5. Plugin middleware, phase `early` (no session loaded): cache hits, redirects, IP blocklists. Middleware with
   `areas` including `uploads` sees media requests here, so a blocked IP gets no files either.
6. `/uploads/*` (13.6), with `security/headers.ts` and the sandboxed CSP.
7. Not installed: everything but `/install`, `/_folio/*` and `/healthz` redirects to `/install` (API: 503
   `not_installed`).
8. Session from the cookie.
9. A non-public language's prefix answers 404 unless the session's user can edit posts (11.8).
10. Plugin middleware, phase `after_session`: maintenance mode, security checks that need the user.
11. Routers: `/api/v1` (CSRF, or HTTP Basic with an application password, 7.1), `/admin` (SPA;
    `app.get('/admin/{*splat}', sendIndex)`; the server-rendered `index.html` carries `data-scheme` from the
    user's `admin_color_scheme`, 13.17), `/install`, `/_folio/privacy/*` (server-rendered pages, `privacy/public.ts`:
    `GET confirm?token=` shows a Confirm button, `POST confirm` confirms, `GET download?token=` serves the zip;
    10 per minute per IP; 13.12), `/preview/:token`, `/x/:plugin/*` and `/:langPrefix/x/:plugin/*`, then the
    site router.
12. Nothing matched: action `site.not_found`, then the theme's 404.
13. Error handler: `{error: {code: 'internal', requestId}}` for the API, a plain 500 page with the request id
    for the site.

### 8.2 Site routes (`server/src/site/router.ts`)

After the language prefix is removed (11.8), in this order:

1. `/robots.txt`, `/sitemap.xml`, `/sitemap-<lang>.xml`, `/sitemap-<lang>-<kind>-<n>.xml`, `/feed/`,
   `/comments/feed/`, `/login` (302 to `/admin/login`), `POST /comments`.
2. `?p=<id>` 301s to the permalink. `?s=<terms>` is a search.
3. Archives, each optionally followed by `page/<n>/` or `feed/`: `/<category_base>/<slug>/<child>/`,
   `/<tag_base>/<slug>/`, `/<taxonomy rewrite slug>/<slug>/` (plugin taxonomies), `/author/<nicename>/`,
   `/search/<terms>/`, `/<YYYY>/`, `/<YYYY>/<MM>/`, `/<YYYY>/<MM>/<DD>/`.
4. Post type archives `/<rewrite slug>/` for registered types with `hasArchive`.
5. Singles of registered types `/<rewrite slug>/<slug>/`.
6. The post permalink structure (`permalink_structure`, compiled to a regex once per change).
7. Page paths, walked through parent slugs (`/about/team/`).
8. `old_paths`, which 301.
9. 404.

Front page: with `front_page = 'page'`, `/` shows the page of `front_page_group` in the current language, and
that page's own URL 301s to `/`. `posts_page_group` names the page that shows the blog index. Trailing slashes
follow the structure; the other form 301s.

Reserved first path segments (no slug, prefix or base may use them): `admin api install login logout feed
comments category tag author search page uploads themes plugins _folio x preview healthz sitemap.xml robots.txt`,
plus every language `url_prefix`.

### 8.3 Rendering a page (`server/src/site/render-page.ts`)

1. Run the query (`query.posts` filter on the `PostQuery`), check `read_post`, handle password-protected posts
   (the body is replaced by a password form until the visitor's `folio_pp_<id>` cookie holds a valid HMAC; 10
   days).
2. Choose the view through the template hierarchy (8.5), then the layout (8.6.5).
3. Build the `RenderContext` (4.7) and render the post's document through `renderDocument` with the hooks
   `content.blocks` and `block.render`; then the `content.html` filter.
4. Render the template parts the layout uses (8.6.6).
5. Build the template context (8.4); apply `template.context`.
6. Assemble `head` (`site.head` filter over `HeadItem[]`), `bodyOpen` (`site.body_open`), `footer`
   (`site.footer`), the asset tags for every handle in `ctx.assets` and enqueued assets (9.9). The list passed to
   `site.head` holds core's items followed by the `ctx.head` items blocks added; the `title` item is built from the
   parts the `document.title` filter returns. Core hashes every inline `<script>` (no `src`) inside `html` head
   items and inside the `site.body_open` and `site.footer` items into the page CSP, as it does for trusted html
   blocks.
7. Render nunjucks; apply `response.html`; compute CSP from `ctx.scriptHashes` and `csp.directives`; set
   headers (`http.headers`); send; fire `response.page_sent` (9.7) with `cacheable` decided by core: a GET,
   no signed-in user and no session cookie (`folio_sid` or `__Host-folio_sid`, known to the server or not), no
   `Set-Cookie`, status 200, 301 or 404, not a preview, not password protected,
   `ctx.cache.private` not set and `res.locals.folioPrivate` not set (9.10).

`HeadItem` (shared type):

```ts
type HeadItem =
  | { key: string; tag: 'title'; text: string }
  | { key: string; tag: 'meta' | 'link'; attrs: Record<string, string> }
  | { key: string; tag: 'script'; src?: string; inline?: string; json?: unknown;
      attrs?: Record<string, string>; consent?: 'statistics' | 'marketing' }
  | { key: string; tag: 'style'; href: string }
  | { key: string; tag: 'html'; html: SafeHtml };      // written as is; only from api.unfiltered() (9.6)
```

Core head keys: `title`, `charset`, `viewport`, `description` (excerpt), `canonical`, `robots`, `hreflang:<lang>`,
`hreflang:x-default`, `feed`, `feed:comments`, `icon`, `style:blocks`, `style:theme-tokens`,
`style:theme:<n>`. Plugins replace an item by its key (the seo plugin sets the title through `document.title`
and replaces `description`, `canonical`, `robots`) or add their own keys prefixed with their id. JSON-LD uses
`{tag: 'script', json}`, written with `type="application/ld+json"` and escaped by the `json_script` rules (`<`,
`>`, `&` as `\u003c`, `\u003e`, `\u0026`). Core writes no generator tag.

### 8.4 Template context

Every view receives these variables; `SafeString` values are already escaped HTML.

```ts
interface TemplateContext {
  site: { title: string; tagline: string; url: string; homeUrl: string; lang: string; locale: string;
          dir: TextDirection;              // 'ltr' | 'rtl' (@folio/shared/lang), filled with languageDir(lang)
          logo: ImageView | null; iconUrl: string | null; languages: LanguageLinkView[] };
  request: { path: string; search: string | null; page: number; isPreview: boolean;
             user: { id: number; displayName: string; canEdit: boolean } | null };
  query: { kind: 'front' | 'home' | 'single' | 'page' | 'archive' | 'search' | '404';
           archive?: { kind: 'category' | 'tag' | 'taxonomy' | 'author' | 'date' | 'post_type'; title: string;
                       description: string; term?: TermView; author?: AuthorView;
                       year?: number; month?: number; day?: number; postType?: string };
           total: number; totalPages: number };
  post: PostView | null;                   // singular views; on a posts page (posts_page_group) that page,
                                           // whose title the home view shows; null when the front page lists posts
  posts: PostView[];                       // home, archives, search
  pagination: { current: number; total: number; prevUrl: string | null; nextUrl: string | null;
                pages: { n: number; url: string; current: boolean }[] } | null;
  comments: CommentsView | null;           // singular views of types that support comments
  menus: Record<string, MenuItemView[]>;   // by theme location, current language
  theme: { id: string; parent: string | null; settings: Record<string, unknown>; layout: string;
           layoutParts: Record<string, boolean> };
  layoutFile: string;                      // the chosen layout's `file`, for {% extends layoutFile %} (8.6.5)
  bodyClass: string;
  head: SafeString; bodyOpen: SafeString; footer: SafeString;   // every page must output all three
  ext: Record<string, Record<string, unknown>>;  // values plugins add in template.context, keyed by plugin id
}
interface PostView {
  id: number; type: string; lang: string; title: string; url: string; slug: string; excerpt: string;
  content: SafeString; date: number; dateText: string; dateIso: string; modified: number;   // dateIso for <time datetime>
  author: { name: string; url: string; avatarUrl: string | null };
  featuredImage: ImageView | null; terms: Record<string, TermView[]>;
  commentsOpen: boolean; commentCount: number; protected: boolean; passwordForm: SafeString | null;
  translations: LanguageLinkView[]; meta: Record<string, unknown>;   // public meta fields only
  layout: string; sticky: boolean; parent: { title: string; url: string } | null;
}
interface ImageView { url: string; width: number; height: number; alt: string; srcset: string; sizes: string; html: SafeString;
                    focal: { x: number; y: number } }   // the media focal point; `html` already writes object-position
                                                        // when a theme crops it (cover-style heroes, cards)
interface TermView { id: number; name: string; slug: string; url: string; description: string }
interface AuthorView { name: string; url: string; avatarUrl: string | null; bio: string }
interface MenuItemView { label: string; url: string; target: string; rel: string; classes: string;
                         current: boolean; currentAncestor: boolean; children: MenuItemView[] }
interface LanguageLinkView { code: string; name: string; url: string; hreflang: string; current: boolean; available: boolean }
interface CommentsView { list: CommentView[]; count: number; open: boolean; form: SafeString; notice: string | null }
interface CommentView { id: number; authorName: string; authorUrl: string | null; avatarHtml: SafeString;
                        date: number; dateText: string; dateIso: string; content: SafeString;
                        children: CommentView[]; replyUrl: string }
```

After `template.context` runs, core turns every `SafeHtml` value in `ext` (at any depth of plain objects and
arrays) into a nunjucks `SafeString`; every other string stays escaped. `ext` starts as `{}`.

Global functions and filters in every view:

| Name | Returns | Notes |
|---|---|---|
| `t(key, vars?)` | string | theme domain, then the parent theme's, then `site` |
| `part(area)` | SafeString | 8.6.6; empty when the layout turns the area off |
| `menu(location, {depth?, class?})` | SafeString | `<ul class="fo-menu">`, `aria-current="page"` on the current item |
| `asset(path)` | string | URL of a theme asset, child first, then parent |
| `image(imageView \| mediaId, size, {class?, loading?})` | SafeString | `<img>` or `<picture>` |
| `date(ms, style?)` | string | Intl, site timezone, current language |
| `url(kind, arg)` | string | `home`, `search`, `feed`, `post` (id), `term` (id), `author` (id), `page` (pagination n) |
| `\| safe_url` | string | scheme allowlist (4.6) |
| `\| json_script` | SafeString | JSON for JSON-LD |

### 8.5 Template hierarchy (`server/src/site/hierarchy.ts`)

The first view that exists (child theme first, then parent) wins. Filter `template.hierarchy` receives and may
change the candidate list.

| Request | Candidates |
|---|---|
| Front page | `front-page`, then `home` (front page shows posts) or the page chain below (front page is a page), then `index` |
| Posts index | `home`, `index` |
| Single post of type T | `single-T-<slug>`, `single-T`, `single`, `singular`, `index` |
| Page | `page-<slug>`, `page-<id>`, `page`, `singular`, `index` |
| Category | `category-<slug>`, `category-<id>`, `category`, `archive`, `index` |
| Tag | `tag-<slug>`, `tag-<id>`, `tag`, `archive`, `index` |
| Plugin taxonomy X | `taxonomy-X-<slug>`, `taxonomy-X`, `taxonomy`, `archive`, `index` |
| Post type archive T | `archive-T`, `archive`, `index` |
| Author | `author-<nicename>`, `author-<id>`, `author`, `archive`, `index` |
| Date | `date`, `archive`, `index` |
| Search | `search`, `index` |
| 404 | `404`, `index` |

Views are `views/<name>.njk`. Attachment pages do not exist: media URLs go straight to the file.

### 8.6 Theme contract

#### 8.6.1 Folder

```
themes/<id>/
  theme.json
  screenshot.jpg             1200 x 900, demo content only
  views/                     hierarchy templates (index.njk is required in a parent theme) and views/partials/*.njk
  layouts/                   page skeletons named in theme.json "layouts" (default.njk is required in a parent)
  parts/<area>.json          default block tree for each template part area (`PartFile` with markers, 10.6)
  patterns/<slug>.json       patterns (10.3)
  page-templates/<slug>.json theme starting points (optional, 10.2)
  assets/content.css         block styles; every rule under .fo-content (site and editor canvas)
  assets/site.css            page chrome (header, footer, layout); site only
  assets/fonts/*.woff2       local fonts only: no font CDN
  assets/img/*
  i18n/<lang>.json           strings in domain theme.<id>
```

Themes contain no server JavaScript. Installed themes live in `/data/themes/<id>/`; a theme there may not use the
id of a bundled theme (it is refused with a log line).

#### 8.6.2 `theme.json`

```ts
interface ThemeManifest {
  id: string;                         // /^[a-z0-9][a-z0-9-]{1,63}$/, equals the folder name
  name: string; version: string; description: string; author: string;   // name, description: i18n keys
  parent?: string;                    // child themes only; one level of inheritance
  requires: { folio: string };        // semver range, '>=1.0.0 <2.0.0'
  screenshot: string;
  tokens: {
    palette: { slug: string; name: string; color: string }[];
    spacing: Record<'xs' | 's' | 'm' | 'l' | 'xl' | '2xl', string>;
    fontFamilies: { slug: string; name: string; stack: string;
                    files?: { src: string; weight: string; style: 'normal' | 'italic' }[] }[];
    fontSizes: { slug: string; name: string; size: string }[];
    layout: { contentWidth: string; wideWidth: string };
  };
  settings: Record<string, FieldSchema & { output?: { cssVar?: string; bodyClass?: string } }>;
  sections?: { id: string; title: string; fields: string[] }[];   // grouping on the Customize screen
  layouts: Record<string, { label: string; file: string; parts: Record<string, boolean>; postTypes?: string[] }>;
  archiveLayout?: string;             // layout for archives, search and 404; default 'default'
  areas: Record<string, { label: string; default: string; tag?: 'header' | 'footer' | 'aside' | 'div' }>;
  menus: Record<string, string>;      // location -> label key: {"primary": "menus.primary", "footer": "menus.footer"}
  menuDepth?: number;                 // default 3
  styles: { content: string[]; site: string[] };
  scripts?: string[];                 // progressive enhancement only
  editor?: { canvasBackground?: string };
}
```

Labels and names are keys in the `theme.<id>` domain; English text in `i18n/en.json`.

Tokens every theme has (a parent defines them, a child inherits or overrides them), so templates, patterns, starter
sites and plugin CSS can name them without knowing the theme:

- palette slugs `base` (page background), `surface` (cards, alternate sections), `contrast` (text), `muted`
  (secondary text), `border` (dividers and card edges only), `accent` (links, buttons), `accent-contrast` (text
  on `accent`), `accent-2`; form inputs, checkboxes and other control boundaries use `muted` or `contrast`, never
  `border`, because a light `border` such as `#dde1e7` on white is about 1.3:1 and WCAG 1.4.11 asks 3:1 for
  them (the theme tests check the input border against `base` and `surface`);
- font family slugs `system-sans`, `system-serif`, `mono`;
- font size slugs `small`, `medium`, `large`, `x-large`, `xx-large`, `huge`;
- settings `fontBody` and `fontHeading` (selects whose values are `var(--fo-font-<slug>)`, output `--fo-font-body`
  and `--fo-font-heading`) and `radius` (select `0`, `4px`, `8px`, `16px`, output `--fo-radius`).

`docs/templates.md` gives each theme's values.

#### 8.6.3 Parent and child themes

- A child names its parent in `parent`. The parent must be installed, or the child shows the status `error`. A
  child cannot be a parent.
- Manifest merge, child over parent: `tokens.palette`, `fontFamilies` and `fontSizes` merge by `slug`;
  `tokens.spacing` and `tokens.layout` by key; `settings`, `layouts`, `areas` and `menus` by key; `styles.content`
  and `styles.site` are the parent's list followed by the child's; other keys are the child's when present.
- Files (`views`, `layouts`, `parts`, `patterns`, `page-templates`, `assets`, `i18n`) are looked up in the child
  first, then the parent. nunjucks gets a `FileSystemLoader([childDir, parentDir])`. Pattern and page-template
  sets are the union; the child wins on the same slug.
- Strings: `theme.<child>`, then `theme.<parent>`, then `site`.
- Theme settings are stored per active theme in `theme_settings:<id>`; defaults come from the merged manifest.

#### 8.6.4 Tokens and settings to CSS

`/_folio/theme.css?v=<hash>` is generated when the theme or its settings change and served `immutable`:

- `:root` custom properties: `--fo-color-<slug>`, `--fo-space-<xs..2xl>`, `--fo-size-<slug>`,
  `--fo-font-<slug>`, `--fo-content-width`, `--fo-wide-width`.
- `@font-face` rules for `fontFamilies[].files`.
- Settings with `output.cssVar` write that property with the setting's value (validated by the field schema:
  colors by regex, lengths from a select list). An empty value (`''` or `null`) writes nothing, so the token
  value stays; that is how a color setting defaults to the active theme's palette.
- `.fo-content .fo-fs-<slug>{font-size:var(--fo-size-<slug>)}` per font size.

Settings with `output.bodyClass` add a class to `<body>` with `{value}` replaced (`fo-header-{value}` gives
`fo-header-centered`). For a boolean setting the class has no `{value}` and is added only when the value is
true. All settings are also in the template context as `theme.settings`.

#### 8.6.5 Layouts

A post's `layout` column names a key of `layouts`; an unknown key falls back to `default`. Views use
`{% extends layoutFile %}` (core passes the layout's `file`) and fill `{% block content %}`. A layout's `parts`
map says which areas it shows (`{"header": true, "footer": true, "sidebar": false}`), available to the layout
as `theme.layoutParts`. The editor's Layout select lists layouts whose `postTypes` include the post's type (all
when omitted).

#### 8.6.6 Template parts

`part(area)` resolves, for the active theme T with parent P and language L:

1. a `posts` row of type `part`, slug `T/<area>`, language L (published);
2. the same in the default language;
3. the same two lookups for slug `P/<area>`;
4. the file `parts/<area>.json` (child, then parent) with `$t` markers resolved in L by `resolveTemplate` in
   `part-default` mode (10.6).

The result passes the `part.blocks` filter, renders through `renderDocument`, and is wrapped in
`<{tag} class="fo-content fo-part fo-part-<area>">` (tag from `areas.<area>.tag`; `header` and `footer` by
default for those areas, `aside` for `sidebar`, else `div`). An area the layout turns off, or one the active
theme does not define, renders nothing, so a parent's layouts may call `part('topbar')` for their children.
Before rendering, a `core/column` of a part whose blocks all render nothing (a menu with no items, an empty
widget) is left out with its ratio; when one column is left it renders as a group across the full width. A
column with no blocks at all is a spacer and stays.

#### 8.6.7 What a theme may not do

No `| safe` and no `{% autoescape false %}` (CI fails). No block markup overrides. No outside requests (fonts,
CDNs, analytics). No inline `<script>` in views (CSP blocks it); scripts go in `assets/` and `scripts`.

### 8.7 The five themes

The look and the views of each theme are specified in `docs/templates.md`. The contract here:

| Theme | Parent | Slot | Areas | Layouts (at least) | Menu locations |
|---|---|---|---|---|---|
| `base` | none | light multipurpose, Customize-driven (colors, fonts, widths, header layout `left`, `centered`, `split`) | header, footer, sidebar | default, full-width, landing (no header or footer), sidebar, narrow | primary, footer, social |
| `journal` | base | blog and magazine: post grid, featured post, reading layout, sidebar | base's + `topbar` | base's + `reading` | base's |
| `studio` | base | agency and portfolio: bold type, full-bleed sections, project grid | base's | base's + `canvas` (no width limit) | base's |
| `harbor` | base | business: top bar with contact details, services | base's + `topbar` | base's | base's + `topbar` |
| `fjord` | base | minimal Nordic, serif headings, generous whitespace, built for multilingual sites (language switcher in the header part) | base's | base's | base's |

`base` ships every hierarchy view in 8.5 that differs from `index`, a `views/partials/` set (post card,
pagination, comments, password form, search form), and parts for header, footer and sidebar.

## 9. Plugins

### 9.1 Trust model

Plugins run in the Folio process with full Node access, as in WordPress. The `uses` list in a manifest is a
declaration shown before activation, and the API object only exposes declared parts, which catches mistakes; it is
not a sandbox. The README, the Plugins screen and the upload dialog say so. The safeguards: administrator-only
activation, zip install only with `FOLIO_ALLOW_FILE_MODS=1`, a crash marker, `FOLIO_SAFE_MODE=1`, and plugin
errors that never take the site down.

### 9.2 Plugin folder

```
plugins/<id>/                    bundled: folio/plugins/<id>/   installed: /data/plugins/<id>/
  plugin.json                    manifest (9.3)
  package.json  tsconfig.json    bundled only: "@folio-plugin/<id>", private, built by tsc into dist/
  src/index.ts                   bundled only
  dist/index.js                  bundled build output (not committed); installed plugins point main at plain ESM
  migrations/NNNN_<name>.sql     own tables (5.3)
  assets/                        public files: /plugins/<id>/assets/<path>
  admin/                         ES module admin pages: /plugins/<id>/admin/<path> (session needed)
  i18n/en.json sv.json nb.json da.json fi.json     domain plugin.<id>
  templates/<slug>.json          page templates the plugin ships (10.2)
  patterns/<slug>.json           patterns the plugin ships (10.3)
  test/*.test.ts                 vitest, offline (9.13)
```

The entry module exports:

```ts
export async function activate(api: PluginApi): Promise<void>;   // required
export async function deactivate(): Promise<void>;               // optional
```

Installed plugins may carry their own `node_modules` with pure JS only; `*.node` files are refused. They get zod
as `api.z` and the escaper as `api.html`, because `import 'zod'` would not resolve from `/data/plugins`. Bundled
plugins import types from `@folio/plugin-api` and may use the runtime dependencies listed in 3.4.

### 9.3 Manifest (`plugin.json`)

```ts
interface PluginManifest {
  id: string;                    // /^[a-z0-9][a-z0-9-]{1,63}$/, equals the folder name
                                 // reserved: core folio admin api x site theme themes plugins _folio
  name: string; description: string; version: string; author: string; homepage?: string;
  requires: { folio: string; plugins?: string[] };     // semver range; plugin ids that must be active first
  main: string;                  // 'dist/index.js' (bundled) or 'index.js'
  uses: PluginUse[];             // API parts this plugin calls (9.6); calling an undeclared part throws
  capabilities?: Record<string, Role[]>;               // new capabilities and the roles that get them
  settings?: Record<string, FieldSchema>;              // settings form (9.4)
  settingsSections?: { id: string; title: string; fields: string[] }[];
  settingsCapability?: string;   // default manage_options
  icon?: string;                 // 'assets/icon.svg'
}
type PluginUse = 'blocks' | 'content' | 'routes.api' | 'routes.public' | 'middleware' | 'assets' | 'admin'
  | 'resources' | 'settings' | 'storage' | 'db' | 'files' | 'jobs' | 'tasks' | 'mail' | 'mail.transport'
  | 'http' | 'auth' | 'media' | 'translation' | 'consent' | 'core.backup' | 'unfiltered'
  | 'privacy' | 'webhooks' | 'editor';
```

`privacy` covers `api.privacy`, `webhooks` covers `api.webhooks`, and `editor` covers `api.editor` (9.6).
`api.admin.registerCommand` is part of `admin`.

`unfiltered` (only `code-snippets` among the bundled plugins) is shown on the Plugins screen as "output HTML and
scripts that administrators wrote, without filtering".

`name` and `description` are English; the admin shows the translations at keys `manifest.name` and
`manifest.description` in the plugin's domain. Labels in `settings` and everywhere else in a plugin are keys in
`plugin.<id>`.

### 9.4 Lifecycle

Boot (`server/src/extensions/loader.ts`):

1. Scan `/app/plugins` (bundled) and `/data/plugins` (installed). Validate each manifest with zod and
   `semver.satisfies(FOLIO_VERSION, requires.folio)`. An installed plugin may not reuse a bundled id. Upsert
   `extensions` rows.
2. Order active plugins by `requires.plugins` (a missing or inactive requirement sets `error`), then by id.
3. Per plugin: if `loading = 1` survived the last boot, Folio stopped while loading it; set `error` ("Folio
   stopped while loading this plugin") and skip. Otherwise set `loading = 1`, run pending migrations (5.3),
   `import(fileUrl(main) + '?v=' + version)`, call `activate(api)` with a 5 s timeout, set `loading = 0`.
4. A throw or timeout sets `error`, stores the message and stack, and removes everything registered under the
   plugin id (every registry records an owner). Boot continues.
5. Fire `app.init`.

`FOLIO_SAFE_MODE=1`, or a file `/data/safe-mode` (written by `folio safe-mode on`, 13.9), boots with no plugins
at all and shows a banner in the admin naming the source; it is for what try/catch cannot stop (a synchronous
endless loop at import). Both are read at start only.

At run time:

- Activate runs steps 3 and 4 for one plugin and takes effect at once: core keeps one Express router per plugin
  behind a dispatcher, so routes come and go without a restart.
- Deactivate calls `deactivate()` (5 s), then unregisters hooks, blocks, routes, middleware, assets, admin pages,
  resources, widgets, notices, jobs, tasks (rows kept, not run), tokens, post types and taxonomies (content stays),
  meta fields, document panels, challenges, mail transports, translation providers, consent managers, admin
  commands, text actions (running ones are aborted), privacy exporters and erasers, webhook events (deliveries
  already queued still go out) and capabilities. Code stays in memory until restart (ESM modules cannot unload); after a zip update the Plugins
  screen says "Restart Folio to load the new code".
- A hook, route or render that throws writes `plugin_errors` (last 50 kept per plugin) and an admin notice; the
  filtered value passes through unchanged, a route answers 500 `plugin_error`, a block renders nothing.
- An inactive plugin's blocks stay in content: nothing on the site, a "Needs the Forms plugin" placeholder in the
  editor (D12).

Settings (`server/src/extensions/settings.ts`):

- Stored in `plugin_kv` under `$settings` (JSON). Fields with `translatable: true` keep per-language values under
  `$settings:<lang>`. `secret` fields are sealed with AES-256-GCM (key from `site_secret`), returned to the admin
  as `{set: true}` and never logged or exported.
- The settings form works for inactive plugins, so a key can be entered before activation.
- `api.settings.get(lang?)` returns defaults merged with stored values.

Zip install (`server/src/extensions/installer.ts`, themes the same into `/data/themes`):

1. Needs `FOLIO_ALLOW_FILE_MODS=1` and the capability; else 403 `file_mods_disabled`.
2. Read with yauzl into `/data/plugins/.staging/<random>`. Refuse absolute paths, drive letters, backslashes,
   NUL, `..` segments, any resolved path outside staging, symlinks and other non-regular files, and `*.node`.
   Cap 5,000 entries and 100 MB, counted while inflating. One top folder named after the manifest id, or the
   manifest at the root.
3. Validate the manifest. Move an existing version to `.trash/<id>-<ts>`, `rename` staging into place (atomic on
   one filesystem), reactivate if it was active.

### 9.5 Field schema (`@folio/shared/fields`)

One schema language describes plugin settings, theme settings, plugin block attributes, meta fields, document
panels, resource fields, admin forms, action inputs and auth challenge fields. `fieldsToZod(fields)` builds the
validator used on both sides; `SchemaForm` (admin, W8) renders every type.

```ts
interface FieldBase {
  label: string;                 // i18n key; a value starting with '=' is literal text ('=Client name'), for
                                 // labels people type in the admin (custom-fields groups, content-types labels)
  help?: string;                 // i18n key (same '=' rule)
  required?: boolean;
  default?: unknown;
  translatable?: boolean;        // per-language value (settings, meta, block attrs)
  showIf?: { field: string; equals?: unknown; in?: unknown[]; notEmpty?: true };
  width?: 'full' | 'half' | 'third';
  readOnly?: boolean;
  public?: boolean;              // meta fields: exposed in PostView.meta and the REST view context
  assist?: boolean;              // text, textarea and richtext only: show the Assist menu (context 'field', 12.15)
}
type FieldDef = FieldSchema & { name: string };   // array form for APIs that take a list (TextActionDef.fields, D69)
type Option = { value: string; label: string };
type OptionSource = 'postTypes' | 'taxonomies' | 'roles' | 'languages' | 'menus' | 'menuLocations'
  | 'pages' | 'layouts' | 'icons' | 'socialServices' | { route: string };   // route: plugin GET -> Option[]
type FieldSchema = FieldBase & (
  | { type: 'text'; minLength?: number; maxLength?: number; pattern?: string; placeholder?: string;
      format?: 'slug' | 'css-class' | 'path' | 'host' | 'ip-or-cidr' | 'regex' }
  | { type: 'textarea'; rows?: number; maxLength?: number; lines?: boolean }      // lines: value is string[]
  | { type: 'richtext'; kind: 'inline' | 'paragraphs'; marks?: MarkType[] }        // stored as JSON (4.2)
  | { type: 'code'; language: 'html' | 'css' | 'js' | 'json' | 'text'; requiresCap?: 'unfiltered_html' }
  | { type: 'number' | 'integer'; min?: number; max?: number; step?: number; unit?: string }
  | { type: 'boolean'; display?: 'toggle' | 'checkbox' }
  | { type: 'select'; options: Option[] | OptionSource; multiple?: boolean }
  | { type: 'radio' | 'checkboxes'; options: Option[] | OptionSource }
  | { type: 'email' | 'phone' }
  | { type: 'url'; allowRelative?: boolean; allowInternal?: boolean }                // internal: folio: links
  | { type: 'date' | 'datetime' | 'time' }                                         // ISO strings; datetime in ms
  | { type: 'color'; palette?: boolean }                                           // ColorRef
  | { type: 'media'; accept?: ('image' | 'video' | 'audio' | 'document')[]; multiple?: boolean }   // ids
  | { type: 'post'; postTypes?: string[]; multiple?: boolean }                     // translation groups
  | { type: 'term'; taxonomy: string; multiple?: boolean }                         // term ids
  | { type: 'user'; roles?: Role[] }
  | { type: 'icon' }                                                               // IconKey
  | { type: 'secret' }                                                             // write-only
  | { type: 'repeater'; fields: Record<string, FieldSchema>; minItems?: number; maxItems?: number;
      itemLabel?: string; sortable?: boolean }                                     // value: object[]
  | { type: 'grid'; maxRows?: number; maxCols?: number; headerRow?: boolean; cell: 'text' | 'inline' }
                                                                                   // value: string[][] or Inline[][]
  | { type: 'group'; fields: Record<string, FieldSchema> }                         // value: object
  | { type: 'static'; format: 'text' | 'image' | 'code' | 'link' }                 // display only, from load data
  | { type: 'file'; accept?: string[]; maxMb: number }                             // action and form fields only
  | { type: 'hidden' }
);
```

Rules: repeater items are sortable by drag (dnd-kit) and nest up to two levels; a grid has at most 500 x 30 cells;
values of `repeater`, `grid`, `group`, multiple selects, `checkboxes` and multiple media are stored as JSON.

- Option source `icons` lists the `PublicIcon` set (4.5); field type `icon` picks an admin `IconKey`.
- `fieldsToZod` checks a `select`, `radio` or `checkboxes` value against its options when they are an `Option[]`.
  With an `OptionSource` it checks only the shape (a string, or a string array with `multiple` or for
  `checkboxes`, each at most 200 characters), because the list is loaded at render time. A handler that needs
  the value to be in the list checks it itself (ai-assistant's `tone`, plugins.md).
- `file` (backup zips, CSV files for tables and newsletter) exists only in action dialogs and `form` views. The
  admin then sends the call as `multipart/form-data` (JSON values in a part named `values`, the file in a part named
  after the field). Core writes the file to `/data/tmp` (refusing it above `maxMb`, at most 4096, or when free space
  would drop under `FOLIO_MIN_FREE_MB`), passes `values.<field> = {path, originalName, size, mime}` to the handler,
  and deletes the temp file after the handler returns unless the handler moved it. `accept` lists extensions
  (`.zip`, `.csv`), checked against the name and, for `.zip`, the magic bytes.
- A `static` field takes its value from the load data under its own key (`source` route, resource row or settings
  values); `image` expects a URL (a `data:image/png` URL is allowed), `link` an object `{label, href}`.
- `zodIssueMessage(issue, t)` turns a zod issue from `fieldsToZod` into text through the admin keys
  `server.validation.<code>` (`too_small`, `too_big`, `invalid_format`, ...) with the issue's limits as vars;
  the server (7.2) and `SchemaForm` both use it.

### 9.6 The plugin API object (`@folio/plugin-api`)

Parts marked with a `uses` value throw `"<id> did not declare "<use>""` when the manifest lacks it. Unmarked
parts are always there.

```ts
interface PluginApi {
  readonly id: string; readonly version: string; readonly folioVersion: string;
  log: Logger;                                                   // debug, info, warn, error(msg, fields?)
  z: typeof z;
  t(key: string, vars?: Record<string, string | number>, lang?: string): string;
  html: typeof html; escape(s: string): string; safeUrl(href: string, lang?: string): string;
  sanitize(html: string, policy: 'post' | SanitizePolicy): string;     // SanitizePolicy = sanitize-html options
  csv: { parse(text: string): string[][]; stringify(rows: unknown[][]): string };   // guards = + - @ with '
  slugify(text: string, lang?: string): string;                  // the rules of 11.5 (@folio/shared/lang)
  format: { date(ms: number, style?: 'long' | 'medium' | 'short' | 'iso', lang?: string): string;   // site timezone;
            day(isoDate: string, style?: 'long' | 'medium' | 'short', lang?: string): string;  // 'iso' gives the
            number(n: number, lang?: string): string };          // calendar date, YYYY-MM-DD. day() formats a
                                                                 // `date` field value (YYYY-MM-DD) as that calendar
                                                                 // day, with no timezone shift
  net: { ipInList(ip: string, list: string[]): boolean;          // entries: IPv4, IPv6 or CIDR; IPv4-mapped IPv6
         isIpOrCidr(s: string): boolean };                       // matches IPv4 (@folio/shared/util/net.ts)
  richtext: { render(value: Inline | Paragraphs | ListJSON, ctx?: RenderContext): SafeHtml;   // renderInline (4.2)
              text(value: Inline | Paragraphs | ListJSON): string;                            // textOf (4.2)
              blocksText(blocks: Block[]): string };   // plain text of translatable attrs, document order
  unfiltered(html: string, savedBy: number | null): SafeHtml;    // uses 'unfiltered'; see below
  ValidationError: new (message: string, path?: string, vars?: Record<string, string | number>) => Error;
  HttpError: new (status: number, code: string, message?: string, vars?: Record<string, string | number>) => Error;
                                 // message: a key in the plugin's domain, or literal text after '=' (7.2)

  hooks: {
    addFilter<K extends keyof FilterMap>(name: K, fn: FilterFn<K>, opts?: { priority?: number }): () => void;
    addAction<K extends keyof ActionMap>(name: K, fn: ActionFn<K>, opts?: { priority?: number }): () => void;
    applyFilters<T>(name: string, value: T, ctx?: unknown): Promise<T>;   // own hooks are named '<id>.<name>'
    doAction(name: string, payload?: unknown): Promise<void>;
  };

  // read helpers over core data (always there)
  posts: { get(id: number): Post | null; byGroup(group: string, lang?: string): Post | null;
           query(q: PostQuery): { items: Post[]; total: number }; permalink(p: Post, lang?: string): string;
           ancestors(id: number): PostSummary[]; textOf(p: Post): string;
           getMeta(id: number, key: string): unknown; setMeta(id: number, key: string, value: unknown): void };
  terms: { get(id: number, lang?: string): Term | null; list(taxonomy: string, lang?: string): Term[];
           ofPost(postId: number, taxonomy: string, lang?: string): Term[] };
  users: { get(id: number): User | null; byEmail(email: string): User | null; byLogin(login: string): User | null;
           can(user: User, cap: string, object?: unknown): boolean;   // byEmail and byLogin ignore case
           list(q?: { role?: Role | Role[]; includeDisabled?: boolean; limit?: number; offset?: number }):
             { items: User[]; total: number };                   // limit 1-500, default 100, ordered by id
           meta: { get(userId: number, key: string): unknown; set(userId: number, key: string, v: unknown): void;
                   delete(userId: number, key: string): void } };   // keys are stored as '<id>.<key>'
  options: { get<T = unknown>(name: string, lang?: string): T };
  languages: { list(): Language[]; default(): string };
  urls: { absolute(path: string): string; home(lang?: string): string; admin(path: string): string;
          public(path: string, lang?: string): string; asset(path: string): string };
  site: { renderPath(path: string): Promise<{ status: number; html: string }>;      // internal request, anonymous
          sitemapUrls(): Promise<string[]> };   // renderPath runs the whole site pipeline as an anonymous GET:
                                                // middleware, hooks and response.page_sent, like a visitor;
                                                // request.finished reports ip 127.0.0.1 and userAgent
                                                // 'Folio/<version> (internal)'; sitemapUrls gives absolute URLs
  secret(purpose: string): Buffer;                               // HMAC-SHA256(site_secret, '<id>:<purpose>')
  crypto: { seal(text: string): string; open(sealed: string): string | null };
  antiforgery: { issue(purpose: string): string;
                 verify(token: string, purpose: string, o?: { minAgeMs?: number; maxAgeMs?: number }): boolean;
                 age(token: string, purpose: string): number | null };   // ms since issue; null when not valid
  icons: { svg(name: PublicIcon | SocialService, o?: { size?: number; label?: string; set?: 'public' | 'social' }): SafeHtml };
                                 // inline SVG from @folio/shared/icons; aria-hidden unless a label is given;
                                 // set 'social' for a service name, since `x` is both a PublicIcon and a service
  spam: { check(c: SpamContext): Promise<SpamVerdict> };         // runs core checks, then the spam.check filter
  audit: { log(action: string, target?: string, detail?: string, userId?: number | null): void };
                                 // no core table (D62): fires audit.logged {source, action, target, detail, userId,
                                 // ip} and writes a JSON log line at info level, so the trail reaches docker logs
                                 // when the activity-log plugin is off

  blocks: { register(def: PluginBlockDef): void };                                         // uses 'blocks'
  content: {                                                                               // uses 'content'
    registerPostType(d: PostTypeDef): () => void;
    registerTaxonomy(d: TaxonomyDef): () => void;
    registerMetaFields(d: { postTypes: string[] | '*'; fields: Record<string, FieldSchema> }): () => void;
    registerDocumentPanel(d: DocumentPanelDef): () => void;
    registerToken(d: { name: string; label: string; args?: Record<string, FieldSchema>;
                       render(args: Record<string, string>, ctx: RenderContext): string }): () => void;
  };
  routes: { api(d: ApiRouteDef): void; public(d: PublicRouteDef): void };    // uses 'routes.api' / 'routes.public'
  middleware: { use(d: MiddlewareDef): void };                               // uses 'middleware'
  assets: { register(d: AssetDef): void; enqueue(d: AssetDef & { when?(p: PageCtx): boolean }): void;
            inline(d: InlineAssetDef): void };                               // uses 'assets'
  admin: { addPage(p: AdminPage): void; addDashboardWidget(w: WidgetDef): void;
           addNotice(n: { id: string; level: 'info' | 'warning' | 'error'; text: string;     // text, link label: keys
                          vars?: Record<string, string | number>; capability?: string;
                          dismissible?: boolean; link?: { label: string; href: string } }): () => void;
           registerCommand(c: { id: string; label: string /* key */; keywords?: string[] /* keys */;
                                icon?: IconKey; capability: string;
                                href?: string;           // an admin path, or
                                action?: string          // a declarative ActionDef id of this plugin (9.8)
                              }): void };                // uses 'admin'; ids '<plugin>.<name>'; 13.17
  resources: { define<T>(d: ResourceDef<T>): ResourceHandle<T> };            // uses 'resources'
  settings: { get<T>(lang?: string): T; set(patch: Record<string, unknown>, lang?: string): void;
              onChange(fn: (values: unknown) => void): () => void };         // uses 'settings'
  storage: {                                                                 // uses 'storage'
    kv: { get<T>(k: string): T | undefined; set(k: string, v: unknown, ttlS?: number): void; delete(k: string): void;
          incr(k: string, by?: number, ttlS?: number): number };
    collection<T>(name: string): { insert(d: T): number; get(id: number): T | null; update(id: number, d: T): void;
      list(o: { limit: number; offset: number; order?: 'asc' | 'desc' }): { rows: (T & { id: number; createdAt: number })[]; total: number };
      delete(id: number): void; deleteOlderThan(ms: number): number };
  };
  db: Database;                  // better-sqlite3 handle; only p_<id>_ tables by contract     uses 'db'
  files: { dir: string; path(rel: string): string };   // /data/plugin-data/<id>/, within() checked   uses 'files'
  media: { get(id: number): Media | null; list(q: MediaQuery): { items: Media[]; total: number };
           sharp: typeof sharp; filePath(file: string): string; regenerate(id: number): Promise<void>;
           writeVariant(id: number, size: string, mime: string, data: Buffer): Promise<void>;
           importFile(data: Buffer, o: { name: string; alt?: string; title?: string }): Promise<Media> };   // 'media'
  jobs: { define(kind: string, handler: JobHandler): void;
          enqueue(kind: string, payload?: unknown, o?: { userId?: number; lang?: string }): number };   // 'jobs'
  tasks: { schedule(name: string, schedule: string, fn: () => Promise<void>): void;        // uses 'tasks'
           unschedule(name: string): void };   // schedule() again with the same name replaces the schedule
  mail: { send(m: MailMessage): Promise<MailResult> };                                     // uses 'mail'
  mailTransport: { register(t: MailTransport): void; unregister(id: string): void };       // 'mail.transport'
  http: { fetch(url: string, init?: RequestInit & { timeoutMs?: number; maxBytes?: number }): Promise<Response> };  // 'http'
  auth: { registerChallenge(d: ChallengeDef): void };                                     // uses 'auth'
  translation: { registerProvider(p: TranslationProvider): void };                       // uses 'translation'
  consent: { registerManager(d: { categories: ('necessary' | 'statistics' | 'marketing')[] }): void;   // 'consent'
             record(r: { email?: string; userId?: number; purpose: string /* key */; granted: boolean;
                         policyVersion?: number; lang: string }): void };
                                 // record() needs no use: it writes core's consent_log (5.1) with source = plugin id
  privacy: {                                                                               // uses 'privacy'
    registerExporter(d: { id: string /* '<plugin>.<name>' */; label: string /* key */;
                          exporter(email: string, ctx: { lang: string; page: number }):
                            Promise<{ groups: PrivacyGroup[]; done: boolean }> }): void;
    registerEraser(d: { id: string; label: string /* key */;
                        eraser(email: string, ctx: { lang: string; page: number }):
                          Promise<{ removed: number; retained: number; messages: string[] /* keys */; done: boolean }> }): void;
  };
  webhooks: {                                                                              // uses 'webhooks'
    registerEvent(d: { name: string /* '<plugin>.<event>' */; label: string /* key */ }): void;
    emit(name: string, payload: unknown): void;   // queues deliveries after the current transaction commits;
  };                                              // throws for a name this plugin did not register
  editor: { registerTextAction(d: TextActionDef): void };                                  // uses 'editor'
  core: { backupDatabase(dest: string): Promise<void>;
          stageRestore(o: { zipFile: string } | { dbFile: string; uploadsDir?: string }): Promise<void>;
          requestRestart(reason: string): void; dataDir: string };                       // uses 'core.backup'
}
```

Text a plugin hands to core: every title, label, description, help, option label, message and notice text in
these types (post type and taxonomy labels, block titles and field labels, admin pages, tabs, columns, actions and
their `confirm`, widgets, notices, health checks, analysis checks, challenge labels, token labels and error
messages) is a key in the plugin's domain, which core translates into the language of the person who sees it,
with `vars` where the type has them. A value starting with `=` is literal text shown as written (9.5); it is for
labels people typed in the admin. Core never shows a plugin string untranslated except after `=`.

Types the API names that are not defined elsewhere in this plan:

```ts
type Logger = { debug(msg: string, fields?: object): void; info(...): void; warn(...): void; error(...): void;
                child(fields: object): Logger };                          // 3.5
interface UploadedFile { path: string; originalName: string; size: number; mime: string }   // also file fields (9.5)
interface CommentInput { postId: number; parentId: number | null; userId: number | null; authorName: string;
                         authorEmail: string; authorUrl: string; content: string; lang: string }
interface SpamContext { kind: 'comment' | 'register' | string; text: string; fields: Record<string, string>;
                        author: { name: string; email: string; url: string; ip: string; userAgent: string };
                        postId: number | null; elapsedMs: number | null; honeypot: string; lang: string }
interface FeedItem { title: string; link: string; guid: string; pubDate: number; author: string;
                     categories: string[]; description: string; contentHtml: string | null;
                     enclosure?: { url: string; length: number; type: string } }
interface MenuItemNode { id?: number; kind: 'custom' | 'home' | 'post' | 'term' | 'post_type_archive' | 'language_switcher';
                         postGroup?: string; termId?: number; objectType?: string; url?: string; label: string;
                         titleAttr: string; target: '' | '_blank'; rel: string; classes: string;
                         children: MenuItemNode[] }                       // the menu_items row as a tree (5.1)
interface AdminMenuItem { id: string; label: string; href: string; icon?: IconKey; badge?: number;
                          description?: string;                           // the help bubble's sentence (13.1)
                          position: number; children: AdminMenuItem[] }   // label and description translated
type PatternSummary = Pattern;     // 10.3; a row of GET /api/v1/patterns carries `doc`, which the inserter inserts
type ThemeTokens = ThemeManifest['tokens'];                               // after the parent and child merge (8.6.3)
type ImageSizeName = 'thumbnail' | 'medium' | 'large' | 'xlarge' | 'full' | string;   // D19 plus media.image_sizes
interface ImageSources { src: string; srcset: string; sizes: string; width: number; height: number;
                         sources: { type: string; srcset: string }[] }   // value of media.image_sources (9.7)
type PrivacyGroup = { group: string /* key */;
                      items: Array<Array<{ name: string /* key */; value: string }>> };   // one inner array per row
interface TextActionDef {                                                 // 12.15
  id: string;                                    // '<plugin>.<name>'
  label: string; icon: IconKey; capability: string;   // label: key
  contexts: Array<'selection' | 'block' | 'document' | 'excerpt' | 'title' | 'field' | 'alt'>;
  fields?: FieldDef[];                           // asked for in the popover before running (9.5, D69)
  run(input: { text?: string; html?: string; mediaId?: number; postId?: number; lang: string;
               values: Record<string, unknown>; userId: number },   // userId: who runs it, set by core (D69)
      out: { write(chunk: string): void; signal: AbortSignal }): Promise<{ text: string; notice?: string /* key */ }>;
}
```

Privacy, webhooks and text actions in more detail:

- `api.privacy.registerExporter` and `registerEraser` are the canonical registry (D64). The filters
  `privacy.exporters` and `privacy.erasers` (9.7) receive the registered lists and may reorder or drop entries;
  they cannot add a function that bypasses the registry's paging and timeouts (9.11). Labels, group names, item
  names and messages are keys, translated into the request's `lang`. A plugin that stores an email address or a
  user id registers both, with pages of 100 rows.
- `api.webhooks.emit(name, payload)` sends `payload` as `data` (9.11). Event names are `<plugin>.<event>`; the
  label shows in the Tools > Webhooks events checklist.
- `api.editor.registerTextAction`: `run` writes the suggestion through `out.write` as it arrives and returns the
  full text; it must stop when `out.signal` aborts. A `notice` key (for example "cut short at the length limit")
  is shown above the suggestion. Errors thrown with `HttpError` or a key message are shown in the popover. A
  text action never changes content itself; the editor applies the text only when the person picks an option.
  Core fills `input.userId` from the job's user, so a plugin can keep per-user limits (D69).

`api.unfiltered(html, savedBy)` returns `html` unchanged as `SafeHtml` when the user `savedBy` exists, is not
disabled and has `unfiltered_html` at the time of the call (so `FOLIO_DISALLOW_UNFILTERED_HTML=1` turns it off);
otherwise it returns the result of the `post` sanitize policy. It is the only way a plugin outputs markup that a
person wrote; `check-plugins.mjs` fails a bundled plugin that calls it without declaring `unfiltered`. Inline
scripts in its output get CSP hashes when the output goes into `site.head` (an `html` item), `site.body_open` or
`site.footer` (8.3).

Content extension types:

```ts
interface PostTypeDef {
  name: string;                                  // /^[a-z][a-z0-9_]{0,19}$/, not a core type
  labels: { singular: string; plural: string; addNew?: string;    // i18n keys, or literal text after '=' (9.5)
            byLang?: Record<string, { singular: string; plural: string }> };
            // literal labels per content language for labels people typed; the site's archive titles, feeds and
            // breadcrumbs use byLang[page language], else the label; the admin uses byLang[admin language] the same way
  public: boolean; hierarchical: boolean; hasArchive: boolean;
  rewrite: { slug: string };                     // first URL segment; not reserved (8.2)
  supports: ('title' | 'editor' | 'excerpt' | 'featured_image' | 'comments' | 'revisions' | 'author'
             | 'page_attributes' | 'templates')[];
  capabilityType: 'post' | 'page';
  taxonomies?: string[];
  menu?: { show: boolean; icon?: IconKey; position?: number };
  translatable?: boolean;                        // default true
  searchable?: boolean; inFeeds?: boolean; inSitemap?: boolean;   // defaults: public
}
interface TaxonomyDef {
  name: string; labels: { singular: string; plural: string;
                          byLang?: Record<string, { singular: string; plural: string }> };   // as PostTypeDef
  postTypes: string[]; hierarchical: boolean; public: boolean;
  rewrite: { slug: string }; capability?: { manage: string; assign: string };   // default manage_categories, edit_posts
}
interface DocumentPanelDef {
  id: string; title: string; postTypes: string[] | '*'; position?: 'top' | 'bottom';
  fields: string[];                              // registered meta keys, '<id>.<name>'
  analyze?(input: { title: string; slug: string; excerpt: string; doc: FolioDoc; text: string;
                    meta: Record<string, unknown>; lang: string; postType: string; html: string;
                    postId: number; url: string; adminLang: string; featuredMediaId: number | null }):
    Promise<Analysis> | Analysis;
}
interface Analysis { score: 'good' | 'ok' | 'poor'; checks: { id: string; status: 'good' | 'ok' | 'poor'; message: string }[];
                    preview?: { title: string; url: string; description: string; siteName: string;
                                imageUrl: string | null } }   // the editor draws a search result and a share card
interface PluginBlockDef {
  type: `${string}/${string}`;                   // prefix must equal the plugin id
  title: string; description?: string; category: BlockDef['category']; icon: IconKey; keywords?: string[];
  fields: Record<string, FieldSchema>;           // attributes, defaults and inspector
  supports?: Supports; translatable?: string[];
  container?: Omit<BlockDef['container'], 'orientation' | 'defaultInner'> & {   // JSON only: sent to the admin
    orientation: 'vertical' | 'horizontal';
    defaultInner?: { type: string; attrs?: Record<string, unknown>; inner?: unknown[] }[];   // ids added on insert
  };
  allowedParents?: BlockDef['allowedParents'];
  dynamic?: boolean;                             // reads data at render time; never cached in the editor
  assets?: { style?: string[]; script?: string[] };   // handles registered with api.assets.register
  version?: number; migrations?: BlockDef['migrations'];
  render(attrs: any, ctx: RenderContext & { blockId: string; inner: SafeHtml; innerBlocks: Block[] }):
    SafeHtml | Promise<SafeHtml>;              // innerBlocks: the raw children (containers), [] for leaves
}
```

In `analyze`, `lang` is the post's content language, `adminLang` the language of the person editing, `url` the
post's permalink as it would be after the save, and `html` the document rendered in `preview` mode. Analysis
messages come back translated (`api.t(key, vars, input.adminLang)`); the editor shows them as plain text.

Meta keys are stored as `<plugin id>.<field name>` in `post_meta`. Translations copy all meta; `translatable`
fields go to machine translation and the source column. Public meta fields appear in `PostView.meta` and in
`GET /api/v1/posts/:id` without `context=edit`.

### 9.7 Hooks

Callbacks run by priority (default 10, lower first), then by registration order. They may be async. Render-time
filters time out after 2 s, save-time hooks after 10 s. A throwing callback is logged (9.4) and skipped, except:
a deliberate `api.ValidationError` from `post.before_save` or `comment.before_save`, which rejects the save with a
422; an `api.HttpError` or `api.ValidationError` from `media.before_store`, which rejects the upload with that
error; and, for a file whose type was added by `media.upload_types` (not a core type), any other error or a
timeout in a `media.before_store` callback, which rejects the upload with 415 `unsupported_media_type`, so a file
a plugin exists to clean (an SVG) is never stored as it came. Types live in `@folio/shared/hooks` (`FilterMap`, `ActionMap`); adding a hook means adding it there and
here.

Actions:

| Name | Payload | Fired |
|---|---|---|
| `app.init` | `{}` | all active plugins loaded |
| `app.ready` | `{port}` | server listening |
| `app.shutdown` | `{}` | SIGTERM, before the database closes |
| `plugin.activated`, `plugin.deactivated` | `{id, by: UserRef \| null}` | |
| `theme.switched` | `{from, to, by: UserRef \| null}` | |
| `post.saved` | `{post, previous, isNew, user}` | after a save commits (not autosaves) |
| `post.status_changed` | `{post, from, to, user}` | |
| `post.published` | `{post}` | first publish, including a scheduled post going live |
| `post.trashed`, `post.restored` | `{post, user}` | |
| `post.deleted` | `{post, user, by: UserRef \| null}` | `by` is the acting user, null for the CLI and tasks (the trash purge) |
| `post.lock_taken` | `{post, from: UserRef, to: UserRef}` | a lock was taken over (12.10) |
| `post.path_changed` | `{post, oldPath, newPath}` | a published post's URL changed |
| `translation.created` | `{post, source, prefill}` | |
| `term.saved`, `term.deleted` | `{term, isNew?}` | |
| `menu.saved`, `menu.deleted` | `{menu}` | |
| `option.updated` | `{name, value, previous, by: UserRef \| null}` | values of `site_secret` and secret settings are never passed (`'[secret]'`) |
| `template.saved` | `{template}` | user template created or changed |
| `content.changed` | `{kind: 'post' \| 'term' \| 'menu' \| 'option' \| 'theme' \| 'plugin' \| 'part' \| 'media' \| 'comment' \| 'language' \| 'template', ids}` | once per request, task run or job after anything that can change public pages (a scheduled post going live and a starter import count); `plugin` with `ids: [<plugin id>]` after a plugin's activation, deactivation, settings save or a write through its resource routes |
| `media.uploaded`, `media.deleted`, `media.sizes_generated` | `{media, user?}` | |
| `media.edited` | `{media, user, ops: {rotate?, flip?, crop?, restore?: true}}` | after a crop, rotate, flip or restore original (13.6); `content.changed` kind `media` also fires |
| `comment.created` | `{comment, verdict}` | |
| `comment.status_changed` | `{comment, from, to}` | |
| `user.created`, `user.deleted` | `{user, reassignTo?, by: UserRef \| null}` | `by` null for the CLI, WXR import and public registration |
| `user.updated` | `{user, previous}` | |
| `user.role_changed` | `{user, from: Role, to: Role, by: UserRef \| null}` | also fires from `user set-role` and bulk role changes |
| `user.invited` | `{user, by: UserRef \| null}` | an invite created or resent |
| `auth.invite_accepted` | `{user}` | the person set a password from an invite |
| `auth.login` | `{user, ip, method: 'password' \| 'challenge'}` | |
| `auth.login_failed` | `{login, ip, reason: 'password' \| 'locked' \| 'challenge' \| 'disabled' \| 'denied' \| 'app_password'}` | `password` also covers accounts with no password (pending invites, imported authors) |
| `auth.logout`, `auth.password_changed` | `{user}` | |
| `app_password.created` | `{user, id, name}` | |
| `app_password.revoked` | `{user, id, by: UserRef \| null}` | |
| `audit.logged` | `{source, action, target, detail, userId, ip}` | every `api.audit.log` call (9.6, D62) |
| `privacy.request_created` | `{request, by: UserRef \| null}` | `request` is `{id, kind, status, lang}`; the email address is not in the payload |
| `privacy.request_confirmed` | `{request}` | the data subject confirmed, or an admin skipped confirmation |
| `privacy.export_ready` | `{request}` | the zip is built |
| `privacy.erased` | `{request, removed, retained}` | all erasers ran |
| `webhook.failed` | `{webhook, delivery}` | a delivery used its last retry (9.11) |
| `update.requested` | `{by: UserRef}` | Update now wrote the request file (13.15) |
| `update.finished` | `{state, from, to}` | at the next start, when `status.json` shows a finished run not yet reported |
| `import.finished` | `{jobId: number \| null, counts, dryRun}` | a WXR import or dry run ended (13.16); `jobId` is null when `folio import-wxr` ran it |
| `import.old_paths` | `Array<{oldPath, postId, lang}>` | after a real import, for every published item whose WordPress path differs from its new path; the redirects plugin turns them into rules |
| `editor.text_action_run` | `{id, user, context, postId}` | a text action started (12.15); no text in the payload |
| `mail.sent` | `{message, transport, messageId}` | |
| `mail.failed` | `{message, transport, error}` | |
| `request.finished` | `{area, method, path, status, lang, userId, ip, userAgent, referrer, durationMs, contentType, servedBy}` | every request, from `res.on('finish')`, cache hits included; `servedBy` is `res.locals.folioServedBy` when a middleware set it (9.10), else `core`; `path` and `referrer` are redacted (15.6) |
| `response.page_sent` | `{path, query, lang, status, html, headers, cacheable, maxAgeS, startedAt}` (`query`: the raw query string without `?`, `''` when none; `startedAt`: when the request arrived, ms) | after a site page is rendered by core |
| `site.not_found` | `{path, lang, referrer, ip}` | before the 404 page renders; `path` and `referrer` are redacted (15.6) |
| `language.added`, `language.removed` | `{code}` | |
| `job.finished` | `{job}` | |

`UserRef` is `{id, login, displayName}`; it survives in logs after the user is deleted. Every action whose payload
has `by` sets it to the person who made the change, and to `null` when the CLI or a task did.

Filters:

| Name | Value | Context |
|---|---|---|
| `post.before_save` | `PostInput & {type, lang}` | `{user, isNew, previous}` |
| `comment.before_save` | `CommentInput` | `{post, user, ip}` |
| `spam.check` | `SpamVerdict` (`{verdict: 'ok' \| 'hold' \| 'spam', score: number, reasons: string[]}`) | `SpamContext` (9.6) |
| `query.posts` | `PostQuery` | `{area, kind}` |
| `content.blocks` | `Block[]` | `RenderContext` |
| `block.render` | `SafeHtml` | `RenderContext & {block}` |
| `content.html` | `SafeHtml` | `RenderContext & {post}` |
| `post.excerpt` | `string` | `{post, lang}` |
| `post.permalink` | `string` | `{post, lang}` |
| `document.title` | `string[]` (parts, joined with " - ") | `PageCtx` |
| `site.head` | `HeadItem[]` | `PageCtx` |
| `site.body_open`, `site.footer` | `SafeHtml[]` | `PageCtx` |
| `body.class` | `string[]` | `PageCtx` |
| `template.hierarchy` | `string[]` | `PageCtx` |
| `template.context` | `TemplateContext` | `PageCtx` |
| `part.blocks` | `Block[]` | `{area, lang, theme}` |
| `menu.items` | `MenuItemView[]` | `{location, lang}` |
| `language_switcher.items` | `LanguageLinkView[]` | `RenderContext` |
| `templates.list` | `TemplateSummary[]` | `{scope, lang}` |
| `feed.item` | `FeedItem` | `{post, lang}` |
| `sitemap.entries` | `SitemapEntry[]` (`{loc, lastmod, alternates, postId?, termId?, userId?}`) | `{lang, kind}` |
| `robots.txt` | `string` | `{}` |
| `http.headers` | `Record<string, string>` | `{area, status, path}` |
| `csp.directives` | `Record<string, string[]>` | `{area}` |
| `response.html` | `string` | `PageCtx & {status}` |
| `media.upload_types` | `UploadType[]` (`{ext, mime, kind, sniff(buf): boolean, maxMb?}`) | `{user}` |
| `media.before_store` | `{buffer, mime, ext, name}` | `{user}` |
| `media.image_sizes` | `ImageSizeDef[]` (`{name, width, height?, crop}`) | `{}` |
| `media.encode_options` | `EncodeOptions` (`{maxPx, jpeg: {quality, mozjpeg, progressive}, png: {compressionLevel, palette, quality}, webp: {quality}}`, from `media_max_px` and `media_jpeg_quality` with `mozjpeg: false`, `progressive: true`, `compressionLevel: 9`, `palette: false`, `quality: 90`, webp `quality: media_jpeg_quality`) | `{mime, user}` |
| `media.image_sources` | `ImageSources` (`{src, srcset, sizes, width, height, sources: {type, srcset}[]}`) | `{media, size}` |
| `mail.message` | `MailMessage` | `{purpose}` |
| `auth.before_login` | `{allow: true} \| {allow: false, code, message, vars?}` (`message` a key in the plugin's domain) | `{login, ip, user, lang}` (`lang`: the login screen's language) |
| `auth.login_redirect` | `string` | `{user}` |
| `user.capabilities` | `string[]` | `{user}` |
| `auth.app_passwords_allowed` | `boolean` (default true) | `{user}` |
| `privacy.exporters` | the registered exporter list (`{id, label, owner}[]`, in run order) | `{email, lang}` |
| `privacy.erasers` | the registered eraser list | `{email, lang}` |
| `webhook.payload` | the payload object | `{webhook, event}` |
| `import.post_meta` | `Record<string, unknown>`: meta to set on the imported post | `{wpPost, post}` (the parsed WXR item and the new post) |
| `caps.map_meta` | `string[]` (primitive capabilities needed) | `{cap, user, object}` |
| `admin.menu` | `AdminMenuItem[]` | `{user}` |
| `site_health.checks` | `HealthCheck[]` (`{id: '<owner>.<name>', label, status: 'good' \| 'recommended' \| 'critical', message, vars?, fix?: string, link?: {label, href}}`; label, message, fix and link label are keys of the owner's domain; `fix` is one line on how to fix it; the UI shows good as Pass, recommended as Warn and critical as Fail, 13.9) | `{lang}` |

`PageCtx` is `{req, lang, query, post, theme, area}` for the page being rendered: `query` is
`TemplateContext['query']` (8.4), `post` the `PostView` of singular views or `null`, `theme` the active theme's
`{id, parent, settings, layout}`, `area` `site` or `preview`.

A spam reason is a string `<owner>.<code>`: `core.honeypot`, `core.too_fast`, `core.links`, `core.hold_word`,
`core.block_word`, `antispam.ip_blocklist`, and so on. Admin screens show `t('comments.reason.<code>')` (domain
`admin`) for `core` reasons and `t('reason.<code>')` (domain `plugin.<owner>`) for plugin reasons, and the raw string
when the key is missing.

### 9.8 Declarative admin: resources, pages, widgets

Most plugin screens need no client code. Core builds list tables, edit forms, actions, CSV import and export and
dashboard widgets from these definitions.

```ts
interface ResourceDef<T> {
  name: string;                                   // /^[a-z][a-z0-9-]{0,31}$/
  label: { singular: string; plural: string };
  storage: { table: string } | { collection: string };
      // table: a p_<id>_ table with `id INTEGER PRIMARY KEY`, one column per field named as the field key in
      // snake_case (postTypes -> post_types; JSON text for structured values), created_at, updated_at (ms);
      // fields of type static and hidden need no column
  fields: Record<string, FieldSchema>;
  list: { columns: (string | { field: string; format?: 'text' | 'datetime' | 'email' | 'url' | 'badge'
                                 | 'number' | 'bytes' | 'boolean'; sortable?: boolean })[];
          search?: string[]; filters?: { field: string; kind: 'select' | 'boolean' | 'date-range' }[];
          defaultSort?: { field: string; dir: 'asc' | 'desc' }; perPage?: number; emptyText?: string };
  form?: { sections?: { title: string; fields: string[] }[] };
  capability: { read: string; write: string };
  create?: boolean; edit?: boolean; delete?: boolean;      // default true
  confirmPassword?: boolean;                               // writes need a recent confirm-password (14.3)
  csv?: { export?: boolean; import?: boolean };
  actions?: ActionDef[];
  badge?(): number;                                        // count next to the menu item
  hooks?: { beforeSave?(row: T, c: { isNew: boolean; user: User; previous: T | null }): T | Promise<T>;
            afterSave?(row: T, c: { isNew: boolean; user: User }): void | Promise<void>;
            beforeDelete?(row: T, c: { user: User }): void | Promise<void>;   // throw HttpError(409, 'in_use')
            afterDelete?(row: T): void | Promise<void>;
            decorate?(row: T, c: { user: User; lang: string }): T };   // fills computed values (static fields)
                                                                       // before a row goes to the list or form
}
interface ActionDef {
  id: string; label: string; scope: 'row' | 'bulk' | 'toolbar' | 'form';
  capability?: string; confirm?: string; danger?: boolean;
  confirmPassword?: boolean;                               // the admin asks for the password first (14.3)
  fields?: Record<string, FieldSchema>;                    // asked for in a dialog first
  run(i: { ids: (number | string)[]; values: Record<string, unknown>; user: User; lang: string }): Promise<ActionResult>;
}                                                          // lang: the admin language of the user
type ActionResult = {
  message?: string; vars?: Record<string, string | number>;   // message: a key, or literal text after '='
  level?: 'success' | 'info' | 'warning' | 'error';
  reload?: boolean; navigate?: string; jobId?: number;
  download?: { filename: string; contentType: string; body: string | Buffer } | { url: string };
};
interface AdminPage {
  id: string; title: string;                               // URL /admin/ext/<plugin>/<id>
  menu: { parent: 'top' | 'content' | 'media' | 'comments' | 'appearance' | 'plugins' | 'users'
                  | 'tools' | 'settings' | 'profile'; position?: number; icon?: IconKey };
  capability: string;
  badge?: { resource: string };
  view:
    | { kind: 'resource'; resource: string }
    | { kind: 'settings'; actions?: ActionDef[] }          // the manifest settings form
    | { kind: 'form'; fields: Record<string, FieldSchema>; source: string; actions?: ActionDef[];
        save?: boolean }                                   // save: false hides the Save button (default true)
          // source: plugin API route; GET returns values, PUT saves them
    | { kind: 'dashboard'; widgets: WidgetDef[]; actions?: ActionDef[] }
    | { kind: 'tabs'; tabs: { id: string; title: string; view: AdminPage['view'] }[] }
    | { kind: 'module'; module: string };                  // 'admin/<file>.js'
}
interface WidgetDef {
  id: string; title: string; capability?: string;
  kind: 'number' | 'chart' | 'table' | 'list' | 'text';
  source: string;                                          // plugin API route returning WidgetData
  span?: 1 | 2 | 3; refreshS?: number;
  chart?: { type: 'line' | 'bar'; x: string; series: { key: string; label: string }[] };
  columns?: { key: string; label: string; format?: 'text' | 'number' | 'bytes' | 'datetime' | 'percent' }[];
                                                           // kind 'table': which row keys to show, in order
  link?: { label: string; page: string };
}
type WidgetData =
  | { value: number; label?: string; delta?: number; format?: 'number' | 'bytes' | 'percent' }
  | { rows: Record<string, string | number>[] }           // chart and table
  | { items: { title: string; url?: string; meta?: string }[] }
  | { text: string };
```

Resource CSV files use the field keys as column headers (`keepRest`, not `keep_rest`), plus `id`, `createdAt`
and `updatedAt` on export; import ignores those three and static fields.

Bulk on resource lists: a list gets row checkboxes and a bulk menu when it has `delete` (core adds "Delete", one
confirm for the selection, `beforeDelete` per row, failures listed per row) or any `ActionDef` with scope `bulk`.
A bulk call takes at most 500 ids, like the core bulk routes (13.4). Each plugin's section in `docs/plugins.md`
names its bulk actions, or says it has none.

Routes core adds for these (7.4): `/api/v1/ext/:plugin/res/:resource...` for resources and
`POST /api/v1/ext/:plugin/pages/:page/actions/:action` for form and toolbar actions on non-resource pages.
Actions on `settings` and `dashboard` views show as buttons above the view and are `toolbar` or `form` scope; a
page inside `tabs` is addressed as `<page id>.<tab id>` in that route. A `source` (form, widget, `{route}` options)
is a path under the plugin's API routes and may carry a query string (`/stats?range=30d`). An action that returns
`jobId` makes the admin show `JobProgress` until the job ends, then reload the view.

Admin URLs (for `navigate` and links): a page is `/admin/ext/<plugin>/<page>`, a tab `?tab=<tab id>`, a resource
row's form `/admin/ext/<plugin>/<page>/<resource>/<rowId>` and a new row `.../<resource>/new`. Resource lists may
name `createdAt` and `updatedAt` as columns, sort fields and `date-range` filters without declaring them.
Dashboard widgets show on the plugin's dashboard page and, when added with `admin.addDashboardWidget`, on the main
dashboard. Charts are drawn by the admin's own SVG components (`admin/src/ui/Chart`), no chart library.

Module pages (escape hatch): `admin/<file>.js` exports `default function mount(el: HTMLElement, Folio):
() => void`. `window.Folio` is `{React, ui: {Button, Field, SchemaForm, ListTable, Chart, Modal, Notice, Tabs},
api: {get, post, put, patch, del}` (CSRF handled), `t(key, vars)` (plugin domain), `navigate(path)`,
`can(cap)`, `user`}. No bundled plugin needs one; `docs/plugins.md` must say so for each plugin.

### 9.9 Assets, CSP and consent

```ts
interface AssetDef {
  handle: string;                       // '<plugin>/<name>'
  kind: 'script' | 'style';
  src: string;                          // path inside the plugin's assets/
  area?: 'site' | 'admin';              // default 'site'
  where?: 'head' | 'footer';            // scripts; default 'footer'. Styles always go in the head
  defer?: boolean; module?: boolean;
  consent?: 'statistics' | 'marketing';
  version?: string;                     // cache buster; default the plugin version
}
interface InlineAssetDef {
  handle: string; kind: 'script' | 'json';   // json: <script type="application/json" id="<handle>">
  code: string | ((p: PageCtx) => string);
  where?: 'head' | 'footer'; consent?: 'statistics' | 'marketing'; when?(p: PageCtx): boolean;
}
```

- `register` makes a handle available to blocks (`assets` in a block def) without loading it on every page;
  `enqueue` loads it on every page where `when` is true; `inline` adds code.
- Core computes `sha256-<base64>` for every inline script it outputs (asset API, trusted html blocks) and adds it
  to `script-src`. `json` inline items need no hash.
- With no consent manager registered, `consent` is ignored. With one (the cookie-consent plugin), consent-tagged
  scripts render as `<script type="text/plain" data-folio-consent="<category>" data-src="...">` (inline ones keep
  their code inside), and the manager's script turns them into real scripts after consent. Their hashes are
  already in the CSP, so they run when activated.
- Embed placeholders (4.5) carry `data-folio-consent-embed="marketing"`. Without a consent manager each one loads
  only on its own click. With one, the manager's script loads every core placeholder on the page once marketing
  consent is given; a click on a single placeholder loads only that one and stores nothing. A plugin never wraps
  `core/embed` in a placeholder of its own.
- Public CSP defaults (14.6) plus `csp.directives` additions; a plugin that injects an outside script (analytics
  tags) adds exactly those hosts. The embed and map frame hosts are already in the core `frame-src`.

### 9.10 Routes and middleware

```ts
interface ApiRouteDef {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;                         // Express 5 path under /api/v1/ext/<plugin>
  capability: string | 'public';
  body?: ZodType; query?: ZodType;
  rateLimit?: { windowS: number; max: number };
  upload?: { field: string; maxMb: number; accept?: string[] };    // multipart to /data/tmp, ctx.file
  confirmPassword?: boolean;            // needs a recent POST /auth/confirm-password (5 min)
  stream?: boolean;                     // handler writes to res itself (downloads)
  handler(req: Request, res: Response, ctx: RouteCtx): unknown;   // a returned value is sent as JSON
}
interface PublicRouteDef {
  method: 'GET' | 'POST';
  path: string;                         // mounted at /x/<plugin><path> and /<prefix>/x/<plugin><path>
  rateLimit?: { windowS: number; max: number };
  body?: ZodType;                       // urlencoded or JSON
  handler(req: Request, res: Response, ctx: PublicRouteCtx): unknown;
}
interface RouteCtx { user: User | null; ip: string; file?: UploadedFile; can(cap: string, o?: unknown): boolean;
                   lang: string;          // public routes: the page language from the path prefix; API routes:
                                          // the `?lang` query when given, else the default content language
                   adminLang: string }    // the user's admin language (11.1); Accept-Language without a session
interface PublicRouteCtx extends RouteCtx {
  renderPage(p: { title: string; html: SafeHtml; status?: number; noindex?: boolean }): Promise<void>;   // through the theme
}
interface MiddlewareDef {
  phase: 'early' | 'after_session';
  areas?: ('site' | 'api' | 'admin' | 'preview' | 'plugin-public' | 'uploads')[];   // default ['site']
  priority?: number;
  handler(req: Request, res: Response, next: () => void,
          ctx: { area: string; lang: string | null; ip: string; hasSessionCookie: boolean; user: User | null;
                 renderPage?(p: { title: string; html: SafeHtml; status?: number; noindex?: boolean;
                                  layout?: string; headers?: Record<string, string> }): Promise<void>;
                 renderPost?(id: number, o?: { status?: number; noindex?: boolean;
                                               headers?: Record<string, string> }): Promise<void> }): unknown;
}
```

- Public POST routes take no-JS form posts. Core checks `Origin` when present; the plugin checks an
  `api.antiforgery` token it put in the form. API routes get the normal CSRF check.
- A middleware may end the response (cache hit, redirect, 503). In `early` the user is always `null`. A middleware
  that answers sets `res.locals.folioServedBy = '<plugin id>'` so `request.finished` reports it.
- A middleware that lets a request through which other visitors would be refused (maintenance mode letting an
  allowed IP or a bypass cookie see the site) sets `res.locals.folioPrivate = true`; core then reports the page as
  not `cacheable` (8.3).
- `renderPage` and `renderPost` exist in the `after_session` phase for the `site` area only. They render through the
  active theme (a page with that title and body, or that post in its own layout, read regardless of its status) in
  the request's language, apply the page hooks of 8.3 and end the response. Their pages are never `cacheable`.
- Plugin API errors use the error format of 7.2 (`throw new api.HttpError(404, 'not_found')`).

### 9.11 Services

- Storage: `kv` (with TTL and `incr`, for rate counters and usage counters), `collection` (schemaless JSON
  records), `db` for own tables (5.3), `files` for files under `/data/plugin-data/<id>/`.
- Jobs: `JobHandler = (payload, ctx: {progress(done, total?, message?), log(line), signal: AbortSignal, user,
  lang}) => Promise<unknown>` (`lang`: the admin language of the user who started it; `message` and log lines are
  shown as written, so handlers translate with `api.t(key, vars, ctx.lang)`). Jobs run in lanes (D67): the
  `default` lane runs one job at a time, and the `webhooks` lane runs up to 4 next to it, so a delivery never
  waits behind a starter import or a WXR import. A job with `run_after` starts no earlier than that time. Plugin
  jobs use the default lane. The return value goes to `jobs.result`. Jobs still `running` at boot become
  `failed` with "interrupted"; queued jobs with a future `run_after` stay queued. The admin's `JobProgress`
  component polls `GET /api/v1/jobs/:id`.
- Tasks: `schedule` takes `every:<seconds>` (at least 60), `daily:HH:MM` or `weekly:<1-7>:HH:MM` in the site
  timezone. A 30 s tick runs due tasks one at a time with a 5 min timeout; `running_since` prevents overlap.
- Mail (`server/src/runtime/mail.ts`, W3; jobs and tasks live beside it):

  ```ts
  interface MailMessage { to: string | string[]; cc?: string[]; bcc?: string[]; replyTo?: string;
                          subject: string; text: string; html?: SafeHtml; purpose: string; lang?: string;
                          headers?: Record<string, string> }
  interface MailTransport { id: string; label: string; send(m: MailMessage & { from: string }): Promise<{ messageId?: string }> }
  type MailResult = { status: 'sent'; messageId?: string } | { status: 'not_configured' } | { status: 'failed'; error: string };
  ```

  Core sets `from` from `mail_from_name` and `mail_from_address`, applies `mail.message`, and sends through the
  registered transport (the last one registered while active). With none, `send` returns `not_configured` and
  the dashboard shows "Email is not set up" with a link to the smtp plugin. Core purposes: `password-reset`,
  `comment-moderation`, `new-user`, `invite`, `privacy-confirm`, `privacy-export-ready`, `privacy-erased`. Core mails are written in the recipient's admin language (`users.locale`, else
  the option `admin_language`; a reset mail for an unknown address is never sent) from `server.mail.*` keys;
  mails to the site's own address use `admin_language`. Plugins do the same with `api.t(key, vars, lang)` and set
  `lang` on the message.
- HTTP: `http.fetch` allows `http:` and `https:` only, defaults to a 10 s timeout and 5 MB, follows at most 3
  redirects, refuses link-local addresses (`169.254.0.0/16`, `fe80::/10`, cloud metadata), allows the LAN (a
  self-hosted LibreTranslate) and sends `User-Agent: Folio/<version>`. WXR media downloads (13.16) use the same
  rules with the upload size limit.
  - Webhook mode (core only, `server/src/webhooks/deliver.ts`): the same function with no redirects followed,
    a 10 s timeout, and a refusal of loopback, RFC 1918, `100.64.0.0/10` and `fc00::/7` as well, unless
    `FOLIO_ALLOW_PRIVATE_WEBHOOKS=1`. The URL is checked when a webhook is saved and again on every attempt,
    after resolving DNS once and connecting to that address (DNS pinning).
  - Exception: the ai-assistant plugin calls `api.anthropic.com` through the official `@anthropic-ai/sdk`, not
    through `api.http.fetch` (D65). The SDK's `baseURL` is never taken from settings. This is allowed because
    plugins are trusted code (9.1); `scripts/check-plugins.mjs` allows the SDK import in that plugin only.
- Privacy (`server/src/privacy/`, W3, D64): exporter and eraser ids are `<owner>.<name>`. Core runs the
  registered list (after the `privacy.exporters` or `privacy.erasers` filter) one entry at a time, calling page
  1, 2 and so on until `done`. Each call has 10 s; an error or timeout is recorded for that entry, and the others
  still run. Registrations end on deactivate. Core registers `core.users` (account fields, role, sessions with
  created, last seen and user agent, application password names and dates, and `user_meta` except secrets; its
  eraser deletes no account and reports `retained: 1` with the message `privacy.msg.user_retained`),
  `core.comments` (comments by `author_email`; the eraser sets the name to the translated "Anonymous", blanks
  email, URL, IP and user agent, and keeps the text) and `core.consent` (exports and deletes the `consent_log`
  rows with that email). The export zip (`export-zip.ts`, yazl) holds `export.json` (`{site, email, createdAt,
  groups: [{exporter, group, label, items}]}`, labels in the request's language) and `export.html` (readable,
  inline CSS, no script, every value escaped).
- Webhooks (`server/src/webhooks/`, W3, D61): core maps its events from hooks: `post.published` from
  `post.published`; `post.updated` from `post.saved` when the post was already published; `post.trashed`,
  `post.deleted` and `media.uploaded` from the hooks of the same name; `comment.created` from `comment.created`;
  `comment.approved` from `comment.status_changed` to approved; `user.created` from `user.created`. Plugins add
  `<plugin>.<event>` names with `api.webhooks.registerEvent` and fire them with `api.webhooks.emit`. `data` is
  `PostSummary` plus `link` for posts, the comment without email, IP or user agent, `Media`, and `{id, login,
  displayName, role}` for users; plugin payloads go as given, after the `webhook.payload` filter.
  - Delivery: one job per webhook and event in the `webhooks` lane, queued after the transaction commits. A
    `POST` of JSON `{id, event, createdAt, site: {url, name}, data}` (`id` is the delivery id) with
    `Content-Type: application/json`, `User-Agent: Folio/<version>`, `X-Folio-Event`, `X-Folio-Delivery` and
    `X-Folio-Signature: sha256=<hex HMAC-SHA256 of the raw body with the webhook's secret>`.
  - Timeout 10 s; only a 2xx counts as success; redirects are not followed. Retries at 1 min, 10 min, 1 h, 6 h
    and 24 h through `jobs.run_after`; after the last one the delivery is `failed` and `webhook.failed` fires.
  - Each attempt updates `webhook_deliveries` (status code, duration, the first 2 KB of the response). The task
    `core.webhook_deliveries_purge` deletes deliveries older than 14 days. Secrets are never logged.
- Text actions (`server/src/extensions/text-actions.ts`, W10, 12.15): the registry of `api.editor.registerTextAction`
  plus in-memory runs. A run calls the action's `run` with an `AbortSignal` that the DELETE route, a closed
  stream for more than 60 s, plugin deactivation and shutdown abort. Runs keep no text after they are dropped
  (5 min after the end) and write no content.
- Auth challenges:

  ```ts
  interface ChallengeDef { id: string; label: string; appliesTo(user: User): boolean | Promise<boolean>;
                           fields: Record<string, FieldSchema>;
                           verify(user: User, values: Record<string, unknown>): Promise<boolean> }
  ```

  After a correct password, core collects the challenges that apply. With any, it stores an `auth_challenges`
  row (5 min, 5 attempts) and answers `{challenge}`; the login screen renders the fields; `POST
  /api/v1/auth/challenge` verifies and creates the session.
- Spam (`server/src/comments/spam.ts`, W7): `api.spam.check(context)` starts from core's verdict (honeypot filled or under 3 s: `spam`; more links than
  `comments_max_links` or a hold word: `hold`; a block word: `spam`), then runs the `spam.check` filter. Comments
  map `ok` to approved or pending by `comments_moderation`, `hold` to pending, `spam` to spam.
- Translation providers:

  ```ts
  interface TranslationProvider {
    id: string; label: string;
    languages(): Promise<{ source: string[]; target: string[] }>;   // cached 24 h
    translate(r: { source: string; target: string; format: 'text' | 'html'; segments: string[] }): Promise<string[]>;
  }
  ```

  The machine-translate plugin registers its providers here, and ai-assistant registers `claude` (label
  "Claude"), which returns one string per segment and fails when the count differs.

- Backup hooks for the backup plugin (`core.backup`): `backupDatabase(dest)` runs better-sqlite3's online
  `backup()`. `stageRestore` checks `PRAGMA integrity_check` and that the schema is not newer than the code,
  then copies into `/data/restore-pending/`. `requestRestart(reason)` answers the request, then exits the
  process with code 0 after 1 s; compose's `restart: unless-stopped` brings it back, and at start core applies a
  pending restore before opening the database (the current database moves to `backups/replaced-<ts>.sqlite`;
  when the restore holds uploads, the current `uploads/` moves to `backups/replaced-<ts>-uploads/`).
- Backup archive format (written by the backup plugin, read by `stageRestore({zipFile})` and the CLI `restore`):
  a zip with `folio-backup.json` at the root (`{format: 'folio-backup', version: 1, folio, schema, createdAt,
  siteUrl, includes: ('database' | 'uploads' | 'themes' | 'plugins')[], files: number, bytes: number}`),
  `folio.sqlite`, and optionally `uploads/`, `themes/<id>/` and `plugins/<id>/` (installed ones only). Core reads
  it with the zip rules of 14.2 and the limits raised to 200,000 entries and the free disk space; `themes/` and
  `plugins/` entries replace folders of the same id under `/data`.

### 9.12 The bundled plugins

All 23 live in `folio/plugins/<id>/`, ship in the image, start inactive (backup is activated by the install wizard
when its box stays ticked), have a settings page when they have settings, have strings in en, sv, nb, da and fi,
have tests that run without network access, and get README screenshots of their admin screen and, where they
have one, their public output. Each plugin's full spec (fields, tables, routes, screens, tests) is in
`docs/plugins.md`; it may only use the API parts below.

| id | What it does | WordPress plugins in that slot | `uses` |
|---|---|---|---|
| `seo` | Per-post SEO title, description, focus keyphrase, noindex, canonical, Open Graph and X cards, JSON-LD (Article, WebSite, Organization, BreadcrumbList), editor analysis panel, breadcrumbs block, sitemap exclusions | Yoast SEO, Rank Math, All in One SEO | blocks, content, settings, admin, media, assets |
| `forms` | Form builder (text, email, phone, textarea, select, checkboxes, radio, date, number, consent, hidden; required, placeholder, width), form block, submissions inbox with CSV, notification and autoresponder mail, honeypot, time trap, rate limit, success message or redirect | Contact Form 7, WPForms, Ninja Forms | blocks, routes.public, routes.api, resources, admin, db, mail, tasks, settings, assets, privacy, webhooks |
| `antispam` | Local scoring of comments and form posts (honeypot, time, links, blocklists of words, IPs and emails, repeated content, script heuristics, rate per IP), reasons in the spam queue, stats widget | Akismet, Antispam Bee | settings, storage, db, tasks, admin, routes.api |
| `cache` | Full-page cache for anonymous GETs (memory LRU plus disk), purge on `content.changed`, ETag and cache headers, HTML minify, gzip and brotli, sitemap preload after a purge, stats | LiteSpeed Cache, WP Super Cache, W3 Total Cache, Autoptimize | middleware, files, settings, storage, jobs, tasks, admin, routes.api |
| `security` | Stricter login lockouts, TOTP two-factor with QR code and backup codes, security headers (HSTS over HTTPS), author probing blocked, IP and CIDR blocklist, security log | Wordfence, Really Simple Security, Limit Login Attempts Reloaded, Two Factor | auth, middleware, settings, db, resources, tasks, admin, routes.api, privacy |
| `backup` | Zip backups of the database (online backup) plus uploads and settings in `/data/backups`, daily or weekly schedule and retention, download, restore from a backup or an uploaded zip, whole-site export and import for moving | UpdraftPlus, All-in-One WP Migration, Duplicator | core.backup, jobs, tasks, routes.api, resources, admin, settings, db, privacy, webhooks |
| `smtp` | SMTP transport for core mail, from name and address, test email, mail log with status and resend | WP Mail SMTP, Post SMTP | mail.transport, mail, settings, db, resources, tasks, admin, privacy |
| `analytics` | Cookie-free page view stats stored locally (daily salted hash for unique visitors, referrer host, path), dashboard widget and stats page with charts, optional GA4, Plausible or Matomo tag that respects consent | Site Kit by Google, MonsterInsights, Jetpack Stats | db, tasks, admin, assets, settings, routes.api |
| `code-snippets` | Header, body-open and footer HTML, CSS and JS snippets with page-type rules and on/off switches, gated by `unfiltered_html`, hosts added to the CSP | WPCode, Insert Headers and Footers | resources, admin, assets, db, unfiltered |
| `custom-fields` | Field groups (text, textarea, number, url, email, select, checkbox, date, color, image, rich text, repeater) attached to post types by rules, edited in an editor panel, stored as post meta, exposed to templates and through a `custom-fields/field` block | Advanced Custom Fields | content, blocks, resources, admin, db, routes.api, media |
| `redirects` | 301, 302, 307 and 410 rules (exact, prefix, regex), automatic rule when a published path changes, 404 log with "Create redirect", hit counts, CSV import and export | Redirection | middleware, resources, admin, db, tasks, settings, webhooks |
| `image-optimizer` | Re-encode on upload (quality), WebP and AVIF variants served with `<picture>` and `srcset`, maximum dimension, metadata removal, bulk optimize with progress, sanitized SVG upload | Smush, EWWW, Imagify, Safe SVG | media, jobs, tasks, settings, admin, db, routes.api |
| `cookie-consent` | Consent banner and preferences (necessary, statistics, marketing), per-language texts, scripts held until consent, anonymized consent log, policy link | CookieYes, Complianz, Cookie Notice | consent, assets, routes.public, resources, db, tasks, settings, admin |
| `extra-blocks` | Accordion/FAQ (FAQPage JSON-LD), tabs, testimonials, pricing table, icon list, counters, countdown, alert, map (OpenStreetMap, always click-to-load through `ctx.embedPlaceholder`), team member, logo strip | Spectra, Kadence Blocks, Essential Addons | blocks, assets |
| `content-types` | Custom post types and taxonomies made in the admin (labels, slug, hierarchical, supports, archive, menu icon) | Custom Post Type UI | content, resources, admin, db |
| `tables` | Table manager with a grid editor and CSV import and export, table block with optional sort, search and pagination (small vanilla JS) | TablePress | resources, blocks, assets, admin, db, routes.api |
| `toc` | Table of contents block and automatic insertion by post type and heading count, heading anchors, reading time, smooth scrolling | Easy Table of Contents, Reading Time WP | blocks, settings, assets |
| `share` | Share buttons with plain share URLs (email, LinkedIn, Facebook, X, Bluesky, Mastodon, WhatsApp, copy link), automatic insertion by post type | AddToAny, Jetpack sharing | blocks, settings, assets, routes.public |
| `newsletter` | Signup block, subscribers with double opt-in through core mail, unsubscribe link, CSV export, optional Mailchimp audience sync | Mailchimp for WordPress, MailPoet, Newsletter | blocks, routes.public, routes.api, resources, admin, db, mail, http, jobs, tasks, settings, assets, privacy, webhooks |
| `maintenance` | Coming soon or maintenance mode: a chosen page or a built-in one, 503 with Retry-After in maintenance mode, logged-in users and allowed IPs see the site, a bar in the admin while on | SeedProd Coming Soon, WP Maintenance Mode | middleware, settings, admin |
| `machine-translate` | Translation provider for "pre-fill with machine translation" and the Translations screen: DeepL or LibreTranslate (URL and key in settings), usage counter | TranslatePress automatic, WPML/Polylang machine translation | translation, http, settings, storage, admin, routes.api |
| `activity-log` | Logins, failed logins, logouts, content saved, published, status changed, trashed and deleted, settings changed, plugins and themes switched, users and roles changed, media uploaded and deleted, application passwords, privacy requests; filters, CSV export, retention, dashboard widget, privacy exporter and eraser | WP Activity Log, Simple History | db, resources, admin, tasks, settings, privacy, routes.api |
| `ai-assistant` | Assist actions in the editor through the Claude API: draft from a prompt, rewrite, shorten, fix grammar, change tone, summarize to excerpt, alt text from an image, SEO title and description; a translation provider for machine translation; per-user rate limit; monthly token counter | AI Engine, Jetpack AI Assistant | settings, editor, translation, storage, media, admin, routes.api |

Hooks and services the plugins rely on (`docs/plugins.md` gives the details): seo (`site.head`, `document.title`,
`sitemap.entries`, document panel `analyze` with `preview`, `ctx.head`, `assist: true` on its title and
description fields, `import.post_meta` for Yoast and Rank Math meta), forms and newsletter (`api.spam.check`,
`api.antiforgery`, `api.mail`, `ctx.cache`, `api.richtext`, `api.privacy`, `api.consent.record`,
`api.webhooks.registerEvent` and `emit` for `forms.submitted` and `newsletter.subscribed`, `.confirmed`,
`.unsubscribed`), antispam (`spam.check`, `comment.status_changed`), cache (`early` middleware,
`response.page_sent`, `content.changed`, `response.html`, `api.site.renderPath`, `app.shutdown`, the `cache_epoch`
option, a "Clear cache" command), security (`auth.before_login`, `auth.login_failed`, `auth.login`,
`auth.registerChallenge`, `auth.app_passwords_allowed`, `http.headers`, `early` middleware, `sitemap.entries`,
`site_health.checks` including `security.proxy`, `user.deleted`, `api.privacy`), backup (`core.backup`,
`site_health.checks`, a "Back up now" command, `api.webhooks.registerEvent` and `emit` for `backup.created` and
`backup.failed`, an `api.privacy` eraser that reports the archives as retained), smtp (`mailTransport.register`,
`mail.sent`, `mail.failed`, `api.privacy`), analytics (`request.finished`, `csp.directives`, consent-tagged inline
assets, `app.shutdown`), code-snippets (`site.head`, `site.body_open`, `site.footer`, `api.assets.inline`,
`csp.directives`, `api.unfiltered`), custom-fields (`registerMetaFields`, `registerDocumentPanel`,
`template.context`), redirects (`early` middleware, `post.path_changed`, `site.not_found`, `import.old_paths`, an
"Add redirect" command, `api.webhooks.registerEvent` and `emit` for `redirects.404_logged`), image-optimizer
(`media.encode_options`, `media.upload_types`, `media.before_store`, `media.sizes_generated`, `media.edited`,
`media.image_sources`, `api.media.writeVariant`), cookie-consent (`consent.registerManager`, `site.footer`; its
script loads the core embed placeholders after marketing consent, 9.9), extra-blocks (`ctx.head`, block assets,
`innerBlocks`, `ctx.embedPlaceholder` for the map), tables (block assets), toc (`content.blocks`, `content.html`,
`body.class`, `ctx.root`), share (`content.blocks`), maintenance (`after_session` middleware with `renderPost` and
`renderPage`, `admin.addNotice`, a mode toggle command), machine-translate (`translation.registerProvider`,
`http.fetch`), activity-log (`auth.login`, `auth.login_failed`, `auth.logout`, `post.saved`,
`post.status_changed`, `post.deleted`, `post.lock_taken`, `option.updated`, `plugin.activated`,
`plugin.deactivated`, `theme.switched`, `user.created`, `user.role_changed`, `user.deleted`, `media.uploaded`,
`media.deleted`, `media.edited`, `auth.password_changed`, `auth.invite_accepted`, `user.invited`,
`app_password.created` and `.revoked`, `privacy.*`, `update.*`, `import.finished`, `audit.logged`,
`api.users.byEmail`, `admin.addDashboardWidget`, `api.privacy`, the plugin routes `/recent` and `/logins`; it
stores `ipKey(ip)`, never a full IP), ai-assistant (`api.editor.registerTextAction`,
`api.translation.registerProvider`, `user.capabilities` for `use_ai_assistant`, `site_health.checks` for
`ai-assistant.key`, `api.media.filePath` and `api.media.sharp` for alt text, `api.storage.kv.incr` for the rate
limit and the monthly counter, the plugin routes `/key`, `/usage/month`, `/usage/history` and `/tones`, the
official `@anthropic-ai/sdk` instead of `api.http.fetch`, 9.11). Plugins add palette entries with
`api.admin.registerCommand`: cache "Clear page cache", backup "Back up now", maintenance "Turn maintenance mode
on or off" and redirects "Add redirect". Forms are blocks inside pages, so forms registers no command.

A plugin's manifest settings form opens from its row on the Plugins screen (`/admin/plugins/:id/settings`, 13.5).
Plugins that also want it in a menu add an admin page with `view: {kind: 'settings'}`.

### 9.13 Testing plugins

`@folio/plugin-api/testing`:

- `createTestApi({id, settings?, now?})` gives a real `PluginApi` over an in-memory database with core schema and
  the plugin's migrations applied, a capturing mail transport (`mailbox`), a fake clock, and `http.fetch`
  restricted to `127.0.0.1` so tests can run a fake provider on port 0. It also captures webhook events
  (`kit.webhooks.emitted`, an array of `{name, payload}`), exposes the registered privacy exporters and erasers
  (`kit.privacy.exporters`, `kit.privacy.erasers`) and the registered text actions (`kit.editor.textActions`), so
  a test can call them directly.
- `createTestApp({plugins, seed?})` boots the whole server on a temp data directory with those plugins active and
  returns a supertest agent plus `loginAs(role)`.

Every bundled plugin has tests in `plugins/<id>/test/`, run by the root `vitest` with no network access.
ai-assistant mocks the SDK with `vi.mock('@anthropic-ai/sdk')`; no test calls the Claude API.
`scripts/check-plugins.mjs` checks for each bundled plugin: a valid manifest, every `uses` entry actually called
and every called part declared, i18n files for the five languages with the same keys, table names with the right
prefix in migrations, no import of `trustedHtml`, and the screenshots `docs/plugins.md` names.

## 10. Templates, patterns, template parts and starter sites

### 10.1 Names

| UI name | What it is | Stored as |
|---|---|---|
| Templates | a starting point for a new page or post, copied once | built-ins: files; user: `templates` rows (`scope` page or post) |
| Patterns | a section inserted as a copy | built-ins: files; user: `templates` rows (`scope` pattern) |
| Synced patterns | a section kept the same everywhere it is used | `posts` rows, `type = 'pattern'`, used through `core/pattern-ref` |
| Layout | the theme skeleton a page uses (8.6.5) | `posts.layout` |
| Header & footer | template parts of the active theme, per language | `posts` rows, `type = 'part'`, slug `<theme>/<area>` |
| Starter sites | a theme, settings, pages, menus, parts and demo content imported in one go | files in `templates/starters/` |

Code keeps the technical names (template, pattern, part, starter).

### 10.2 Page templates

Sources and ids:

| Source | Where | Id |
|---|---|---|
| Core | `folio/templates/pages/<slug>.json` | `core:<slug>` |
| Theme | `themes/<id>/page-templates/<slug>.json` (child first) | `theme:<id>:<slug>` |
| Plugin | `plugins/<id>/templates/<slug>.json` (active plugins) | `plugin:<id>:<slug>` |
| User | `templates` row | `user:<uuid>` |

Built-ins stay in files, loaded into an in-memory registry at start and when themes or plugins change; they are
never copied into the database. Filter `templates.list` may change the list.

```ts
type TemplateScope = 'page' | 'post' | 'pattern';
interface TemplateSummary {
  id: string; scope: TemplateScope; name: string; description: string; category: string;
  layout: string | null; lang: string | null; thumbnailUrl: string | null;
  source: 'core' | 'theme' | 'plugin' | 'user' | 'import'; editable: boolean;
  needs: { plugins: string[] };           // plugins whose blocks have no $fallback and are inactive
}
interface Template extends TemplateSummary { doc: FolioDoc }

interface PageTemplateFile {              // templates/pages/<slug>.json, page-templates/, plugin templates/
  format: 'folio-page-template'; version: 1;
  slug: string; scope: 'page' | 'post';
  name: Marker; description: Marker;      // $t markers (10.6)
  category: 'landing' | 'business' | 'about' | 'contact' | 'blog' | 'portfolio' | 'food' | 'events'
          | 'personal' | 'nonprofit' | 'education' | 'utility';
  layout?: string;                        // suggested layout key
  requires?: { plugins: string[] };
  blocks: TemplateBlock[];                // blocks without ids; markers allowed (10.6)
}
interface TemplateFile {                  // export and import: <name>.folio-template.json
  format: 'folio-template'; version: 1; folio: string; exportedAt: string;
  templates: { uuid: string; scope: TemplateScope; synced?: boolean; name: string; description: string;
               category: string; layout?: string; lang?: string; doc: FolioDoc;
               thumbnail?: string;        // data:image/jpeg;base64, at most 200 KB
               requires?: { blocks: string[] } }[];
}
```

The 21 built-in page templates (content and look in `docs/templates.md`; the first 20 come from the first
addendum, and `privacy-policy` is the starting privacy policy the starter sites use):

| Slug | Category | Scope | Notes |
|---|---|---|---|
| `landing-product` | landing | page | may use extra-blocks and forms with `$fallback` |
| `business-home` | business | page | |
| `about` | about | page | |
| `services` | business | page | |
| `pricing` | business | page | extra-blocks pricing table with a columns fallback |
| `contact` | contact | page | forms/form with a fallback paragraph and `mailto:` button |
| `team` | about | page | |
| `faq` | about | page | extra-blocks accordion with a headings-and-paragraphs fallback |
| `portfolio-grid` | portfolio | page | |
| `case-study` | portfolio | page | |
| `blog-post-hero` | blog | post | |
| `restaurant-menu` | food | page | |
| `event` | events | page | extra-blocks countdown with a fallback |
| `coming-soon` | utility | page | layout `landing` |
| `resume` | personal | page | |
| `nonprofit-donate` | nonprofit | page | |
| `course` | education | page | |
| `careers` | business | page | |
| `testimonials` | business | page | |
| `thank-you` | utility | page | layout `landing` |
| `privacy-policy` | utility | page | id `core:privacy-policy`; the same blocks as the `core:privacy-policy` pattern (10.3), text from the `common.privacy.*` keys; the starter sites build their privacy page from it |

Editor flows:

- New page or post opens "Choose a starting point": Blank first, then categories, search, cards with the
  thumbnail (`templates/pages/thumbnails/<slug>.jpg`, 640 px, made by the screenshots spec) or, for user
  templates without one, a lazy live preview (`POST /api/v1/render/preview` into `<iframe
  sandbox="allow-same-origin" srcdoc>`). A template that `needs` a plugin shows "Needs the Forms plugin" and,
  for administrators, an Activate link. Picking one calls `POST /api/v1/posts {type, lang, templateId}`; the
  server resolves markers in the post's language, assigns new block ids and sets the suggested layout.
- Document menu: "Save as template" (name, description, category, scope) creates a `templates` row.
- `/admin/appearance/templates` (Appearance > Templates, 13.1): tabs Templates, Patterns, Synced patterns. Actions: Edit (opens
  the editor in template mode), Duplicate (the only way to change a built-in), Export (selected, as
  `TemplateFile`), Import (`mode=skip` keeps existing uuids, `copy` makes new ones), Delete, Set thumbnail.

### 10.3 Patterns

```ts
interface PatternFile {                   // templates/patterns/, themes/<id>/patterns/, plugins/<id>/patterns/
  format: 'folio-pattern'; version: 1;
  slug: string; title: Marker; category: 'hero' | 'features' | 'call-to-action' | 'testimonials' | 'pricing'
    | 'team' | 'gallery' | 'contact' | 'text' | 'header' | 'footer' | 'posts';
  keywords?: string[]; requires?: { plugins: string[] }; blocks: TemplateBlock[];
}
interface Pattern {
  id: string;                             // core:<slug> | theme:<id>:<slug> | plugin:<id>:<slug> | user:<uuid> | synced:<group>
  title: string; category: string; keywords: string[]; source: TemplateSummary['source'];
  synced: boolean; doc: FolioDoc;         // resolved in the requested language
}
type PatternSummary = Pattern;            // a row of GET /api/v1/patterns (7.4); there is no single-pattern route,
                                          // so the list carries `doc` and the inserter inserts from it
```

- Unsynced: inserted with `cloneWithNewIds()`; user ones are `templates` rows with `scope = 'pattern'`.
- Synced: a `posts` row of type `pattern` per language, sharing a translation group. "Save as pattern" with
  "Keep in sync" on creates the row from the selected blocks (new ids) and replaces the selection with one
  `core/pattern-ref {ref: <group>}`. The canvas shows it read-only with a purple outline and "Edit pattern (used
  on 12 pages)" and "Detach" (replaces it with a copy of its blocks, new ids).
- `pattern_usage` is rebuilt on every save; deleting a used synced pattern answers 409 `in_use` with the usage
  list unless `?force=1`, after which references render nothing and the editor offers to remove them.
- The inserter's Patterns tab lists all sources by category; patterns drag onto the canvas like blocks (12.9).
- `core:privacy-policy` (category `text`, templates.md 5.12) is the starter privacy policy, built from the
  `common.privacy.*` blocks in five languages and marked in its lead as a starting point to adapt and check
  against what the site does. The page template `core:privacy-policy` (10.2) holds the same blocks, and the
  starter sites build their privacy page from that template. Settings > Privacy inserts this pattern as a draft
  page ("Create privacy policy page", 13.12). Core reads the `locales/templates/common/` group for both, so that
  group is used outside the starters too.

### 10.4 Template parts (Header & footer)

`/admin/appearance/site-editor` (Appearance > Header & footer, capability `edit_theme_options`):

- Lists the active theme's areas (`header`, `footer`, `sidebar` and any theme-defined area such as `topbar`).
- A language bar like the post editor's (11.6). Where a language still uses the default language's part, it
  offers "Create Swedish header", which copies the part with the same block ids into a new row in the same
  translation group.
- Opens the same editor in part mode: no title, no document panel fields except language, the Site category
  first in the inserter (site title, logo, tagline, navigation, language switcher, search, social links).
- Save calls `PUT /api/v1/parts/:area?lang=`; the first save creates the `posts` row (slug `<theme>/<area>`,
  status `published`). "Reset to theme default" calls `DELETE`. Parts have revisions and locks through the post
  routes.
- Resolution on the site is in 8.6.6. Switching themes shows a dialog offering to copy edited parts to the new
  theme (`copyParts`); parts of a parent theme apply to its children until a child has its own.

### 10.5 Starter sites

```ts
interface StarterFile {                   // templates/starters/<slug>/starter.json
  format: 'folio-starter'; version: 1;
  slug: string; name: Marker; description: Marker;
  theme: string;                          // must be a bundled theme
  themeSettings?: Record<string, unknown>;
  options?: Partial<Record<'posts_per_page' | 'site_tagline' | 'date_style' | 'comments_default_open', unknown>>;
  recommendedPlugins?: string[];
  screenshot: string;                     // 'screenshot.jpg' in the starter folder, 1280 px
  pages: { key: string; title: Marker; slug: Marker; template?: string; blocks?: TemplateBlock[];
           layout?: string; front?: true; postsPage?: true; privacy?: true; parent?: string }[];
           // template: a page template id ('core:services'); a page has template or blocks, not both;
           // layout defaults to the template's suggested layout; parent: another page's key
  posts?: { title: Marker; excerpt?: Marker; category?: Marker; tags?: Marker[];
            featuredMedia?: MediaMarker; blocks: TemplateBlock[]; daysAgo: number }[];   // demo posts
  menus?: Record<string, StarterMenuItem[]>;      // by theme location
  parts?: Record<string, TemplateBlock[]>;        // by area; omitted areas use the theme default
}
type StarterMenuItem = ({ page: string } | { custom: string; label: Marker } | { home: true; label?: Marker })
  & { children?: StarterMenuItem[] };
```

The 6 starter sites:

| Slug | Theme | Pages (at least) | Recommended plugins |
|---|---|---|---|
| `business` | harbor | home, services, about, team, contact, blog, privacy | forms, seo |
| `agency` | studio | home, work (portfolio-grid), case study, services, contact | forms, seo |
| `restaurant` | base | home, menu, about, contact, privacy | forms |
| `blog` | journal | home (posts), about, contact | seo, share, toc |
| `portfolio` | studio | home, projects, about, resume, contact | forms |
| `event` | fjord | home (event), schedule, venue, register, thank you | forms, cookie-consent |

Import (`server/src/templates/starters.ts`):

1. `POST /api/v1/starters/:slug/plan` returns what would be created, changed and skipped; the dialog shows it
   with check boxes: Apply theme, Apply theme settings, Apply site options (the starter's `options`: tagline,
   posts per page, date style, comments), Import demo posts, Activate recommended plugins (each plugin
   separately), Set the home page, Use these menus.
2. `POST /api/v1/starters/:slug/import` runs as a job. It first switches the theme (when ticked) and activates
   the ticked plugins, so their blocks are registered when `$fallback` markers resolve (10.6). It never overwrites or
   deletes:
   - Pages and posts are new rows in the default language, pages published, demo posts published with dates
     `daysAgo` in the past. A slug clash gets `-2`. Categories and tags of demo posts are matched by slug in the
     default language and created when missing.
   - Menus are new rows; locations are assigned only when empty or when "Use these menus" is ticked.
   - Parts are created only where no part row exists for the theme, area and language; others are listed as
     skipped.
   - `front_page` and `posts_page_group` change only with "Set the home page". A starter without a `front`
     page sets `front_page = 'posts'` then. `privacy_page_group` is set from the `privacy` page when it is
     empty.
   - Theme, theme settings and site options change only when ticked; `site_tagline` is written for the default
     language.
   - Media from `$media` markers is reused when it was imported before (matched by `media.meta.core.art`).
3. The job result lists every created row with links; the dialog shows it.

The install wizard runs the same import with all boxes ticked except demo posts (its own box).

### 10.6 Markers in template, pattern, part and starter files

Files hold no block ids and no literal sample text. At insert or import, `resolveTemplate()` (`@folio/shared/
templates`, with server callbacks for media) replaces:

| Marker | Allowed where | Result |
|---|---|---|
| `{"$t": "key", "vars"?: {...}}` | any string value; any `Inline` value (gives one text node); the `text` of a text node | the translation in the target language (domain `templates` for core files, `theme.<id>` or `plugin.<id>` for theirs), English as fallback |
| `{"$media": "art:<name>"}` | any media id value (`mediaId`, gallery items, `featuredMedia`) | a media id; the SVG is looked up in the file's own `art/` folder (a theme's, child then parent, or a plugin's), then in `templates/art/`, rasterized by sharp to a JPEG at the SVG's own width (at most 1920 px) and imported once, tagged `media.meta.core.art = "<name>"`; its alt text is `{"$t": "art.<name>"}` in the domain of the folder the SVG came from (`templates` for `templates/art/`), whatever file named it |
| `{"$link": "page:<key>"}` | any link value | in starter sites `folio:post/<group>` of the page made from that key, also inside a page template the starter uses (`page:home` gives `/` when the starter has no `home` page, any other missing key `#`); in templates, patterns and theme part files, `home` gives `/` and anything else `#` |
| `"$fallback": TemplateBlock[]` | a key on a block | used instead of the block when its type is not registered at insert time; dropped otherwise |
| `{"$date": {"days": n, "time": "HH:MM"}}` | any `datetime` value (`extra-blocks/countdown` `target`) | the time `HH:MM` in the site timezone, `n` days after the insert or import, in ms |

The file types (`@folio/shared/templates`):

```ts
type Marker = string | { $t: string; vars?: Record<string, string | number> };   // a plain string only without letters
type MediaMarker = { $media: `art:${string}` };
interface TemplateBlock {                 // a Block (4.1) without `id`; any attribute value may be a marker
  type: string; v?: number; attrs?: Record<string, unknown>; inner?: TemplateBlock[];
  $fallback?: TemplateBlock[];            // [] drops the block when its type is not registered
}
interface PartFile { v: 1; blocks: TemplateBlock[] }   // themes/<id>/parts/<area>.json
```

The resolver (`shared/src/templates/resolve.ts`):

```ts
type ResolveMode = 'insert' | 'part-default';
interface ResolveTemplateOptions {
  lang: string;                           // the target language; `$t` resolves in it, English as fallback
  domain: string;                         // `templates`, `theme.<id>` or `plugin.<id>`
  mode: ResolveMode;
  t: Translate;                           // t() for `domain` in `lang` (@folio/shared/i18n; server: translatorFor)
  isRegistered(type: string): boolean;    // false: the block's `$fallback` is used
  media(name: string): Promise<number>;   // `$media`: imports the art once (or finds it), gives its media id
  link?(key: string): string;             // `$link` in starters; without it `home` gives '/', any other key '#'
  timeZone: string;                       // the site timezone, for `$date`
  now?: number;                           // insert or import time in ms; default Date.now()
  part?: { theme: string; area: string }; // `part-default` mode: whose default part this is
}
function resolveTemplate(blocks: readonly TemplateBlock[], opts: ResolveTemplateOptions): Promise<Block[]>;
```

In `insert` mode (templates, patterns, starters) every block gets a new random id. In `part-default` mode (8.6.6
step 4) ids are `b_` + the first 10 hex characters of sha256(`<theme>/<area>/<path of the block in the tree>`),
taken from `opts.part`, so every render of a theme's default part, and the row the site editor creates from it,
has the same ids.

Core string keys: `common.*`, `art.*`, `tpl.<template-slug>.*`, `pattern.<slug>.*`, `starter.<slug>.*`, in
`locales/templates/<group>/<lang>.json` with the groups `common` (keys `common.*` and `art.*`), `page-<slug>` (one
per page template), `patterns`, and `starter-<slug>` (one per starter site), so parallel agents never edit the
same file. A Swedish editor who picks a template gets Swedish sample text. Art is abstract (shapes and gradients),
with no people, faces, logos, letters or real brands; `scripts/gen-art.mjs` makes the SVGs reproducible from a seed
(`docs/templates.md` lists every piece). `templates/art/art.json` lists each piece (`name`, `width`, `height`,
`motif`, `palette`, `seed`); `check-templates.mjs` draws each one again in memory and fails when a file differs
or is missing.

`scripts/check-templates.mjs` also fails a template, pattern, part or starter file that holds a string with a
letter (`\p{L}`) at a translatable path of a block (`BlockDef.translatable`, 4.4) or in a `Marker` field (`name`,
`title`, `description`, `slug`, `label`, `excerpt`, `category`, `tags`): human text is always a `$t` marker. Literal
punctuation and symbols (`© `, ` · `) and the values of non-text attributes (`level`, `variant`, `href` such as
`#pricing`, slugs of palette colors) are fine.

### 10.7 Limits and safety

- Import and save run the save pipeline (4.9) with the importing user's capabilities: html blocks follow 4.8,
  rich text is JSON validated by zod, unknown block types stay opaque.
- Template files: 5 MB per file, 200 templates per file, the document limits of 4.1 per template.
- Thumbnails are re-encoded by sharp (640 px JPEG). Imported media ids are dropped; `$media` markers are the only
  way a file brings images.

### 10.8 Tests

`roundtrip` (export then import gives identical documents), `import-sanitize` (a `<script>` in an html block from
an editor is stripped; unknown types kept and not rendered), `insert` (new unique ids; `$t` in Swedish;
`$fallback` used when extra-blocks is off and dropped when on), `synced` (one edit shows on two pages; a pattern
that references itself stops; deleting a used pattern gives 409), `parts` (Swedish header on `/sv/`, fallback to
the default language, reset, the `landing` layout omits it, a parent's edited part applies to a child),
`starter` (plan matches import; a second import creates new pages and reuses art; nothing existing changes
without its box), `caps` (an author gets 403 on templates, an editor 403 on parts).

## 11. Languages

Two systems that share code (`@folio/shared/i18n`, `@folio/shared/lang`) but nothing else: UI strings (the admin,
theme and plugin text, translated through `t()`) and content (posts, terms, menus, parts and options, translated
per language as separate rows).

### 11.1 UI string catalogs

Files are flat JSON, one per domain, area and language:

```json
{ "content.pages.title": "Sidor",
  "content.pages.count": { "one": "{count} sida", "other": "{count} sidor" },
  "editor.saved_at": "Sparat {time}" }
```

| Domain | Files | Holds |
|---|---|---|
| `admin` | `locales/admin/<area>/<lang>.json` | the admin SPA, install wizard, API error messages, mail sent by core |
| `site` | `locales/site/<lang>.json` | strings any theme needs: read more, search, comments, pagination, the untranslated notice, password form, the click-to-load embed text (`site.embed.*`, in the page language) |
| `templates` | `locales/templates/<group>/<lang>.json` | sample text of core page templates, patterns and starter sites |
| `theme.<id>` | `themes/<id>/i18n/<lang>.json` | theme labels and theme strings |
| `plugin.<id>` | `plugins/<id>/i18n/<lang>.json` | plugin labels, settings, admin pages, public text |

Shipped languages: `en` (source), `sv`, `nb`, `da`, `fi`. Every shipped key exists in all five files.

`createTranslator({catalogs, lang, locale})` returns `t(key, vars?)`:

- Plurals: when the value is an object, `Intl.PluralRules(locale).select(vars.count)` picks the category,
  falling back to `other`.
- Interpolation: `{name}` from `vars`; numbers are formatted with `Intl.NumberFormat(locale)`.
- Lookup order: override for lang (`string_translations`) > shipped lang > shipped base language (`pt-br` to
  `pt`) > English > the key itself (logged once per key).
- Theme views look up `theme.<id>`, then the parent theme's domain, then `site`. Plugins look up `plugin.<id>`,
  then `site`.
- `formatDate(ms, style, {locale, timeZone})` and `formatNumber` wrap Intl with the site timezone. The image has
  full ICU (Node's default); a test asserts a Finnish month name.

The server reads `/app/locales` and the extension `i18n/` folders at start, merges database overrides, and serves
`GET /api/v1/i18n/bundle?lang=&domains=` with fallbacks applied and an `ETag`. The admin loads the bundle for the
user's language before the first render; `locales/admin/**/en.json` is bundled into the admin as the text shown
if the bundle fails.

Admin language: `users.locale`, else the option `admin_language`, else `en`. Admin languages are the five shipped
plus rows in `ui_languages`. Admin tables sort with `Intl.Collator(locale)`, so å, ä and ö sort after z in
Swedish.

`npm run i18n:check` (`scripts/i18n-check.mjs`, CI) scans `packages/**/*.{ts,tsx}`,
`packages/server/src/install/views/*.njk`, `themes/**/*.njk`, `themes/**/theme.json`,
`themes/**/{parts,patterns,page-templates}/*.json`, `plugins/**/src/**/*.ts`, `plugins/**/plugin.json`,
`plugins/**/{templates,patterns}/*.json` and `templates/**/*.json` for `t('...')` calls, `$t` markers and label
keys, maps each file to its domain by path, and fails with `file:line missing key "x" in admin/editor/en.json`.
Dynamic keys are declared in a comment: `// i18n-keys: content.status.draft content.status.published`. It also
fails on a key defined twice, on a placeholder present in English but missing in a translation, and on a plural
missing a category of `Intl.PluralRules(lang).resolvedOptions().pluralCategories`. With `--complete` it also fails
on an English file without its sv, nb, da and fi siblings. P0 and P1 check English only: a translation that
exists is checked, a missing one is not an error. From P2 on, `npm run i18n:check` runs with `--complete`, so
all five languages are required.

Labels inside plugin definitions (fields, resources, pages, widgets, blocks, post types, notices, health checks)
are object values a text scan cannot tell from other strings, so a runtime test checks them:
`server/test/extensions/plugin-strings.test.ts` (W10) activates every bundled plugin in `createTestApp`, walks
every definition it registered and fails on a label that is neither `=` literal text nor a key present in all five
of the plugin's catalogs. The theme tests (W6) do the same for every label key in each merged `theme.json`.

### 11.2 Translations screen (`/admin/translations`, capability `manage_translations`)

- Language select listing the content languages and the admin languages, with "Add language" (searchable
  native names from the built-in list, 11.11), which adds an admin language (`POST /api/v1/ui-languages`).
- Domain select: Admin, Public site, Built-in templates, each theme, each plugin.
- Progress: "412 of 530 translated, 6 changed in English". Filters Missing, Changed in English, Edited here;
  search.
- Rows: key, English source, a textarea that saves on blur, Reset on edited rows. Plurals get one field per
  category with an example number. Placeholders show as chips; a missing placeholder blocks the save (422).
- With a translation provider: "Suggest" per row and "Fill missing" (filled values stay unsaved until reviewed).
- Strings are plain text, at most 2,000 characters, escaped by nunjucks and React.

### 11.3 Export and import format

```json
{ "format": "folio-translations", "version": 1, "domain": "site", "lang": "sv",
  "strings": { "read_more": { "source": "Read more", "translation": "Läs mer" } } }
```

Import also takes a flat `sv.json` like the shipped files (Weblate and Crowdin read flat JSON). It answers
`{added, updated, rejected: [{key, reason}]}`. PO and XLIFF are roadmap.

### 11.4 Content languages

- `languages` rows are the content languages. The install wizard creates the default one; Settings > Languages
  adds more (from the built-in list), sets the default, the URL prefix, the order, `public` (a language is
  hidden from visitors until it is public), `missing_translation` and `browser_language_redirect`.
- Every post row has `lang` and `translation_group`. A translation is another row in the same group. One row per
  group and language (unique index).
- Terms are single rows with names and slugs per language in `term_translations` (D34). A missing name falls
  back to the default language.
- Menus are one row per language in a translation group (D35). Items of kind `post` point at a post translation
  group, so a copied menu links to the Swedish page when one exists; an empty label uses the page title in the
  menu's language.
- Template parts and synced patterns are posts and use the same translation mechanism.
- `site_title` and `site_tagline` have per-language values in `option_translations`; translatable plugin
  settings keep theirs in `plugin_kv` under `$settings:<lang>` (9.4).
- User templates have `lang` (NULL means any language); markers resolve in the page's language.

### 11.5 Slugs

`@folio/shared/lang/slug.ts` lowercases, transliterates per language and joins with dashes:

| Languages | Map |
|---|---|
| sv, fi | ä→a, ö→o, å→a |
| da, nb, nn | æ→ae, ø→o, å→a |
| is, fo | þ→th, ð→d, æ→ae, ö→o |
| de | ä→ae, ö→oe, ü→ue, ß→ss |
| all | other Latin letters lose their diacritics (NFD); characters that remain non-ASCII are dropped |

"Över ön" becomes `over-on`. A slug that ends up empty becomes the post id.

### 11.6 Translating a post

- The editor shows a language bar above the canvas: `EN source`, `SV`, `NB out of date` (amber), `DA +`. A chip
  opens that translation; `+` offers "Copy the English text" and, with a provider, "Copy and pre-fill with
  DeepL".
- `POST /api/v1/posts/:id/translations {lang, prefill}` creates a draft in the same group with the same block ids,
  the same layout, terms, featured image and all meta, `translated_from`, `translated_from_rev` (the source's
  latest revision) and `translated_from_hash`. A second call for the same language answers 409.
- Machine pre-fill collects the title, excerpt, every translatable attribute (4.4 `translatable` paths; Inline
  values through `inlineToHtml`, 4.2) and translatable meta fields, sends them to the provider in chunks of at
  most 50 segments or 30 KB with `format: 'html'`, converts results back with `htmlToInline` (unknown tags
  dropped), and runs the save pipeline. A provider error or timeout still makes the copy and answers with warning
  `machine_translation_failed`. The editor then shows "Machine translated. Read it through before publishing".
- Side by side: next to each block that has translatable attributes, a muted source column shows the source
  text (looked up by block id) with a Copy button. The canvas element gets `lang="<code>"`, so the browser
  spellchecks in that language.
- The posts list has a language filter and a column of language chips.

### 11.7 Out-of-date tracking

`content_hash` is the sha256 of canonical JSON of the title, the excerpt, translatable meta values and every
`{blockId, path, text}` from `translatableText()`, sorted by block id and path. Moving blocks or changing an image
leaves it unchanged; changing any human text changes it.

A translation is out of date when its `translated_from_hash` differs from the source's current `content_hash`. The
editor shows a banner with "Show changes" (`GET /posts/:id/source-changes` diffs the source revision
`translated_from_rev` against the source now; changed and new blocks are highlighted in the source column) and
"Mark as up to date" (`POST /posts/:id/translation-reviewed`).

### 11.8 URLs and language resolution (`server/src/multilingual/resolve-language.ts`)

- The default language has no prefix: `/about/`. Others use their `url_prefix`: `/sv/om-oss/`.
- The first path segment is matched against public languages' prefixes; no match means the default language.
  A non-public language's prefix answers 404, except to logged-in users who can edit posts.
- `/<default prefix>/...` 301s to the bare path. After the default language changes, a bare URL that 404s but
  exists under `previous_default_language` 301s to the prefixed URL.
- Archives keep their bases in every language in v1: `/sv/category/nyheter/` (translated bases are roadmap).
- `front_page_group`, `posts_page_group` and `privacy_page_group` hold translation groups, so each language's
  home is its own translation of the front page.

### 11.9 hreflang, the switcher, fallbacks

- `<html lang>` is the page language. The head gets `hreflang` alternates for every published translation in a
  public language, plus `x-default` pointing at the default language's version.
- `core/language-switcher` and menu items of kind `language_switcher` list the public languages (filter
  `language_switcher.items`): the translation of the current page, or with `missing: 'home'` that language's home,
  or nothing with `missing: 'hide'`. Links carry `hreflang` and `lang`; no flags (a flag is a country, and Swedish
  is also spoken in Finland).
- Missing translation with `missing_translation = 'fallback'`: the default-language content inside the requested
  language's header, footer and strings, `<main lang="en">`, the notice `t('notice.untranslated', {language})`,
  and a canonical link to the default-language URL. With `'404'`: that language's 404 page.
- No browser-language redirect by default: crawlers send English or nothing and would not index the root,
  Accept-Language follows the system install (many Nordic users run English systems), shared links would open in
  another language, and a header-dependent root breaks caches. When switched on: bare `/` only, GET only, a
  matching public language, no `folio_lang` cookie (set by the switcher only while the setting is on), 302 with
  `Vary: Accept-Language, Cookie`.

### 11.10 Feeds, sitemaps, search

- `/feed/` and `/sv/feed/` carry `<language>` and only that language's posts.
- `/sitemap.xml` indexes `/sitemap-<lang>.xml` per public language; entries carry `xhtml:link rel="alternate"
  hreflang` for each published translation.
- Search (`/sv/?s=`) filters `posts.lang`; the FTS table keeps `lang` UNINDEXED and uses `remove_diacritics 0`
  (D33).

### 11.11 Built-in language list (`@folio/shared/lang/languages.ts`)

About 45 entries of `{code, locale, name (native), englishName, dir}`, including every EU and EEA language plus
`is`, `nn`, `fo`, `se` (Northern Sami), `kl` (Greenlandic), `uk`, `tr`, `ar`, `he`, `ja`, `zh`. RTL languages may
be added as content languages; the public site sets `dir` from the list (`site.dir` of 8.4, from
`languageDir(lang)`, which falls back to the base language and then `ltr`), the admin stays LTR in v1.

### 11.12 Security

Language codes match `^[a-z]{2,3}(-[a-z0-9]{2,8})?$` and must exist in `languages`; redirect targets come only
from that table. Machine translation sends only translatable text, needs a click, keeps the API key on the server
(sealed setting), and its settings page says where text goes (DeepL is an outside service; LibreTranslate can
stay on the LAN). Results are converted back through `htmlToInline` and validated like any save. Translating
content uses the normal post capabilities.

### 11.13 Tests

`plural` (1, 2, 21 in all six plural sets; Icelandic 21 is `one`), `fallback` (sv to en, override beats shipped,
reset), `placeholders` (422 on a missing `{count}`), `check-script` (a fixture fails with file:line),
`admin-i18n` (Finnish labels, dates in the site timezone), `routes` (`/sv/om-oss/`, `/en/about/` 301s, a hidden
language 404s), `hreflang` (drafts left out), `fallback-render` (both settings, canonical, `<main lang>`),
`translate` (same ids and group, draft, 409 the second time; an image edit stays current, a text edit goes out of
date, reviewed clears it), `machine` (a fake DeepL and LibreTranslate on 127.0.0.1: request shape and auth
header, tags kept, `{count}` survives, chunking, a 500 still makes the copy with a warning), `search-feed-sitemap`,
`terms-menus` (`/sv/category/nyheter/`, a copied menu links to the Swedish page), `redirect` (off: never; on: only
bare `/` with a matching header and no cookie), `slug`.

### 11.14 Where the strings of the second addendum go

| What | Domain and area |
|---|---|
| Skip link, live region texts, the command palette, the color scheme toggle, the Assist menu, the set-password screen | `admin`, area `shell` |
| Block mover and drag announcements, the suggestion popover, lock and take-over texts, revision compare, the pre-publish alt list | `admin`, area `editor` |
| Alt warnings, the edit image mode, the focal point picker | `admin`, area `media` |
| Embed editor labels, cover "Focal point" option | `admin`, area `blocks` |
| Invite button and badge, Resend and Revoke, Profile > Application passwords, the color scheme radio | `admin`, area `users` |
| Tools > Privacy, Webhooks, Site health (check labels, messages and fix lines), Import, Export | `admin`, area `tools` |
| Settings > Updates, "Empty trash after", "Create privacy policy page" | `admin`, area `settings` |
| Bulk menus of the content, media, users, plugins lists | the list's own area (`content`, `media`, `users`, `plugins`) |
| Core mails (invite, privacy confirm, export ready, erased), export.html labels, core privacy group and field names, webhook event labels, WXR report messages, update status messages | `admin`, area `server` |
| Visitor text of embed placeholders | `site` (`site.embed.*`) |
| Privacy policy pattern and page template | `templates`, group `common` (`common.privacy.*`) |
| activity-log and ai-assistant | `plugin.<id>` |
| `folio` CLI output | English only, not translated |

## 12. Editor architecture

The editor is `packages/admin/src/editor/` (W9) plus one edit module per core block in
`packages/admin/src/blocks/` (W2). One editor component serves posts, pages, custom post types, template parts,
synced patterns and user templates; a `mode` prop changes what the document panel shows.

### 12.1 Goals and budgets

- What you see in the canvas is the site's markup: every core block's Edit renders the same root element and
  classes as its `render()`, inside a `.fo-content` wrapper that loads `/_folio/blocks.css`, `/_folio/theme.css`
  and the theme's `content.css` (D36, 4.10). Admin styles are CSS Modules, so they never reach block markup, and
  theme rules are all under `.fo-content`, so they never reach the admin.
- The canvas is not an iframe. dnd-kit, focus handling and TipTap work in one document; the device buttons
  resize the `.fo-content` container, and container queries do the rest.
- A 250-block page is interactive within 2 s on a Pi 4 served page and a mid-range laptop; p99 keystroke to paint
  under 16 ms; dragging stays at 60 fps with 250 blocks. A Playwright test (`e2e/editor/perf.spec.ts`) loads the
  250-block fixture and fails above 3 s.

### 12.2 Modules

| Folder | Holds |
|---|---|
| `store/` | `doc-store.ts`, `ui-store.ts`, `history.ts`, `actions.ts`, `selectors.ts` |
| `canvas/` | `Canvas.tsx`, `BlockShell.tsx` (selection outline, hover, toolbar anchor, drag handle), `BlockRenderer.tsx`, `ServerPreview.tsx`, `UnknownBlock.tsx`, `Appender.tsx` |
| `rich-text/` | `RichText.tsx` (one live TipTap editor), `StaticInline.tsx`, `extensions.ts`, `keymap.ts`, `paste.ts`, `slash.ts`, `link-popover.tsx`, `token-node.ts` |
| `dnd/` | `EditorDnd.tsx` (the one `DndContext`), `collision.ts`, `slots.ts`, `DropIndicator.tsx`, `DragChip.tsx`, `keyboard.ts`, `announcements.ts` |
| `toolbar/` | block toolbar (with mover buttons and the Assist menu), top bar (undo, redo, list view, device, preview, Assist, save, publish); `save.ts` also asks for preview tokens, and the top bar holds the device switch |
| `inspector/` | block tab (`SchemaInspector`, core block inspectors, style panels), document tab |
| `inserter/` | library panel (Blocks, Patterns, Media tabs), quick inserter popover |
| `list-view/` | tree with drag, rename (anchor) and collapse |
| `document/` | title, slug, status, schedule, visibility, author, layout, terms, featured image, excerpt, discussion, plugin panels |
| `history/` | revisions screen, block diff and the two-revision compare view (12.11) |
| `autosave/` | server autosave, local copy, restore prompt |
| `translation/` | language bar, source column, out-of-date banner |
| `templates/` | "Choose a starting point" gallery, save-as-template dialog, part mode |
| `assist/` | `AssistMenu.tsx`, `SuggestionPopover.tsx` (stream, Stop, Replace, Insert below, Copy, Discard), `useTextActions.ts`, `stream.ts` (SSE client) (12.15) |
| `api.ts` | the edit module contract (12.5) |

### 12.3 State

zustand stores with immer:

```ts
interface DocState {
  postId: number | null; postType: string; mode: 'post' | 'part' | 'pattern' | 'template';
  lang: string; version: number;                  // posts.version for If-Match
  byId: Record<string, Omit<Block, 'inner'>>;     // normalized
  children: Record<string, string[]>;             // parent id -> child ids; 'root' for the document
  parentOf: Record<string, string>;               // child id -> parent id ('root')
  fields: Required<Omit<PostInput, 'doc' | 'saveReason'>>;   // title, slug, status, publishedAt, meta, ... (7.3)
  dirty: boolean; savedAt: number | null; saving: 'idle' | 'autosave' | 'save' | 'error';
  serverErrors: { blockId?: string; path: string; code: string; message: string }[];
}
interface UiState {
  selection: { kind: 'none' } | { kind: 'blocks'; ids: string[]; anchor: string }
           | { kind: 'text'; id: string; attr: string };
  hovered: string | null; editingText: { id: string; attr: string } | null;
  device: 'desktop' | 'tablet' | 'mobile'; panels: { inserter: boolean; listView: boolean; inspector: boolean };
  inspectorTab: 'block' | 'document'; collapsed: Record<string, boolean>;
  drag: DragState | null;                          // 12.7
}
```

- The document is normalized so an attribute change touches one object; `toDoc()` rebuilds a `FolioDoc` for
  saves and is memoized by a revision counter.
- Every change goes through an action in `actions.ts`. Each action is one immer `produceWithPatches` call; the
  patches and inverse patches go on the history stack (`history.ts`, 200 steps). Actions:
  `insertBlocks(blocks, at)`, `removeBlocks(ids)`, `moveBlocks(ids, to)`, `duplicateBlocks(ids)`,
  `updateAttrs(id, patch, {coalesce?})`, `replaceBlocks(ids, blocks)`, `transform(ids, to)`, `group(ids, type)`,
  `ungroup(id)`, `splitText(id, attr, at)`, `mergeWithPrevious(id)`, `setColumnsCount(id, n)`, `setFields(patch)`,
  `applyTemplate(doc, mode: 'replace' | 'append')`, `replaceDocument(doc)` (restore a revision or autosave).
- `at` and `to` are `{parentId: string | 'root', index: number}`. Every insert and move checks
  `registry.canInsert(parentType, childType, depth)` and `LIMITS` first and refuses with a toast, so an invalid
  tree never reaches the store.
- Typing: `updateAttrs` with `coalesce: 'text:<id>:<attr>'` merges into the previous history step while the key
  matches and less than 1 s has passed, so undo removes a burst of typing, not a letter.
- TipTap's own undo is off (StarterKit `undoRedo: false`). Ctrl+Z always goes to the store; when an undo changes
  the attribute under the live text editor, the editor's content is replaced and the caret is put back at the
  same text offset when it still exists.
- Selection is not in history. Undo selects the blocks its patches touched. When an undo or redo removes the
  block that had focus (undoing an insert), focus goes to the nearest remaining block: the previous sibling, else
  the next, else the parent, else the page's add-block button. Undo and redo also work with focus on the page body
  or the canvas background; a dialog, the document panel's inputs and text fields outside the canvas keep the keys.
- A block added by the inserter, the slash menu, an input rule or a paste gets the caret in its main text, or in
  its first child's when it is a container of one text block type (Buttons). A block that shows no such field yet
  (an image, gallery, video, audio, file or embed without its file) is selected and takes focus instead, so focus
  never falls to the page body.
- React components subscribe with selectors (`useBlock(id)`, `useChildren(id)`), so typing in one paragraph
  re-renders that paragraph only.

### 12.4 Canvas and rich text

- `Canvas` renders `children.root` through `BlockRenderer`, which looks up the edit module by type: core blocks
  from `admin/src/blocks/`, plugin blocks through `ServerPreview` or `GenericContainer`, unknown types through
  `UnknownBlock` (12.6).
- `BlockShell` wraps each block's Edit output with no extra element in the block's own markup: it passes
  `shellProps` (`data-block-id`, `tabIndex`, focus and pointer handlers, `ref`, the selected or hovered class) for
  the Edit to spread on its root. A layout test compares Edit and `render()` root tags and classes for every core
  block with default attributes.
- One live TipTap editor exists at a time. Rich text fields that are not being edited render through
  `StaticInline`, which uses the same `renderInline` as the server. A click or Enter on a static field mounts the
  live editor in place, with the caret at the clicked offset (`posAtCoords`). 250 TipTap instances would cost
  about 400 ms and a lot of memory; one editor costs nothing per block.
- TipTap schema per field from `def.richText[attr]`: `kind: 'inline'` (one paragraph, the default),
  `'paragraphs'` (quote body) or `'list'` (list items with nesting); marks limited to the field's `marks`.
  An `inline` field uses a Document node whose content is exactly one paragraph. Extensions: StarterKit 3
  configured per field, with `heading`, `codeBlock`, `blockquote`, `horizontalRule`, `dropcursor`, `gapcursor`,
  `trailingNode` and `undoRedo` set to false always (those are blocks or the store's job); `bulletList`,
  `orderedList`, `listItem` and `listKeymap` on only for `kind: 'list'` fields; marks the field does not allow set
  to false. StarterKit 3 already holds Link and Underline, so they are configured there and never added a second
  time: `link` with `openOnClick: false`, `autolink: true`, `protocols` `tel` and `folio` (no `//` after the
  colon) and an `isAllowedUri` that accepts only the link values of 4.6 (http, https, mailto, tel, `folio:`, `/`
  paths, `#` fragments). linkify, which finds typed addresses, ignores schemes registered after it first reads
  text, so `rich-text/extensions.ts` registers the two once when it loads, and the Link's create and destroy hooks
  (which register them a tick after each editor starts and reset linkify when one closes) are off.
  Added: Subscript and Superscript (`@tiptap/extension-subscript`, `@tiptap/extension-superscript`),
  Placeholder (`@tiptap/extensions`), and Folio's `token` node (an inline atom showing the token label from
  `GET /api/v1/tokens`).
- `onUpdate` converts the editor's JSON to `Inline` (`fromProseMirror`, `@folio/shared/richtext`) and calls
  `updateAttrs` with coalescing.
- Block keymap (`rich-text/keymap.ts`):

| Key | In | Does |
|---|---|---|
| Enter | paragraph, heading, list item end | `splitText`: the text after the caret goes into a new paragraph (heading: a paragraph) after the block |
| Enter on an empty list item | list | ends the list and inserts an empty paragraph after it |
| Shift+Enter | any rich text | hard break |
| Backspace at offset 0 | paragraph, heading, quote, list | `mergeWithPrevious` when the previous block has rich text; an empty block is removed and the caret goes to the end of the previous one; otherwise the previous block is selected |
| Delete at the end | same | merge the next block into this one |
| Arrow up or down at the first or last line | any | moves the caret into the previous or next block, at the same x |
| Ctrl+B, I, U, K | inline | bold, italic, underline, link popover (Ctrl/Cmd+K inside a focused rich-text field always means the link popover, D68) |
| Ctrl/Cmd+K outside rich text, Ctrl/Cmd+Shift+K anywhere | editor and every admin screen | opens the command palette (13.17) |
| Ctrl+Shift+D | blocks | duplicate |
| Ctrl+Alt+T, Ctrl+Alt+Y | blocks | insert before, insert after |
| Shift+Alt+Z | blocks | remove |
| Escape | text | leaves text editing and selects the block |
| `/` at the start of an empty paragraph | paragraph | slash menu (`@tiptap/suggestion`): block search over titles and translated keywords, Enter replaces the paragraph |

- Input rules in an empty paragraph: `# ` to `### ` heading levels, `- ` or `* ` bulleted list, `1. ` numbered
  list, `> ` quote, ` ``` ` code, `---` divider. Each is a `replaceBlocks`, so one undo brings the text back.
- Paste (`rich-text/paste.ts`): plain text into a field stays in the field; HTML with block-level elements is
  sanitized in the browser (DOMParser plus an allowlist that mirrors the `post` policy) and converted to blocks
  (`p`, `h1`-`h6` (h1 becomes h2), `ul`, `ol`, `blockquote`, `pre`, `table`, `hr`, and `img`, which becomes an
  empty `core/image` placeholder with the source's `alt`; a toast says how many pasted images need uploading, since
  core never stores outside image URLs); anything
  else becomes paragraphs of text. A single URL pasted into an empty paragraph from YouTube, Vimeo, Spotify or
  SoundCloud becomes `core/embed`; other URLs become a link on the selected text, or a plain link.
- Links: the link popover has a search field (`GET /api/v1/search`) that stores `folio:post/<group>` links
  (4.6), a URL field, "Open in a new tab" and "nofollow".
- Media blocks: drop files from the desktop onto the canvas or a placeholder to upload (`POST /api/v1/media`
  with `attachTo`), with a progress bar in the block; the block holds `mediaId` once the upload ends. The media
  picker (`admin/src/ui/MediaPicker`) has Upload and Library tabs.

### 12.5 Edit module contract (`admin/src/editor/api.ts`)

```ts
export interface BlockEditProps<A> {
  block: Block<A>;
  shellProps: ShellProps;                         // spread on the root element
  isSelected: boolean; isEditingText: boolean;
  setAttrs(patch: Partial<A>, opts?: { coalesce?: string }): void;
  RichText: (p: { attr: keyof A & string; tag: string; className?: string; placeholder?: string }) => JSX.Element;
  InnerBlocks: (p: { className?: string; orientation?: 'vertical' | 'horizontal'; renderAppender?: boolean }) => JSX.Element;   // renders children with drop slots
  ctx: EditContext;                               // lang, postId, postType, theme tokens, can(), t(), editor context
}
export interface BlockEditModule<A> {
  type: BlockType;
  Edit(p: BlockEditProps<A>): JSX.Element;
  Inspector?(p: BlockEditProps<A>): JSX.Element;  // block-specific panels; style panels come from `supports`
  Toolbar?(p: BlockEditProps<A>): JSX.Element;    // extra toolbar buttons (heading level, alignment, link)
  Placeholder?(p: BlockEditProps<A>): JSX.Element;   // shown while required attrs are empty (image without media)
}
```

`admin/src/blocks/index.ts` maps all 31 core types to modules (written as stubs in phase 0, like 3.2). Style
panels (color, typography, spacing, border, width, alignment, visibility, anchor, class) are built from
`supports` by `inspector/StylePanels.tsx`, so no block writes its own color picker. Color pickers offer the
theme's palette slugs first, then a custom hex field (a `ColorRef` takes either, 4.3).

### 12.6 Plugin, dynamic, site and unknown blocks

- Plugin leaf blocks: `ServerPreview` posts `{block, postId, lang}` to `POST /api/v1/blocks/render` (debounced
  400 ms after the last attribute change, cached by a hash of type and attributes) and shows the HTML in
  `<iframe sandbox="allow-same-origin" srcdoc>` with `/_folio/blocks.css`, theme CSS and the block's registered
  styles linked, sized to its content by a ResizeObserver inside the frame (no scripts run: no
  `allow-scripts`). A transparent overlay above the frame receives clicks, selection and drag. The inspector is
  `SchemaInspector`, built from the block's `fields` with the same `SchemaForm` as plugin settings.
- Plugin containers (`container` set): `GenericContainer` renders the children as normal editable blocks with
  `InnerBlocks`, laid out by `container.editor`: `flow` (children one after another), `tabs` (a tab strip of child
  labels; the child list shows the active tab's blocks) or `stack-labeled` (each child with a label bar, used by
  accordion items). The container's own chrome is drawn by the editor from its fields, not from plugin markup.
- Core dynamic blocks (`post-list`) use `ServerPreview` as well.
- Site blocks (`site-title`, `site-tagline`, `site-logo`, `navigation`, `language-switcher`, `search`) render on
  the client from `GET /api/v1/editor/context?lang` with the same markup as the server, so a header part edits
  without round trips. Editing the site title in a header part updates the option after a confirm ("This changes
  the site title everywhere").
- `core/html`: a code field (CodeMirror is not added; a monospace textarea with tab handling) and a Preview toggle
  that shows the sanitized result (`POST /api/v1/sanitize`; for users with `unfiltered_html` the raw HTML) in the
  same sandboxed iframe. Users without `unfiltered_html` see "Scripts and styles are removed when you save".
- `core/embed`: the inspector resolves the URL (`GET /api/v1/embed/resolve`, video, audio and map providers);
  the canvas shows the same click-to-load placeholder as the site (4.5), so editing a page does not load YouTube
  or a map until the editor clicks it.
- Unknown types (plugin inactive): `UnknownBlock` shows "This block comes from the plugin <id>, which is not
  active" with Remove and "Keep as is"; its attributes and inner blocks are kept byte for byte (D12), it can be
  moved and deleted, and its children are not editable.

### 12.7 Drag and drop (`editor/dnd/`)

One `DndContext` (in `EditorDnd.tsx`) wraps the inserter, the canvas, the list view and the media panel, so
every drag uses one set of rules.

Draggable ids:

| Id | Source | Drops as |
|---|---|---|
| `blk:<blockId>` | the block's drag handle: one `useDraggable` per block, whose activator (`setActivatorNodeRef`) is the six-dot handle; the hover chrome and the block toolbar show that same element, never a second draggable | move (several when the selection holds several blocks of one parent) |
| `row:<blockId>` | list view rows (dnd-kit ids are unique per context, so a row cannot reuse `blk:`) | move, the same as `blk:` |
| `lib:<blockType>` | inserter Blocks tab | insert `defaults()` with `defaultInner()` (plugin containers: their `defaultInner` data with new ids, 9.6) |
| `pat:<patternId>` | inserter Patterns tab | insert `cloneWithNewIds(pattern.doc)` or a `core/pattern-ref` for synced ones |
| `med:<mediaId>` | inserter Media tab | insert an image, video, audio or file block for that media |

```ts
interface DragState {
  source: { kind: 'blocks'; ids: string[] } | { kind: 'library'; type: BlockType }
        | { kind: 'pattern'; id: string; synced: boolean } | { kind: 'media'; mediaId: number };
  slot: { parentId: string | 'root'; index: number } | null;   // null: no valid drop here
  overContainer: string | null; surface: 'canvas' | 'list';
}
```

Droppables are not one per block. Each container (and the root) registers one droppable `ctr:<id>` covering its
children's area in the canvas, and one `lst:<id>` in the list view; the exact slot is computed from pointer
position:

- `collision.ts` (`folioCollision`): `pointerWithin` over the droppables of the surface the pointer is on; the
  innermost container under the pointer wins, except that within 12 px of a container's own edge the pointer
  belongs to the parent container (so a drop "after the columns block" is reachable). When the winner refuses the
  dragged blocks (`resolveSlot` gives `null` because of `canInsert` or `maxChildren`), the next container outward
  under the pointer is tried, up to the root, so a section dropped over a column lands next to the columns block.
- `slots.ts` (`resolveSlot(container, pointer, dragged)`): reads the children's rects (measured on drag start and
  after scroll or resize, cached in a `Map`). The axis is `def.container.orientation`, called with the
  container's attrs when it is a function: `core/group` is vertical for `stack` and horizontal for `row` and
  `grid`; `core/columns` and `core/buttons` are horizontal; plugin containers give a string. Vertical: the child
  whose rect spans the pointer's y (else the nearest), then its top or bottom half. Horizontal (children may wrap
  onto several lines, as in a grid): the nearest child in two dimensions, children on the pointer's line first,
  then its start or end half on the inline axis. An empty container is one slot, index 0; `InnerBlocks` renders an
  empty container as a drop area at least 48 px high so the slot can be hit. It returns `{parentId, index}`, or
  `null` when `canInsert` refuses (the depth checked is the slot's depth plus the height of the dragged subtree),
  when the parent would pass `maxChildren` (a move inside the same parent does not count), when the move would
  leave the source container under `minChildren`, when the slot is inside a dragged block, or when the slot would
  not move anything (same parent, index or index + 1).
- `core/column` moves only among the columns of its own `core/columns` (a reorder); the library does not list it
  (`inserter: false`) and columns are added or removed with `setColumnsCount`, so `ratios.length` always matches.
- Hovering 600 ms over a tab label of a `tabs` container or over a collapsed list view row opens that tab or row,
  so blocks can be dropped into a hidden tab or a collapsed container.
- `DropIndicator` is a 3 px line drawn in a portal at the slot (horizontal or vertical by axis); a refused slot
  shows nothing and the cursor changes to `not-allowed`.
- The sortable strategy is a no-op (`() => null`), so siblings do not shuffle during a drag. Shuffling 250 blocks
  costs frames and makes the drop target jump.
- `DragOverlay` shows `DragChip`: the block icon and title, a count badge for several blocks. The dragged blocks
  fade to 40% in place.
- Drag start ends text editing: the live TipTap editor flushes its pending coalesced update, gives way to
  `StaticInline`, and the canvas gets `user-select: none` until the drop or cancel, so the browser does not
  extend a text selection while the pointer moves.
- Sensors: `PointerSensor` with `activationConstraint: {distance: 6}` (a click on the handle still selects),
  `TouchSensor` with `{delay: 200, tolerance: 8}`, and a custom keyboard sensor.
- Keyboard: the custom keyboard sensor (`keyboard.ts`) and `announcements.ts` are the dnd-kit keyboard path; there
  is no second one. Focus a block, press Space on its handle to lift; arrow up and down move through the valid
  slots in document order (entering and leaving containers), Space drops, Escape cancels. Ctrl+Shift+Up and Down
  move a block one position without a drag. `announcements.ts` gives the shell's polite live region (13.11) one
  string per event, in the admin language: lift ("Picked up Heading. Position 3 of 12 in Columns, column 1"),
  move ("Heading moved to position 4 of 12 in Columns, column 2"), drop ("Heading dropped at position 4 of 12 in
  Columns, column 2"), cancel ("Move canceled. Heading is back at position 3 of 12 in Columns, column 1") and a
  refused slot ("Heading cannot go into Columns, column 2", for `canInsert`, `maxChildren` and `minChildren`
  refusals). Focus stays on the moved block's handle after a drop or cancel.
- Single-pointer alternatives (WCAG 2.5.7): every drag in the editor also works without one. The block toolbar has
  Move up and Move down buttons, the block menu has "Move to" (a dialog listing the valid parents and positions
  from `resolveSlot`, keyboard operable), and the list view row menu has "Move to" too.
- Auto-scroll: dnd-kit's auto-scroll on the canvas scroller, with a slower acceleration than the default.
- Drop: one action (`moveBlocks`, or `insertBlocks` for library, pattern and media drags) and one history step; the dropped blocks are
  selected and scrolled into view.
- Files from the desktop are native HTML5 drags, not dnd-kit: `Canvas` listens to `dragover` and `drop` in the
  capture phase and calls `preventDefault()`, so ProseMirror never receives the file, then reuses `resolveSlot`
  for the indicator, uploads and inserts media blocks.
- Pitfalls to test: the live TipTap editor must not start a dnd-kit drag on text selection (handles are the only
  activators in the canvas: `useDraggable` listeners go on the handle, not the block); ProseMirror's own drag of
  selected text is turned off (StarterKit `dropcursor: false`, `editorProps.handleDOMEvents.dragstart` calls
  `preventDefault()`, and `editorProps.handleDrop` returns true) so text cannot be dropped across blocks; rect
  caches must refresh after the canvas scrolls or the device width changes.

Playwright drags use `e2e/helpers/dnd.ts`: `mouse.down` on the handle, moves in 10 steps of real pointer events
to the slot, waits for `[data-drop-indicator]` with the expected `data-parent` and `data-index`, then
`mouse.up`. `locator.dragTo()` is not used, since dnd-kit needs intermediate pointer moves.

### 12.8 Block toolbar, inserter, list view, inspector

- Block toolbar (floating-ui, above the selected block, sticky to the top of the canvas when the block is tall):
  parent selector, drag handle, block type switcher (transforms), move up and down, block-specific buttons, the
  Assist menu for blocks with rich text (12.15), and a menu with Duplicate, Insert before, Insert after, Move to,
  Copy, Group, Ungroup, Save as pattern, Remove. Every toolbar button, the drag handle and list view row controls
  are at least 24x24 CSS px (13.11).
- Focus order: the toolbar's one Tab stop sits directly before the selected block, wherever the toolbar is drawn.
  Shift+Tab from the block's first focusable element goes to the toolbar, and Tab from any toolbar control goes
  back to the block; Alt+F10 also moves focus into the toolbar and Escape returns it to the block.
- Alt text prompts: when a `core/image` (or gallery item) has empty `alt` and `decorative` false, the block
  toolbar shows a warning badge ("Image has no alt text") and the inspector a notice with the alt field focused
  on click. The media details modal shows the same notice (13.6). These are prompts, not errors: saving and
  publishing still work.
- Appender: the `+` button after the last child of an empty or focused container, and between blocks on hover,
  opens the quick inserter (search, six most used, "Browse all"). The library panel has Blocks (by category,
  searchable, plugin blocks with their plugin's name), Patterns (10.3) and Media.
- List view: the tree of blocks with icons and labels (the anchor or the first 40 characters of text), selection
  synced with the canvas, collapse per container, and drag through the same `DndContext` (rows are `row:<id>`
  draggables and containers `lst:<id>` droppables, so slots resolve against row rects; both map to block ids in
  `DragState`).
- Multi-select: Shift+click or Shift+arrow across siblings; a cross-parent selection is narrowed to the common
  parent's children. Ctrl+A in text selects the text, twice selects all blocks.
- Inspector Block tab: the edit module's `Inspector`, then style panels, then "Advanced" (anchor, class name).
  Document tab: 12.9.
- Validation errors from a 422 (4.9) outline the blocks in red, select the first, and list them in a panel that
  jumps to each.

### 12.9 Document panel, templates and patterns in the editor

- Status and visibility (public, private, password), publish date (immediately or scheduled), author (users with
  `edit_others_posts`), URL slug with the live permalink and a check against `GET /api/v1/slugs/check`, layout
  (the theme's layouts that list this post type), parent and order (hierarchical types), terms per taxonomy (with
  "Add new" when `manage_categories` or `assign_term` allows), featured image, excerpt, discussion, sticky.
- Plugin document panels (`GET /api/v1/document-panels?type`) show their meta fields with `SchemaForm`. A panel
  with `analyze` posts the current unsaved state to `POST /api/v1/posts/:id/analyze/:panel` 1 s after typing
  stops and shows the score and checks (the seo plugin's readability and keyword checks) and, when the analysis has
  a `preview`, a search result and a share card drawn by the editor from those plain strings.
- New posts and pages open the "Choose a starting point" gallery (10.2) unless the user ticked "Don't show
  again" (`editor_prefs.skipTemplateGallery`); the document menu has "Replace with a template" and "Save as
  template".
- Patterns drag from the library (`pat:` ids) or insert by click. A synced pattern inserts a `core/pattern-ref`
  shown with a purple outline and "Edit original" (opens the pattern in the editor) and "Detach" (replaces the
  ref with a copy).
- Part mode (`mode: 'part'`, from the site editor 10.4): no title, slug or terms; a "Used on every page" note; a
  language bar; Save writes `PUT /api/v1/parts/:area?lang`.
- Template mode (`mode: 'template'`): name, description, category, scope and language fields instead of slug,
  status and terms; Save writes `PUT /api/v1/templates/:id`. Block locking is roadmap.
- The pre-publish panel ("Ready to publish?", 12.10) lists the images without alt text (image blocks, gallery
  items, cover is decorative by design) with a link that selects each one. The list does not block publishing.
- The title and excerpt fields, and any plugin panel field with `assist: true`, have an Assist button (12.15).

### 12.10 Saving, autosave, conflicts and locks

- Save draft and Publish call `PATCH /api/v1/posts/:id` with `If-Match: <version>` and the whole `PostInput`.
  Publish asks for confirmation the first time ("Ready to publish?" with visibility, date and the plugin panels'
  scores), and needs `publish_posts` for the type; a contributor sees "Submit for review" (status `pending`).
- Server autosave: 5 s after the last change, at most every 30 s while changes keep coming
  (`PUT /api/v1/posts/:id/autosave`). It writes the `autosaves` row, never the post, so a published page does
  not change until Update. The top bar shows "Saved 14:02" or "Saving" or "Not saved: offline".
- Local copy: every 1 s while dirty, `localStorage['folio:draft:<postId>:<userId>']` holds `{version, savedAt,
  title, doc, meta}`; it is removed after a successful save or autosave. On open, a local copy whose content
  differs from the post as loaded offers "Restore the unsaved changes from <time>?" (Restore, Discard, Compare),
  whatever the times say, so the copy that Load theirs keeps is offered too. Otherwise a server autosave newer
  than the post offers the same. A copy with the same content as the post is never offered.
- A `beforeunload` prompt appears while changes are not on the server.
- Conflicts: a 409 `conflict` opens a dialog with "Their version" and "Your version": "Load theirs"
  (your copy is kept as a local copy you can restore), "Overwrite" (repeats the save with the new version, needs
  `edit_others_*` when the other save was by someone else), or "Compare" (the revision diff, 12.11).
- Locks (D48): a courtesy lock with a 20 s heartbeat and a 60 s expiry (three missed beats).
  `POST /api/v1/posts/:id/lock` on open; the editor sends `POST /api/v1/heartbeat` with the open post ids every
  20 s while the post is open, also in a hidden tab (a `setInterval` in the page, not tied to visibility); the lock
  is released on close (`DELETE`, and `navigator.sendBeacon` on `pagehide`). A post locked by someone else opens a
  dialog "Anna is editing this page" with Take over, Preview and Back to list; until one is picked the editor is
  read-only. Take over sends `takeover: true`. The person who lost the lock gets `takenOver: true` at their next
  heartbeat and sees "Erik took over this page": the editor turns read-only and their unsaved changes are saved as
  their autosave (and kept in the local copy), so nothing is lost. The `If-Match` version check still guards every
  save.
- Offline: failed saves retry with backoff (2, 4, 8, up to 60 s) while the local copy keeps everything; the
  heartbeat response's `pendingComments` and `notices` update the admin bar.

### 12.11 Revisions and preview

- The Revisions screen (`/admin/edit/:id/revisions`, 13.1) lists revisions with reason (save, publish, autosave
  restore, revision restore, import), author and time, and a slider. The diff is by block id (`diffDocs` in
  `@folio/shared/schema`): added (green), removed (red), changed (yellow, with a word diff of text fields), moved
  (an arrow from the old position). "Restore this revision" replaces the editor's document (one undo step) and
  saves a revision with reason `restore`.
- Compare two revisions: a "Compare any two" switch turns the slider into two handles, From and To (either may be
  the current document). The view calls `GET /api/v1/posts/:id/revisions/compare` and shows two panes side by
  side, rows lined up by block id. Changed text gets a word diff (`BlockDiff.words`, jsdiff through `diffDocs`),
  marked with `<ins>` and `<del>` plus visually hidden "added" and "removed" labels, so color is never the only
  cue. Moved blocks show an arrow and "Moved from position 3 in Columns"; added and removed blocks are marked.
  Attribute changes are listed ("Image: alt changed"). The title and excerpt are compared the same way. "Restore
  this revision" restores the To side as a new revision with reason `restore`.
- Preview: `POST /api/v1/posts/:id/preview` with the unsaved state returns a 1 h URL `/preview/<token>`; it opens
  in a named window (`folio-preview-<id>`), reused on later previews. The device buttons apply to the canvas only.
  The token is a bearer secret, so every visit checks again that the post is not in the trash and that the user who
  made the token may still `edit_post` it; otherwise the URL answers the 404 page.

### 12.12 Translation mode

Opening a translation (11.6) adds the language bar, the source column (looked up by block id in the post named
by `translated_from`), the out-of-date banner, and `lang` on the canvas. Structure edits are allowed (a translation may drop a block), and
"Copy the source layout" re-applies the source's structure while keeping text by block id.

### 12.13 Admin i18n in the editor

Every label is `t('editor....')` or `t('blocks.<name>....')`. Block titles and keywords in the inserter use the
admin language; text inside blocks is content and is never translated by the UI. Placeholders ("Type / to
choose a block") are UI strings.

### 12.14 Tests

- vitest (admin, jsdom): every store action and its undo; coalescing; `resolveSlot` table tests (vertical,
  horizontal, refused slots, no-op slots, nested containers, edge zone); `canInsert` limits; paste conversion
  fixtures; keymap behavior on `splitText` and `mergeWithPrevious`; Edit and `render()` root parity for all 31
  blocks. `resolveSlot` tables also cover wrapped grid rows, an empty container, a refused innermost container
  falling back to its parent, the subtree height in the depth check and `maxChildren`. `announcements.ts`: every
  event (lift, move, drop, cancel, refused) has a string in all five languages with the same placeholders. Assist:
  the popover applies Replace and Insert below as one history entry; Discard changes nothing.
- Playwright (`e2e/editor/`): `insert-drag` (library to canvas, to a column, to a group), `move` (handle and list
  view, keyboard drag), `typing` (Enter, Backspace merge, slash menu and the focus after it, input rules, paste
  from a Word-like HTML fixture), `save-errors` (a 422 outlines the failing block, focuses it, and "Go to" goes
  back to it), `media-drop` (file from the desktop),
  `autosave-restore` (kill the page, reopen, restore), `conflict` (two contexts, 409 dialog), `post-lock` (two
  browser contexts: the second user sees "is editing this page", takes over; the first sees "took over this page",
  turns read-only and their change is in their autosave), `revisions` (diff and restore), `revisions-compare` (pick
  two revisions, see the ins and del marks and the moved arrow, restore the To side), `assist` (the fixture plugin
  `e2e/fixtures/plugins/echo-assist`: the suggestion streams, Replace applies it, one undo removes it), `undo` (20
  mixed steps back and forward), `plugin-block`
  (toc preview iframe, the extra-blocks accordion as a `stack-labeled` container), `unknown-block` (deactivate a
  plugin, block kept), `nested-dnd` (columns in a section, a refused slot shows no indicator; a group in a column
  in a section: drag a paragraph into the group, out to the section, into an empty column and into a row group
  that wraps; a section dropped over a column lands after the columns block; a tab opens on hover),
  `text-vs-drag` (selecting text with the mouse in a paragraph starts no drag; dragging selected text drops
  nothing; a drag started while typing keeps the typed text), `perf`. The
  keyboard path and its announcements are covered by `e2e/a11y/keyboard.spec.ts` (16.3).

### 12.15 Text actions and Assist (`editor/assist/`)

Owned by W9, with W5 for the media alt field and W8 for `SchemaForm`. Core text actions are a registry (9.6
`editor`, 9.11) and routes (7.4); core registers none itself, so Assist shows only when a plugin (ai-assistant, or
the e2e fixture) has registered an action the user may run.

- Where the Assist menu appears, by context: the rich-text toolbar (`selection` with a text selection, `block`
  for the whole block), the block toolbar (`block`), the title field (`title`), the excerpt field (`excerpt`),
  any `SchemaForm` field with `assist: true` (`field`, text, textarea and richtext only), and the media alt field
  in the details modal and the image inspector (`alt`, with `mediaId`). The editor top bar has an Assist button
  (`document`). The menu lists `GET /api/v1/editor/text-actions` filtered by context.
- Running: an action with `fields` asks for them in the popover first (`SchemaForm` over `FieldDef[]`). The editor
  sends `POST .../run` with the context, the text to work on as `text` (the selection; the block's text, with
  `html` from `renderInline`; or the current title, excerpt, field or alt value; none for `document`), `mediaId`
  for `alt`, `postId`, the post's `lang` and the values, then opens the SSE stream with `EventSource`.
- The suggestion popover streams the text as it arrives, with Stop (DELETE the job), then Replace, Insert below,
  Copy and Discard. Nothing in the document changes until one is picked, and the change is one history entry.
  A `notice` from the `done` event shows above the text; an `error` event shows its message with Try again.
- Replace puts the text in place of the selection, the block's text, the field value or the alt text. Insert
  below turns the text into blocks with `textToBlocks` from `@folio/shared/schema` (blank lines become paragraphs;
  lines starting with `#` become headings, `-` and `1.` become lists; nothing else is parsed) and inserts them
  after the block; in a field, Insert below appends to the value.
- "Suggestion ready" is announced in the live region; the popover is a dialog that traps focus and returns it to
  the Assist button.
- Without a key, the ai-assistant actions answer with an error key that says where to add one; the popover shows
  it with a link for users who can manage options.

## 13. Admin screens, install, dashboard, media, comments, feeds and search

### 13.1 Admin screens (`packages/admin/src/screens/`)

The admin is a React SPA at `/admin` (react-router 7, TanStack Query 5, CSS Modules; D53). The shell (W8) draws
the left menu from `GET /api/v1/admin/menu` (core items plus plugin pages, filtered by capability, with badges),
a top bar (site name linking to the site, a search button that opens the command palette, "New" menu, notices,
user menu with the color scheme toggle), a skip link, one live region and a toast area. Below 782 px the menu
collapses into a drawer. Every screen has a page title (`document.title` "Pages ‹ Site title"), an `h1`, and
keyboard access to every control, and follows the accessibility rules of 13.11.

Every side menu entry, groups and sub-entries alike, has a help bubble with one sentence on what the screen is
for. The text is the key `shell.menu_help.<entry id>` (hyphens as underscores) in `locales/admin/shell/`, and
reaches `SideMenu` as `AdminMenuItem.description`. A group that shows its one visible entry in its place (a
subscriber's Profile) takes that entry's text, and plugin pages in the server menu (9.6, 9.8) can bring their own.
`SideMenu` wraps each described link in the UI kit's `Tooltip`, linked with `aria-describedby`: keyboard focus
shows it at once and keeps it until focus moves on, a resting pointer shows it after 400 ms, it stays while the
pointer is on it, and Escape hides it (WCAG 1.4.13). A click or tap that focuses the link counts as the pointer.
It opens beside the menu, right of it in left-to-right languages and left of it in right-to-left ones, so it never
covers the entry. On a screen narrower than 600 px there is no room beside the drawer, so the bubble opens below
the entry, shows on keyboard focus only and lets the pointer through to the entries it lies over.

![The side menu with the help bubble of Pages open](screenshots/menu-help.jpg)

| Route | Screen | Capability | Notes |
|---|---|---|---|
| `/admin/login` | Login | public | login, 2FA challenge (fields from the challenge kinds), lost password (login or email), reset form at `/admin/login/reset?token=`, a link to the privacy page when one is set; follows the system color scheme |
| `/admin/login/invite?token=` | Set your password | public with a token | `GET /auth/token/:token` names the account; a password field with a strength meter (the install wizard's rules); on success the person is signed in and lands on the dashboard; an expired or used link shows a message and "Ask for a new invite" (W8) |
| `/admin` | Dashboard | read | 13.3 |
| `/admin/posts`, `/admin/pages`, `/admin/types/:type` | Posts list | edit_posts (type caps) | 13.4 |
| `/admin/posts/new`, `/admin/edit/:id` | Editor | edit_posts / edit_post | section 12; `new?type=page&lang=sv` |
| `/admin/edit/:id/revisions` | Revisions | edit_post | 12.11 |
| `/admin/terms/:taxonomy` | Categories, tags, plugin taxonomies | manage_categories | list plus side form, per-language names |
| `/admin/media` | Media library | upload_files | 13.6 |
| `/admin/comments` | Comments | moderate_comments (an author sees comments on their own posts) | 13.7 |
| `/admin/appearance/themes` | Themes | switch_themes | cards with screenshot, Activate, Customize, Delete; parent themes marked "Parent theme" |
| `/admin/appearance/customize` | Customize | edit_theme_options | left panel of sections from the theme schema, right a live preview iframe (`POST /customize/preview`) with device buttons; Publish, Discard |
| `/admin/appearance/menus` | Menus | edit_theme_options | language select, menu select, item picker (pages, posts, terms, custom link, language switcher), drag tree (dnd-kit sortable, depth by horizontal offset), locations |
| `/admin/appearance/site-editor` | Site editor | edit_theme_options | 10.4: parts by area and language, opens the editor in part mode |
| `/admin/appearance/templates` | Templates | edit_templates | 10.2: tabs Page templates, Patterns, Synced patterns; import and export |
| `/admin/starters` | Starter sites | manage_options | 10.5: cards, plan dialog, import with job progress |
| `/admin/plugins` | Plugins | activate_plugins | 13.5 |
| `/admin/plugins/:id/settings` | Plugin settings | manage_options, or the manifest's `settingsCapability` | 13.5: `SchemaForm` from the manifest's settings grouped by `settingsSections`, a language select when a field is translatable; part of `screens/Plugins/` (W10) |
| `/admin/ext/:plugin/:page` | Plugin admin pages | per page | 9.8, rendered by `admin/src/ext/` |
| `/admin/users`, `/admin/users/new`, `/admin/users/:id` | Users | list_users, create_users, edit_user | an "Invite user" button (email, role, display name); the add form offers "Send invite" (default) or "Set password now"; invited rows show an "Invited" badge with Resend and Revoke; bulk actions (13.4); a user's screen lists their application passwords with Revoke for edit_user |
| `/admin/profile` | Profile | read | name, email, bio, admin language, color scheme (System, Light, Dark; 13.17), password, sessions ("Log out everywhere"), Application passwords (13.14), plugin sections (`profile` menu parent, such as 2FA setup) |
| `/admin/tools` | Tools | manage_options, or the capability of the sub-screen | an index of the Tools screens below plus plugin pages under `tools` (the activity-log plugin's Activity log) |
| `/admin/tools/site-health` | Site health | manage_options | 13.9: Fail, Warn and Pass groups, each check with its fix line; an Info tab; "Copy report" |
| `/admin/tools/privacy` | Privacy | export_others_personal_data or erase_others_personal_data | 13.12 |
| `/admin/tools/webhooks` | Webhooks | manage_options | 13.13 |
| `/admin/tools/import` | Import | import | 13.16: WordPress (WXR) import |
| `/admin/tools/export` | Export | export | 13.16: the site export zip with job progress and a download |
| `/admin/settings/:section` | Settings | manage_options | General, Writing (with "Empty trash after [n] days"), Reading, Discussion, Media, Permalinks, Privacy (page picker and "Create privacy policy page") (W8) |
| `/admin/settings/updates` | Updates | update_core | 13.15 (W8 screen; listed with the settings sections in the menu) |
| `/admin/settings/languages` | Languages | manage_options | 11.4: content languages, default, prefixes, order, public, missing-translation and redirect settings (`screens/Languages/`, W12; listed with the settings sections in the menu) |
| `/admin/translations` | Translations | manage_translations | 11.2 |

Phase 1 ships a minimal dashboard in `screens/Dashboard/` instead of the widgets of 13.3: a welcome line with the
site title; quick actions (Write a post, Add a page, Upload media, View site); counts of published posts and pages,
drafts and media items, from `GET /posts?counts=1` and the total of `GET /media`; and the user's 5 most recent
drafts with edit links. Each part shows only with its capability (`edit_posts`, `edit_pages`, `upload_files`), a
count of 0 links to the next step instead, and the texts are in `locales/admin/dashboard/`. P2 adds the widget area
of 13.3 (`GET /api/v1/dashboard`, plugin widgets, the saved layout), which takes over these parts.

Shared admin UI (`admin/src/ui/`): `ListTable` (columns, sort, search, filters, bulk actions, row actions on hover
and focus, pagination, empty state, responsive card layout under 600 px), `SchemaForm` (every `FieldSchema` type
from 9.5, with validation messages from zod), `Modal`, `Popover`, `Tabs`, `Toast`, `Notice`, `Chart` (SVG line and
bar), `JobProgress` (polls `GET /api/v1/jobs/:id` every second), `MediaPicker`, `PostPicker`, `TermPicker`,
`UserPicker`, `ConfirmPassword` (opens on a 403 `password_confirmation_required` and retries the call),
`LiveRegion` (13.11), `CommandPalette` and the color scheme switch (13.17, in `admin/src/app/`), `FocalPointPicker`
(13.6, used by W5 and W9), `StatusChip`, `CopyField` (one-time secrets with a Copy button).

Admin language and formats: `t()` everywhere, dates through `formatDate` in the site timezone, numbers through
`Intl.NumberFormat`. No string concatenation for sentences; whole sentences with placeholders.

### 13.2 Install wizard (`server/src/install/`, server-rendered)

1. On first start with no `users` row, the server makes a setup code (10 characters of Crockford base32 from
   `crypto.randomBytes`), writes it to `/data/setup-code.txt` (mode 600) and logs it once at `warn`:
   `Folio is not set up. Open http://<host>:8070/install and enter the setup code: K7M2-Q9XD-4P`.
   `docker compose exec folio folio setup-code` prints it again (13.9).
2. `/install` asks for the wizard language (the five shipped languages, from `Accept-Language`) and the setup
   code (5 tries per IP per hour; compared with `timingSafeEqual`). A correct code sets a signed, HttpOnly
   `folio_install` cookie valid for 1 h.
3. Site: title, tagline (optional), default content language (from the built-in list, preselected from the
   wizard language), timezone (from `TZ`, a searchable list), "Ask search engines not to index this site".
4. Admin account: login, email, display name, password (at least 10 characters, checked against a list of 10,000
   common passwords shipped in the image, 14.3) with a strength meter.
5. Starting point: "Blank site" or one of the 6 starter sites (screenshots), "Load demo posts", "Turn on daily
   backups" (ticked).
6. Submit runs one transaction: options, the default language row, the admin user, "Uncategorized", a sample
   page and post in the default language (blank site only), activation of `backup` when ticked, then the starter
   import as a job. `setup-code.txt` is deleted, the code is wiped from memory, the admin is logged in and lands
   on the dashboard with a welcome panel. "Load demo posts" then adds the demo media, pages and posts of
   `folio demo` (13.9) by the new administrator, after the transaction, through the same function, so it also
   makes the demo Home the front page and Journal the posts page, as the demo seed does (15.4): the site is new
   and has no front page of its own. Without them no link on the site leads to the demo pages until menus
   arrive. If that fails, the site stays installed, the log says so and `folio demo` can add them later.
7. After install, `/install` answers 404. A database with users never shows the wizard, even if
   `setup-code.txt` exists.

The wizard has its own small CSS (`/_folio/install.css`), works with JavaScript off, and uses the `admin`
domain strings (area `install`) through server-side `t()`.

### 13.3 Dashboard

`GET /api/v1/dashboard` returns the core widgets; plugin widgets come from `GET /api/v1/admin/widgets`. Layout is a
three-column grid of cards, rearranged by drag (dnd-kit sortable) and hidden from a "Screen options" popover; the
layout saves to `users/me/prefs/dashboard_layout`.

| Widget | Shows | Capability |
|---|---|---|
| Welcome | first steps: customize the site, write the first page, pick a starter site, add a language; dismissible | edit_theme_options |
| At a glance | counts of posts, pages, comments (pending in amber), the theme and the Folio version | read |
| Activity | scheduled posts, recently published, recent comments with approve and spam buttons | edit_posts |
| Quick draft | title and text, saves a draft post (one paragraph block) | edit_posts |
| Drafts | the user's last 5 drafts | edit_posts |
| Site health | counts of Fail, Warn and Pass from the health checks in 13.9, linking to Tools > Site health; "Update available" with a link to Settings > Updates | manage_options |
| Plugin widgets | `admin.addDashboardWidget` (9.8) | per widget |

### 13.4 Content lists

- Columns: checkbox, title (with status labels "Draft", "Scheduled", "Private", "Password protected", "Front
  page", and row actions Edit, Duplicate, Trash, View or Preview), author, categories and tags (posts), language
  chips (when more than one language), comments, date ("Published 3 Dec 2026", "Last modified").
- Status views with counts (All, Mine, Published, Scheduled, Drafts, Pending, Private, Trash), filters by month,
  category, language; search; bulk actions.
- Pages are shown as a tree (indent by depth) when sorted by order; drag to reorder and re-parent with
  `PUT /api/v1/posts/order`. The single-pointer alternative is a row menu "Move up", "Move down" and "Change
  parent" (13.11).
- Trash empties after `trash_days` (Settings > Writing, "Empty trash after [n] days", 1 to 365, default 30; the
  help text says the same period applies to media in the trash) through the daily tasks `core.trash_purge` and
  `core.media_trash_purge`.

Bulk menu of every list. A bulk request takes at most 500 ids; the result lists the items that failed and why,
and the rest are done:

| List | Bulk actions | Route |
|---|---|---|
| Posts, pages and custom types | Publish, Move to draft, Move to trash, Restore, Delete permanently, Change category (add or remove), Change tags, Change author | `POST /posts/bulk` (status `published` and `draft` checked per item through publish_post) |
| Comments | Approve, Unapprove, Spam, Not spam, Trash, Restore, Delete permanently | `POST /comments/bulk` |
| Media | Move to trash, Restore, Delete permanently, Attach to | `POST /media/bulk` |
| Users | Change role, Disable, Enable, Delete (with a reassign choice) | `POST /users/bulk` |
| Terms | Delete | `POST /terms/bulk` |
| Plugins | Activate, Deactivate | `POST /plugins/bulk` |
| Plugin resource lists | Delete, plus the resource's `bulk` actions (9.8) | the resource routes |

### 13.5 Plugins screen

Rows: name, description, version, author, origin (bundled or installed), status (inactive, active, error with
the message), `uses` shown as "This plugin can: run on every page request, send email, store its own tables,
call other websites", and the capabilities it adds. Actions: Activate, Deactivate, Settings (the manifest settings
form at `/admin/plugins/:id/settings`, grouped by `settingsSections`), Delete (installed only), "Delete data"
(purge, with password confirmation and a list of its tables). Bulk Activate and Deactivate (13.4). "Upload
plugin" shows only with `FOLIO_ALLOW_FILE_MODS=1`; otherwise a note says how to copy a folder into
`/data/plugins`. A banner shows safe mode when `FOLIO_SAFE_MODE=1` or `/data/safe-mode` is present (with "Turn off
with `folio safe-mode off` and a restart"), and the crash marker's plugin when the last start failed in a plugin
(9.4).

### 13.6 Media pipeline (`server/src/media/`)

Upload (`POST /api/v1/media`, multer to `/data/tmp`, limit `FOLIO_UPLOAD_MAX_MB`, default 32):

1. Check free space (`fs.statfs`); below `FOLIO_MIN_FREE_MB` (default 500) answer 507.
2. Sniff the type from the first bytes (`security/sniff.ts`, own table of magic numbers): JPEG, PNG, GIF, WebP,
   AVIF, MP4, WebM, MOV, MP3, M4A, OGG, WAV, FLAC, PDF, ZIP, plain text, CSV, DOCX, XLSX, PPTX, ODT, ODS. The sniffed
   type must agree with the extension's family; anything else is 415. SVG is refused (415 with "SVG files can
   carry scripts") unless a plugin adds an `svg` upload type through `media.upload_types` (the image-optimizer's
   sanitized SVG); HTML, JS and executables are refused. Plugin upload types are checked with their own `sniff`.
3. Images: sharp with `limitInputPixels: FOLIO_IMAGE_MAX_PIXELS` (default 50,000,000, else 422 `image_too_large`),
   `sharp.concurrency(1)` and `sharp.cache(false)` (a Pi has little memory), `.rotate()` to apply EXIF orientation,
   metadata stripped (no `withMetadata`), the original re-encoded in its own format with the options of the
   `media.encode_options` filter (by default `media_jpeg_quality`, scaled down to `media_max_px`, 2560). Animated
   GIF and WebP keep their frames and get no sizes. `image/svg+xml` (only through a plugin upload type) skips sharp:
   no sizes, width and height read from the root element's `viewBox`, rendered as a plain `<img>`.
4. Sizes (D19): `thumbnail` 300 x 300 cover crop (cut around the focal point), `medium` 768 wide, `large` 1280,
   `xlarge` 1920, skipped when the original is smaller. Filter `media.image_sizes` lets plugins add sizes; action `media.sizes_generated` lets
   the image-optimizer plugin add WebP and AVIF variants.
5. File name (D20): `uploads/YYYY/MM/<ascii slug of the original name, max 60>-<6 random [a-z0-9]>.<ext>`, written
   to a temp name and renamed; the path is checked with `within(uploadsDir, path)`.
6. Row in `media` with sha256 (a duplicate upload is allowed but the response warns `duplicate` with the earlier
   id), `attached_post_id` from `attachTo`, `original_name` kept for display only.
7. Non-image files keep their bytes; PDFs are not rendered or parsed.

Serving `/uploads/*`: `express.static` with `dotfiles: 'deny'`, `index: false`, `fallthrough: false`, long cache
for size files, headers `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none';
img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox`, and `Content-Disposition: attachment` for
everything that is not an image, video or audio type. `.trash/` is never served.

Rendering: `core/image` writes `<img src srcset sizes width height loading="lazy" decoding="async" alt>` from
`media.sizes`; filter `media.image_sources` lets the image-optimizer add `<picture>` sources for its variants. The
featured image follows the same path. Images above the fold (the first image block and the featured image on
singles) get `loading="eager"` and `fetchpriority="high"`. Cropped views (cover, image with an aspect, theme cards
and heroes through `ImageView.focal`) write `object-position` from the focal point (4.5).

Focal point and edits (`media/focal.ts`, `media/edit.ts`, W5):

- Each image has a focal point (`media.focal_x`, `focal_y`, 0-1, default the center), set in the details modal
  with `FocalPointPicker`: click to place it, or arrow keys in 5% steps (Shift for 1%), with the value read out.
  `PATCH /media/:id {focal}` saves it and queues regeneration of the sizes with `crop: true` (the thumbnail and
  plugin sizes that crop), which are cut with `focalExtractBox(width, height, target, focal)`: the largest box of
  the target ratio that keeps the focal point as near the center as the image allows.
- Edit pipeline (`POST /media/:id/edit`): JPEG, PNG and WebP only (others 409 `not_editable`). sharp with
  `limitInputPixels`, reading `original_file` when present, else `file`, with EXIF orientation applied first
  (`.rotate()`), then rotate, flip and crop in that order; a crop box outside the image is a 422. The result is
  encoded with `media.encode_options`, written to a new file name with a fresh random suffix, and the row points
  to it; the first edit moves the old name into `original_file`, later edits keep that one original. Sizes and
  plugin variants are regenerated, `media.edited` fires and `content.changed` kind `media` follows. The old edited
  file and its sizes are deleted after the new ones are written; intermediate files live in `/data/tmp` and are
  always removed. An edit never touches another media row.
- `restore-original` makes `original_file` the file again, clears `original_file` and `edited_at`, and
  regenerates sizes.
- Library details modal (W5): an "Edit image" mode with a crop box and aspect presets (free, 1:1, 4:3, 3:2,
  16:9), rotate left and right, flip horizontal and vertical, Save, Cancel and Restore original (when edited);
  the crop box moves and resizes with the arrow keys too. The cover inspector (W9) has "Focal point: from the
  image | custom", where custom opens the same picker on the block's own `focal`.

Library screen: grid (thumbnails) and list views, filters (type, month, "Unattached", "Used in"), search, upload
by drop anywhere on the screen with per-file progress, a details modal (preview, title, alt with the missing-alt
notice of 12.8, caption, description, URL copy, sizes, "Used in N posts" with links, focal point, Edit image,
Delete), bulk Move to trash, Restore, Delete permanently and Attach to (13.4). Deleting media in use asks first
(409 `in_use`); deleted files move to `uploads/.trash/` and are purged after `trash_days` by
`core.media_trash_purge`.

### 13.7 Comments

- Form: rendered by the theme partial `comments.njk` from `site` strings; no JavaScript needed. Fields: comment,
  name, email (optional when `comments_require_name_email` is false), website, a honeypot field, and a signed time
  token (`HMAC(site_secret, postId + issuedAt)`); a token younger than 3 s makes the comment spam (9.11), one older than
  24 h holds it for moderation. Logged-in users comment as themselves. `POST /comments` (and `/<prefix>/comments`) answers with a
  303 back to the post (`#comment-<id>`, or `#comment-held` with "Your comment is awaiting moderation").
- Code: `site/comments-form.ts` (W6) parses the form and calls `createComment` in `server/src/comments/create.ts`
  (W7), which runs the checks below, `comment.before_save`, the spam service (`comments/spam.ts`), the insert,
  `comment.created` and the notification mails; `POST /api/v1/comments` uses the same function. `commentsView`
  (`comments/view.ts`) builds the `comments` template variable (8.4).
- Checks in order: post exists, published, comments open and not closed by age, registration rule, flood (1 per
  15 s per IP), length (1 to 10,000 characters), block words (trash), filter `spam.check` (antispam
  plugin), max links and hold words (pending), moderation rule (`first_time` approves when the same email has an
  approved comment). Each reason is stored in `spam_reasons` as `<owner>.<code>` and shown translated (9.7).
- Rendering: plain text (D21), paragraphs split on blank lines, URLs auto-linked with `rel="nofollow ugc"`,
  threaded to `comments_thread_depth`, initials avatars (a colored circle with the first letter, color from a
  hash of the email), pagination.
- Moderation screen: views (All, Pending, Approved, Spam, Trash) with counts, row actions (Approve, Unapprove,
  Reply, Quick edit, Spam, Trash), bulk actions, search, filter by post. The admin bar shows the pending count
  from the heartbeat.
- Privacy: `author_ip` and `user_agent` are blanked after `comments_ip_retention_days` (task
  `core.comment_ip_purge`); email addresses show only to moderators.
- Notifications: action `comment.created`; core mails the post author and the admin when a mail transport is
  active (strings in the admin domain, in the recipient's admin language).

### 13.8 Feeds, sitemaps, robots and search

- Feeds (RSS 2.0, `server/src/site/feeds.ts`): `/feed/`, `/comments/feed/`, `/<category_base>/<slug>/feed/`,
  `/<tag_base>/<slug>/feed/`, `/author/<name>/feed/`, `/search/<terms>/feed/`, and the same under each language
  prefix. `feed_items` items, full text or the excerpt (`feed_full_text`), the featured image as `<enclosure>`,
  `content:encoded` from the renderer with `ctx.mode = 'feed'` (no scripts, embeds as links, relative URLs made
  absolute). `<link rel="alternate" type="application/rss+xml">` goes in the head. Filter `feed.item`.
- Sitemaps (11.10): XML written with an escaping builder, 2,000 URLs per file
  (`/sitemap-<lang>-<kind>-<n>.xml`, kinds `posts`, `pages`, `<type>`, `terms`, `authors`), `lastmod` from
  `updated_at`, no password-protected or private posts, no `noindex` posts (meta `seo.noindex` through the
  filter `sitemap.entries`). 404 when `search_engines_visible` is false.
- `robots.txt`: `User-agent: *`, `Disallow: /admin/`, `Disallow: /api/`, `Disallow: /preview/`, `Allow:
  /admin/assets/`, and `Sitemap: <site_url>/sitemap.xml`; `Disallow: /` when not visible. Filter `robots.txt`.
- Search: `?s=` on any language prefix, FTS5 over title (weight 5), excerpt (2) and `content_text` (1) with
  `bm25`, filtered by `lang`, status published, types whose `searchable` is true (9.6); the query is tokenized into
  quoted terms (no FTS syntax from visitors), prefix match on the last term, 100 characters max. Results use the
  theme's `search.njk` with highlighted snippets (`snippet()` output escaped, then `<mark>` added around
  sentinel characters). Plugins change the search through `query.posts` (context `kind: 'search'`).

### 13.9 Health, update check and the CLI

- `GET /healthz` (no auth, no session, not logged at `info`): `{status: 'ok', version, commit, schema}` with 200
  when the database answers `SELECT 1` and the data directory is writable; 503 `{status: 'error', check}`
  otherwise. The Docker `HEALTHCHECK` calls it with `node -e fetch` (no curl in the image).
- `/healthz` stays the cheap liveness check (D71); the addendum's "/api/health" means this route, and no other
  liveness route exists. Tools > Site health is the full report.
- Site health (`server/src/health/`, W3; `GET /api/v1/site-health`, Tools > Site health at
  `/admin/tools/site-health`, W8). Each check is a `HealthCheck` (9.7) with a `fix` line; the screen groups them
  as Fail (critical), Warn (recommended) and Pass (good), with the fix line under each, an Info tab (the `info`
  object of 7.4) and "Copy report" (`GET /api/v1/site-health/report`, plain text with no secrets, email addresses
  or IP addresses). Core checks, with their fix lines:

  | Check | Warn or fail when | Fix line says |
  |---|---|---|
  | Node version | Warn 90 days before the end-of-life date (2027-04-30 for Node 22), fail after it | update the image |
  | Folio version, commit and schema | never (info) | |
  | SQLite version (`select sqlite_version()`) | never (info) | |
  | Database and WAL size | Warn when the WAL is over 256 MB and a checkpoint is due | check that the hourly task runs |
  | Free disk space | Warn under 1 GB, fail under `FOLIO_MIN_FREE_MB` | free space on the data volume |
  | Writable directories | Fail when any of `/data`, uploads, plugins, themes, plugin-data, backups, update, privacy or import cannot take a temporary file | fix the owner (uid 1000) of the folder named |
  | Mail transport | Warn when none is registered | activate the smtp plugin |
  | Scheduled tasks | Warn when the last tick is over 5 min old ("cron last run"), or a task failed three times | restart Folio, then check the log |
  | HTTPS | Fail when the public URL is http on a host that is not private (not 127.0.0.0/8, RFC 1918, `.local` or `localhost`) | put a reverse proxy with HTTPS in front (15.3) and set `FOLIO_PUBLIC_URL` |
  | Proxy | Warn when `X-Forwarded-For` or `X-Forwarded-Proto` arrive and `FOLIO_TRUST_PROXY` is unset, or when the request scheme differs from the public URL's; shows the client IP and scheme it sees | set `FOLIO_TRUST_PROXY` (15.4) |
  | Plugin errors | Warn when a plugin is in `error` or logged errors in the last 24 h | open the plugin's row on the Plugins screen |
  | Safe mode | Warn when on, naming the source (`FOLIO_SAFE_MODE` or `/data/safe-mode`) | `folio safe-mode off` and a restart, or remove the variable |
  | Core backup age | Warn when the newest CLI or pre-update backup is over 7 days old, unless the backup plugin reports its own `backup.last` check | run `folio backup` or turn on the backup plugin |
  | Search engines | Warn when `search_engines_visible` is false | Settings > Reading |
  | Updates | Warn when a newer version is on main, or the last update rolled back or failed | Settings > Updates |
  | Webhooks | Warn when a webhook had failed deliveries in the last 24 h | Tools > Webhooks |

  Filter `site_health.checks` lets plugins add checks: backup (`backup.last`), smtp (`mail.transport`), cache
  (its directory writable), security (`security.proxy`), ai-assistant (`ai-assistant.key`, recommended when no
  key is set; it reports only whether a key is set).
- Update check: with `update_check` on, a daily task fetches
  `https://raw.githubusercontent.com/johanhoel/amplitude/main/folio/package.json` (5 s timeout, no cookies,
  `User-Agent: Folio/<version>`), compares versions with semver and stores `update_available`. Folio publishes no
  GitHub releases; "the latest release on main" means the `version` in that file. The dashboard and site health
  show "Folio 1.3.0 is on main" and link to Settings > Updates. Settings > Updates can install the new version
  through the host helper (13.15); the container never gets the Docker socket. Without the helper the screen
  shows the manual commands. The `update_check` setting is on Settings > Updates.
- CLI: installed as `/usr/local/bin/folio` (15.2), so `docker compose exec folio folio <command>` works (add `-T`
  in scripts). `cli.ts` parses argv and dispatches to `server/src/cli/<command>.ts`; it opens the database with
  `busy_timeout` 5000, so it works while the server runs. Exit codes: 0 ok, 1 error, 2 usage. Output is English.

| Command | Does |
|---|---|
| `setup-code` | prints the setup code while the site is not installed |
| `user create <login> <email> --role <role> [--password-stdin]` | creates a user; without a password it creates an invite and mails it, or prints the link when mail is off |
| `user set-role <login> <role>` | changes the role (fires `user.role_changed` with `by` null); refuses to demote the last administrator |
| `invite <email> --role <role>` | creates an invite (login from the email) and mails it; prints the link when mail is off |
| `reset-password <login> [--password-stdin]` | prints a one-time reset link (24 h), or with `--password-stdin` sets the password; ends the user's sessions |
| `cache clear` | bumps the option `cache_epoch`, which core and the cache plugin check on each request, and deletes the cache plugin's files under `/data/plugin-data/cache/` when the folder exists |
| `safe-mode on\|off` | writes or removes `/data/safe-mode` (read at start next to `FOLIO_SAFE_MODE`) and prints "restart to apply" |
| `export [--out <file>]` | writes `folio-export-<YYYYMMDD-HHMM>.zip` (default in `/data/exports/`) with `export.json` (format `folio-export` v1: posts with docs and meta, terms with translations, menus, comments without IP or user agent, users without password hashes, allow-listed options, languages, templates and parts) and `uploads/` |
| `import-wxr <file> [--dry-run] [--lang <code>] [--no-media]` | runs the WXR import of 13.16 and prints the report; `--dry-run` writes nothing |
| `backup [--out <dir>]` | `VACUUM INTO <dir>/folio.sqlite` plus a copy of `uploads/` (default `/data/backups/cli-<YYYYMMDD-HHMM>/`); works with every plugin off; the update helper calls it with `--out /data/backups/pre-update-<ts>` |
| `restore <path>` | stages a `backup` folder or a backup-plugin zip in `/data/restore-pending/`; applied at the next start after a pre-restore snapshot |
| `migrate --status` | lists applied and pending migrations, core and plugin |
| `demo [--front-page]` | adds the demo media, 4 pages and 5 posts of `packages/server/demo/` (15.4) to an installed site, by the first administrator who can sign in, in the default language; creates no account or password; makes the demo Home the front page and Journal the posts page, as the wizard's "Load demo posts" does, only while the site has no front page of its own (`front_page` still `posts`, `front_page_group` and `posts_page_group` null), and changes no other option; refuses (exit 1) when the site is not installed, and adds and changes nothing when `demo_content_at` is set. `--front-page` sets Home and Journal whatever the site had (phase 1 has no Reading settings screen), and prints both settings before and after; when `demo_content_at` is set it adds nothing and takes the published pages with the slugs `home` and `journal` (default language first), and when either is missing it changes nothing and exits 1 |
| `plugins list`, `plugins deactivate <id>` | recover from a plugin that breaks the admin (takes effect at the next start) |

### 13.10 Scheduled tasks

`server/src/runtime/tasks.ts` (W3) runs a tick every 30 s (and once at start): due rows in `tasks` (core and
plugin) run one at a time with a 5 min timeout; a failure records the error, retries with backoff, and is
reported in site health after three failures. Core tasks: `core.publish_scheduled` (every minute: scheduled
posts whose `published_at` passed become published and fire `post.published`), `core.autosave_cleanup` (daily:
autosaves older than 30 days), `core.sessions_cleanup` (hourly), `core.trash_purge` (daily), `core.media_trash_purge`
(daily), `core.comment_ip_purge` (daily), `core.preview_tokens_cleanup` (hourly), `core.update_check` (daily),
`core.reset_tokens_cleanup` (hourly: reset and invite tokens past their expiry), `core.privacy_cleanup` (hourly:
pending privacy requests expire after 72 h; zips are deleted when their download link expires),
`core.webhook_deliveries_purge` (daily: deliveries older than 14 days), `core.import_cleanup` (hourly: WXR uploads
in `/data/import/` and exports in `/data/exports/` older than 24 h),
`core.tmp_cleanup` (hourly: files and folders in `/data/tmp/` older than 24 h, left by uploads and imports that
did not finish), `core.wal_checkpoint` (hourly: `PRAGMA wal_checkpoint(TRUNCATE)` when the WAL is over 64 MB),
`core.optimize` (daily: `PRAGMA optimize`). Jobs (`jobs` table, `server/src/runtime/jobs.ts`, W3) are long work
with progress (starter import, WXR import, site export, privacy export and erase, media regenerate, plugin jobs)
and run in the same process, yielding between steps: one at a time in the `default` lane, and up to 4 webhook
deliveries at a time in the `webhooks` lane (D67). Core job kinds use the same `core.` prefix as tasks:
`core.starter_import`, `core.wxr_import`, `core.site_export`, `core.privacy_export`, `core.privacy_erase`,
`core.media_regenerate` and `core.webhook_deliver` (the only kind in the `webhooks` lane). Plugin job kinds are
`<pluginId>.<name>`. The comment IP purge task lives in `server/src/comments/tasks.ts` (W7) and registers through
`registerTask`.

### 13.11 Accessibility (WCAG 2.2 AA)

Owned by W8 (shell and screens), W9 (editor) and W5 (media modal); the target is D59. Rules for every admin screen,
plugin admin pages included:

- A skip link ("Skip to content") is the first focusable element of the shell and moves focus to the `main`
  element.
- A visible 2 px focus ring with at least 3:1 contrast against its background, in the light and the dark token
  sets. Focus is never hidden under the sticky admin bar or the editor top bar: the scroll container sets
  `scroll-padding-top` to their height (2.4.11).
- Targets are at least 24x24 CSS px (2.5.8): icon buttons, row actions, the block toolbar, list view rows and their
  controls, pagination, tag chips and close buttons. Smaller visual icons get padding to reach it.
- Every drag has a single-pointer alternative (2.5.7): block mover buttons and "Move to" in the editor (12.7),
  "Move to" in the list view, Up, Down, Indent and Outdent buttons in the menu builder, Move up and Move down in
  the pages tree, and a Move menu on dashboard widgets.
- Login, reset, invite and 2FA fields accept paste and password managers (`autocomplete` tokens `username`,
  `current-password`, `new-password`, `one-time-code`), and there is no puzzle CAPTCHA (3.3.8).
- Dialogs trap focus, close on Escape, and return focus to the control that opened them.
- The shell has one polite live region (`LiveRegion`) for toasts, job progress (imports, privacy exports,
  updates), "Suggestion ready" and the drag-and-drop announcements; errors go to an assertive one.
- Form errors are linked to their fields with `aria-describedby`, and on submit a summary at the top lists them
  with links that move focus to each field.
- Sortable table headers are buttons with `aria-sort` and announce the new order.
- Color is never the only cue: statuses have text, diff marks have hidden labels (12.11), charts have a table
  view.
- Non-text contrast (1.4.11): input borders, checkbox and radio outlines, toggle tracks and the focus ring reach
  3:1 against the background in both schemes. The same rule holds for the themes' public forms (8.6.2).
- Alt text prompts in the editor, the media modal and the pre-publish list (12.8, 12.9).

The checks are in CI: `e2e/a11y/admin.spec.ts` (axe-core, light and dark) and `e2e/a11y/keyboard.spec.ts` (16.3).
Plugin admin pages built from the declarative types get these rules from the UI kit; module pages must follow
them (`docs/plugins.md`). The public side has its own rules: the themes follow templates.md 2.5 and the plugins'
blocks, banner and forms follow the Accessibility convention in plugins.md, both checked by
`e2e/a11y/themes.spec.ts` (16.3).

### 13.12 Privacy tools (`/admin/tools/privacy`)

W8 builds the screen; W3 builds `server/src/privacy/` and `api/privacy.ts` (7.4, 9.11, D64).

- Two tabs, Export and Erase, each shown when the user has its capability (`export_others_personal_data`,
  `erase_others_personal_data`, administrators only).
- A form with an email field and a "Skip confirmation" box (which asks for the password, 14.3). Without it, core
  mails `privacy_confirm` to the address with a single-use link valid 72 h to `/_folio/privacy/confirm?token=`.
  That page shows what was asked and a Confirm button (a `POST`, so mail scanners that follow links change
  nothing); confirming sets the request to `confirmed`, records it in `consent_log` (purpose
  `privacy_request`) and adds an admin notice.
- A list of requests with status chips (pending, confirmed, running, done, failed, expired) and the actions
  Resend, Export (run), Send to person, Download, Erase now (asks for the password), Delete and Details (per
  exporter or eraser counts and messages).
- An export builds `/data/privacy/<id>-<random>.zip` (mode 600) with `export.json` and `export.html` (9.11).
  "Send to person" mails `privacy_export_ready` with a single-use link to `/_folio/privacy/download?token=`,
  valid 72 h; the admin can also download it. Zips are deleted when the link expires (`core.privacy_cleanup`).
- An erase runs every eraser, records `{removed, retained, messages}` per eraser in `result`, and mails
  `privacy_erased` to the address when a transport is active. Accounts are never deleted by an erase; the
  `core.users` eraser reports them as retained with a message telling the admin to delete the account from
  Users if that is wanted.
- Settings > Privacy keeps the privacy page picker and adds "Create privacy policy page": it inserts the
  `core:privacy-policy` pattern (10.3) as a draft page in the default language and selects it. The pattern's text
  is a starting point to adapt and says so. The login screen links the privacy page when one is set.
- Logs carry the request id, never the email address.

### 13.13 Tools > Webhooks (`/admin/tools/webhooks`)

W8 builds the screen; W3 builds `server/src/webhooks/` and `api/webhooks.ts` (7.4, 9.11, D61).

- A list with name, URL host, events, enabled, and the last delivery's status.
- A form: name, URL, enabled, and an events checklist grouped by owner (core, then each active plugin that
  registered events). On create the secret is shown once in a `CopyField`; "Rotate secret" shows a new one once.
- Send test (event `webhook.test`, at once, no retries) and its result inline.
- A deliveries log per webhook: time, event, attempt, state, status code, duration, and on open the payload, the
  response excerpt and Redeliver. Deliveries are kept 14 days.
- A help box shows how to check `X-Folio-Signature` (HMAC-SHA256 of the raw body with the secret, hex, prefixed
  `sha256=`) and says that private-network URLs are refused unless `FOLIO_ALLOW_PRIVATE_WEBHOOKS=1`.

### 13.14 Profile > Application passwords

W8 builds the section; W3 builds `auth/app-passwords.ts` and `auth/basic.ts` (7.1, 14.11, D61).

- A name field ("Static site builder") and Create, which asks for the password (14.3).
- The new password is shown once as four groups of four characters from the 32-symbol alphabet
  `0123456789abcdefghjkmnpqrstvwxyz`, with Copy and the note that it will not be shown again. Spaces and hyphens
  are ignored when it is checked.
- A list with name, created, last used (time and IP) and Revoke, plus "Revoke all". At most 20 per user.
- A short note: application passwords work only for `/api/v1` with HTTP Basic, not for the admin, and the
  security plugin's 2FA does not apply to them.

### 13.15 Settings > Updates (`/admin/settings/updates`)

W8 builds the screen; W3 builds `server/src/updates/` and `api/updates.ts` (7.4); W0 builds the host helper
(15.8). D60.

- It shows the running version and commit, the latest version on main with the time it was checked, and the
  helper state (present, last hello).
- Buttons: Check now, and Update now (asks for the password, 14.3). Update now writes
  `/data/update/request.json` `{id, target: 'main', requestedBy, at}` and fires `update.requested`.
- While a run is active the screen polls `GET /api/v1/updates/status` every 2 s and shows the step (backup, pull,
  build, restart, health, rollback) and the last lines of the log. While the container restarts the API is gone:
  the screen then polls `/healthz` and reloads when it answers with the new version. The screen says the site is
  down for a few seconds during the restart.
- After the run: "Updated to 1.3.0", or "Rolled back to 1.2.0" with the reason, or "Update failed" with the two
  manual commands. At the next start core reads `status.json` and fires `update.finished` once per run.
- Without the helper (no `status.json` with `helper: true`, or a hello older than 7 days), Update now is hidden
  and the screen shows the commands `docker compose pull` and `docker compose up -d` (with `docker compose build`
  as the fallback), run in `/opt/amplitude/folio`.
- The `update_check` toggle lives here (moved from General).

### 13.16 Import and export (`/admin/tools/import`, `/admin/tools/export`)

W4 builds the conversion in `server/src/import/wxr/` (`parse.ts`, `blocks.ts`, `html.ts`, `map.ts`,
`report.ts`), the import job and `runWxrImport` in `run.ts` (3.5; it fires `import.old_paths` and
`import.finished`) and `api/import.ts`; W5 the media step (`importRemote` in `media/remote.ts`); W3 the
`folio import-wxr` and `folio export` commands, `createUser` for new authors (`invites.ts`) and
`server/src/export/` (`exportSite`, 3.5); W8 the screens. D26. The CLI calls `runWxrImport` directly, without a
job, as the administrator with the lowest id whose `disabled_at` is NULL, so the save pipeline has a user;
`import.finished` then carries `jobId: null`.

Parsing:

- WXR is parsed as a stream with htmlparser2 in `xmlMode`, so no new dependency. There is no DTD and no entity
  expansion: a DOCTYPE is ignored, and only the five XML entities and numeric references are decoded.
- Authors become users. A login or email that already exists maps to that user. New ones get role author,
  `password_hash` NULL and no mail; an admin invites them later (13.1 Users). The author mapping table on the
  screen can map each WordPress author to an existing user or "Create".
- Categories and tags become terms in the chosen language.
- Posts and pages map their status (`publish` to published, `future` to scheduled, `draft`, `pending`,
  `private`; `trash` is skipped). They keep the date from `post_date_gmt`, slug, parent (resolved after all
  items), `menu_order`, sticky, password, excerpt and comment status. `_thumbnail_id` becomes the featured image.
- Comments are imported with approved, hold and spam mapped, and without IP addresses.
- Attachments are downloaded through the `api.http.fetch` rules (9.11) and the upload checks of 13.6 and 14.7
  (`importRemote`). A file that cannot be fetched is listed in the report with its remote URL, and its image
  block is saved with `mediaId` null and no `externalUrl`, so the editor shows the image placeholder (4.5).
- Other postmeta goes to the filter `import.post_meta`; whatever it returns is set as meta on the post.

Block conversion:

- Gutenberg comments `<!-- wp:name {json} -->` are parsed per the WordPress block grammar. `paragraph`,
  `heading`, `list`, `quote`, `image`, `gallery`, `cover`, `buttons`, `columns`, `group`, `separator`, `spacer`,
  `code`, `preformatted` and `embed` map to core blocks. `html` maps to `core/html`. `more` is dropped.
- Classic HTML becomes paragraphs, headings, lists, images, quotes, `pre` and `hr`, with inline marks as in 4.2.
  `[caption]` is unwrapped, and `[gallery ids]` becomes `core/gallery`.
- Anything else becomes a `core/html` block, sanitized as untrusted HTML (the `post` policy).
- Links to imported items are rewritten to `folio:post/<group>`.

Import behavior:

- A dry run parses everything and writes nothing. It reports counts per kind, users to create, terms, skipped
  items with reasons, `core/html` fallbacks per post, media to fetch and old paths.
- Imported posts store meta `core.import` `{wpId, guid}`, and a second import skips matching guids.
- After a real import, the action `import.old_paths` `[{oldPath, postId, lang}]` fires for every published item
  whose WordPress path differs from its new path; the redirects plugin turns them into 301 rules. The report
  offers them as CSV (`report.csv`), so they are not lost when the plugin is off. `import.finished` fires with
  the counts.
- The job runs with the importing admin's capabilities and saves through the save pipeline with
  `{reason: 'import', importing: true}`.
- Screen: upload (limit `FOLIO_IMPORT_MAX_MB`), content language, "Download media", Dry run, the report with the
  author mapping table (built from the report's `authors`, 3.5; the upload route returns no authors, so the dry
  run comes first), Import, progress (`JobProgress`) and the final report with the CSV.

Export: Tools > Export runs the same code as `folio export` as a job and offers the zip for download for 24 h.
Importing a Folio export and WXR export are roadmap (section 20).

### 13.17 Command palette and dark mode

Both are W8, in `admin/src/app/` (the shell owns them; there is no separate `shell/` folder); W4 serves
`GET /api/v1/search/admin` from `api/search.ts`, and W10 the command registry (`api/commands.ts`).

Command palette (`admin/src/app/CommandPalette.tsx`):

- Ctrl/Cmd+K opens it everywhere except inside a focused rich-text field, where Ctrl/Cmd+K keeps the link popover
  (12.4, D68). Ctrl/Cmd+Shift+K and the top-bar search button open it from anywhere.
- An ARIA combobox with a listbox and `aria-activedescendant`. Escape closes it and focus returns to where it was.
- Sections: Screens (from the `admin.menu` output), Commands (core: New post, New page, Upload media, Toggle dark
  mode, View site, Log out; plus plugin commands from `GET /api/v1/admin/commands`) and Search results (posts,
  pages, media and users from `GET /api/v1/search/admin?q=`, 200 ms after typing stops, at least 2 characters).
- The core commands are defined in `CommandPalette.tsx`, since Toggle dark mode and Log out run admin code that
  a `href` or a declarative action cannot express. New post needs `edit_posts`, New page `edit_pages` and Upload
  media `upload_files`; the other three show for everyone. The route lists plugin commands only. The palette ships in P2 (18.5);
  until W10 builds the registry in P3 (18.6) the phase 0 stub of `commandsFor` returns `[]` (3.5), so the
  Commands section holds the core commands alone.
- A command with `href` navigates. One with `action` runs that declarative action the way its plugin page would:
  the fields dialog when `action.fields` is set (with their defaults), the `confirm` text, the password when
  `confirmPassword` is set, then `POST action.path` with `{values}` (and `ids: []` on a resource route); the
  `ActionResult` (9.8) shows as a toast, follows `navigate`, opens `JobProgress` for a `jobId` and starts a
  `download`. The palette never needs the page id: the commands route resolves `path` (7.4).
- The last 5 entries used are kept in `user_meta` `command_recent` and shown first.

Dark mode (admin only):

- `user_meta` `admin_color_scheme`: `system` (default), `light` or `dark`, set on Profile (System, Light, Dark),
  from the user menu toggle and from the palette.
- The admin stylesheet has a dark token set next to the light one: `[data-scheme=dark]`, and
  `@media (prefers-color-scheme: dark)` for `[data-scheme=system]`. It sets `color-scheme` on the root.
- The server-rendered admin HTML sets `data-scheme` from the user's meta, so the page never flashes.
- The editor canvas `.fo-content` keeps the theme's colors and `color-scheme: light` (themes have no dark scheme
  in v1): the canvas and the title area around it carry `data-scheme="light"`, which gives them the light token
  set inside the dark admin, and paint the theme's `--fo-color-base`. The login screen follows the system setting.
- Plugin admin CSS uses admin tokens only, so plugin pages follow the scheme.
- A W8 unit test checks every dark token pair at 4.5:1 for text and 3:1 for UI parts and the focus ring.

## 14. Security model

### 14.1 Trust boundaries

| Actor | Trusted with | Not trusted with |
|---|---|---|
| Visitor | reading published content, posting comments and plugin forms | anything stored as markup; any path, header or query value |
| Subscriber, contributor, author | their own content within their capabilities | HTML, scripts, other users' content, settings |
| Editor | all content and comments, menus through `edit_theme_options` when granted | `unfiltered_html`, plugins, themes, users, settings (D10) |
| Administrator | the whole site, scripts in html blocks and the code-snippets plugin | the host: no shell, no Docker socket, no path outside `/data`; zip uploads only with `FOLIO_ALLOW_FILE_MODS=1` (D23) |
| Bundled plugins | everything a server module can do (in-process, 9.1) | reviewed in this repository; CI checks for banned imports |
| Installed plugins and themes | same as bundled plugins once an administrator copies them in | the plugins screen says so before activation |
| The host operator | everything | |

Site and admin share one origin, so stored XSS anywhere a privileged user looks is account takeover. The rules
below exist mostly to keep that from happening.

### 14.2 Output and input rules

- Escaping and sanitizing follow 4.7 and 4.8: `SafeHtml` everywhere, nunjucks autoescape, `| safe` banned in
  themes by `check-templates.mjs`, sanitize-html with the `post` policy for html blocks without
  `unfiltered_html`, pasted HTML and machine-translated HTML, plain-text comments (D21).
- The admin never uses `dangerouslySetInnerHTML` except in `StaticInline` and site-block edit modules that render
  `@folio/shared` output (an ESLint rule `react/no-danger` with an allowlist of those files); server-rendered
  previews go in sandboxed iframes without `allow-scripts` (12.6).
- URLs in attributes go through `safeUrl()` (`@folio/shared/render`, 4.6): schemes `http https mailto tel`,
  relative paths, `#anchors` and `folio:` internal links; everything else becomes `#`. The check under it is
  `checkUrl()` in `@folio/shared/util`, which also exports `isAllowedUrl`, `cleanUrl` and `parseInternalLink`;
  the save pipeline's link check (4.9) uses the same functions.
- JSON in HTML (`<script type="application/json">`) is serialized with `<`, `>`, `&`, U+2028 and U+2029 escaped.
- Every request body, query and param is parsed by zod; unknown keys are a 422 (7.5).
- SQL is always parameterized (better-sqlite3 prepared statements). Sort columns and directions come from
  allowlists. FTS queries are built from quoted tokens (13.8).
- File paths: `within(root, rel)` (`security/paths.ts`) resolves and requires the result under `root` (after
  `fs.realpath` for reads); used for uploads, theme and plugin assets, `api.files`, restore and zip extraction.
- Zip extraction (themes, plugins, backup restore): yauzl, entries with `..`, absolute paths, symlinks or device
  files are refused, and no entry inflates more than 100 times its compressed size. Themes and plugins: at most
  5,000 entries and 100 MB unpacked (9.4). Backup archives: at most 200,000 entries and the free disk space minus
  `FOLIO_MIN_FREE_MB` (9.11). Starter sites are folders in the image, never zips.
- Outbound HTTP (`api.http.fetch`, the update check; embed resolution never fetches): rules in 9.11 (10 s,
  5 MB, 3 redirects, `http:` and `https:` only). Link-local and metadata addresses (`169.254.0.0/16`,
  `fe80::/10`) and the unspecified address are refused; loopback is refused outside the test kit; private LAN
  ranges are allowed, because self-hosted LibreTranslate and SMTP servers live there. DNS is resolved first and
  the address checked, then the connection goes to that address, so a rebinding name cannot switch targets.
  Every redirect is checked the same way. WXR media downloads use these rules with the upload limits (13.16).
- Webhook deliveries use a stricter mode of the same code (9.11): no redirects, and loopback, RFC 1918,
  `100.64.0.0/10` and `fc00::/7` are refused as well unless `FOLIO_ALLOW_PRIVATE_WEBHOOKS=1`; the URL is checked
  on save and on every attempt.
- The one exception to `api.http.fetch` is the ai-assistant plugin, which calls `api.anthropic.com` through the
  official SDK with its default `baseURL`, never one from settings (9.11, D65).

### 14.3 Setup and accounts

- Setup code (13.2): 10 characters of Crockford base32 (50 bits), file mode 600, 5 tries per IP per hour,
  compared with `crypto.timingSafeEqual` on equal-length buffers, deleted when setup ends. Until a user exists,
  the API answers 503 `not_installed` to everything but `/api/v1/install/status`.
- Passwords: scrypt `N=32768, r=8, p=1`, 16-byte salt, 64-byte key, `maxmem: 64 * 1024 * 1024` (D17), stored as
  `scrypt$32768$8$1$<salt b64>$<hash b64>`; parameters are read from the stored string, so they can rise later
  (rehash on login). Minimum 10 characters, maximum 1,000; the common-password list refuses the top 10,000. The
  list is SecLists `10k-most-common.txt` (MIT), shipped as `packages/server/src/auth/common-passwords.txt`, with
  the attribution in `folio/THIRD_PARTY.md`.
- Login: an unknown login still runs scrypt against a fixed dummy hash, so timing does not reveal accounts; the
  answer is always `login_failed` "Wrong login or password". Throttling per 7.6 and D51 in `login_throttle`.
  Disabled users fail the same way, and `auth.login_failed` fires with reason `disabled` (the activity-log plugin
  records it; `api.audit.log` writes the JSON log line either way). An account with `password_hash` NULL (a
  pending invite or an imported author) fails the same way with reason `password` until a password is set.
- Sessions: a 32-byte random value in the cookie, its sha256 in `sessions.id_hash`. A new id on login, on
  privilege change and on password change (other sessions of that user end). Lifetime `FOLIO_SESSION_DAYS`
  (default 14) with "Remember me", else a browser session cookie with a 12 h server-side idle limit;
  `last_seen_at` written at most once a minute.
- Cookie: `folio_sid`, `HttpOnly`, `SameSite=Lax`, `Path=/`; over HTTPS `__Host-folio_sid` with `Secure`.
  When `FOLIO_PUBLIC_URL` (or the locked `site_url`) is https, the cookie is always `__Host-folio_sid` with
  `Secure`, whatever the request looks like (D17). Without an https public URL, HTTPS is known from the request
  (`X-Forwarded-Proto` counts only when `FOLIO_TRUST_PROXY` is set and the connection comes from a trusted
  address).
- HTTPS redirect: with an https public URL, requests to `/admin`, `/api/v1/auth/*` and `/install` that arrive over
  plain http (after any trusted proxy headers) get a 308 to the same path on the public URL, so a password is
  never sent in clear to Folio's own port. When the public URL is https but a request arrives as http with no
  trusted `X-Forwarded-Proto`, the server logs one warning per start, and site health shows the Proxy check (13.9).
- Application passwords: 14.11.
- CSRF: the per-session token in `X-Folio-CSRF` on every state-changing API call, plus Origin and
  `Sec-Fetch-Site` checks (7.1). Server-rendered forms (install wizard, comments, plugin public forms) use a
  hidden token: an HMAC of the form id and a time with `site_secret` for anonymous forms, the session token for
  logged-in ones.
- Password confirmation (`reauth_until`, 5 min) before: changing a user's role to administrator, deleting a
  user, activating or deleting plugins and themes, purging plugin data, restore, changing the admin email,
  turning on code snippets, plugin routes with `confirmPassword`, creating an application password, a privacy
  request with `skipConfirmation`, Erase now, and Update now.
- Reset tokens: 32 random bytes, sha256 stored, 24 h, single use; using one ends all of the user's sessions.
  Invite tokens are the same kind of token (`reset_tokens.kind = 'invite'`), valid for `invite_days`, single use;
  resending replaces the token and revoking an invite deletes it. A used token stays until its expiry so a second
  use answers `token_used`.
- Lost password takes a login or an email address and answers 204 in every case, so it never reveals whether an
  account exists; the mail goes only to the address on the account.
- An invited user cannot log in until they set a password through the invite link. Lockouts (7.6) also count
  failures on the token lookup.
- Second factor: auth challenges (9.11) lets the security plugin add TOTP; core stores the pending
  challenge in `auth_challenges` (5 attempts, 5 min).

### 14.4 Authorization

- Every route declares a capability (7.4); `can(user, cap, object?)` maps meta capabilities (6.3) and runs
  `caps.map_meta` and `user.capabilities`. A test walks the route table and fails if a route has no capability.
- Object checks use the stored row, not the request body (`edit_post` checks the post's real author and status).
- Plugin routes declare `capability` or `'public'`; public plugin routes get rate limits and the anonymous form
  token check when they accept POST.
- Admin-only data never goes to the browser: `site_secret`, sealed plugin settings (returned as `{set: true}`),
  session hashes, reset, invite and privacy tokens, application password hashes, webhook secrets after the
  one-time display, `ANTHROPIC_API_KEY` and the ai-assistant key setting, comment IPs for non-moderators.

### 14.5 Response headers (`security/headers.ts`)

All responses: `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
`X-Frame-Options: SAMEORIGIN`, `Cross-Origin-Opener-Policy: same-origin`, `Permissions-Policy: camera=(),
microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()`, no `X-Powered-By`. `Strict-Transport-
Security: max-age=31536000` only when `FOLIO_HSTS=1` (an operator choice, since a wrong HSTS locks people out).
API responses: `Cache-Control: no-store`. Admin HTML: `no-store`. `/preview/:token` pages: `Referrer-Policy:
no-referrer`, since the token in the URL is a bearer secret and the page's own stylesheets, images and scripts
would send it in `Referer`; plugins cannot change it through `http.headers`.

### 14.6 Content Security Policy

Public site default (`security/csp.ts`, D22):

```
default-src 'self'; script-src 'self' <sha256 hashes>; style-src-elem 'self'; style-src-attr 'unsafe-inline';
img-src 'self' data:; font-src 'self'; media-src 'self'; connect-src 'self';
frame-src https://www.youtube-nocookie.com https://player.vimeo.com https://open.spotify.com https://w.soundcloud.com
  https://www.openstreetmap.org https://www.google.com;
object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'
```

- Frames load only after a click on an embed placeholder (4.5, D63); `/_folio/embed.js` is a `'self'` script.

- Hashes come from `ctx.scriptHashes` (inline scripts from the asset API, trusted html blocks, consent-gated
  inline scripts). Theme and plugin script files are `'self'`.
- `csp.directives` (9.7) adds hosts per directive; values are checked against
  `^(https://[a-z0-9.-]+(:\d+)?(/[\w./-]*)?|'sha256-[A-Za-z0-9+/=]+')$`, so a plugin cannot add `'unsafe-eval'`
  or `*`.
- `img-src` has no outside host: core writes no image address from another site (4.5), and the browser refuses
  one in a trusted html block. A plugin that shows images from another host adds exactly that host through
  `csp.directives`, as the Matomo option of the analytics plugin does.
- Admin (`/admin`): `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:
  blob:; media-src 'self' blob:; connect-src 'self'; frame-src 'self' https://www.youtube-nocookie.com
  https://player.vimeo.com https://open.spotify.com https://w.soundcloud.com https://www.openstreetmap.org
  https://www.google.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`. The six
  embed hosts are there so `core/embed` can load its frame in the canvas after the click (12.6). The text-action
  stream is same-origin, so `connect-src 'self'` covers it; the AI key never reaches the browser. TipTap and React need no `unsafe-eval`; the Vite build emits no inline
  script. Admin `style-src 'unsafe-inline'` covers floating-ui and dnd-kit transforms. `csp.directives` runs for
  the admin too, with `{area: 'admin'}`; plugins that only change the public site check `area === 'site'`.
- Preview iframes in the admin (`srcdoc`) inherit the admin CSP; they have no scripts.
- `/uploads/*`: the sandboxed CSP in 13.6.
- Preview pages and Customize previews use the public CSP plus `frame-ancestors 'self'`.

### 14.7 Uploads and media

13.6 is the authority: size limit, magic-byte sniffing that must agree with the extension, SVG refused,
`limitInputPixels`, `sharp.concurrency(1)`, EXIF and other metadata stripped by re-encoding, random suffix names,
`Content-Disposition: attachment` for non-media, the sandbox CSP and `nosniff` on `/uploads`.

- Image edits (13.6) run on the media row's own files only and never touch other media; the old edited file is
  deleted after the new one is written, and intermediate files in `/data/tmp` are always removed.
- WXR import (13.16): no external entities and no DTD processing; all imported HTML is sanitized with the `post`
  policy (`core/html` fallbacks included); downloaded media goes through the same type, sniff and size checks as
  an upload; imported users have no password and cannot log in until they are invited or reset; the job runs
  with the importing admin's capabilities.

### 14.8 Plugins and themes

- In-process, full trust (9.1). Bundled plugins pass `check-plugins.mjs`: no `child_process`, `vm`, `worker_threads`
  or `eval`/`new Function`; no `trustedHtml` import; SQL only on its own prefix (a static scan of SQL strings);
  every `uses` entry it needs declared; i18n keys present.
- The loader refuses a manifest whose id does not match the folder or collides with a bundled id, a missing
  `main`, a `folio` engine range the version does not satisfy, or `uses` entries it does not know.
- Crash marker and `FOLIO_SAFE_MODE=1` (9.4) recover from a plugin that kills the process.
- Themes have no server JavaScript (8.6.7); nunjucks runs with autoescape and a loader limited to the theme's
  `views/`, `layouts/` and the parent's folders. Theme `theme.json` CSS values are validated (8.6.4) before they
  become custom properties.

### 14.9 Privacy

- No outside requests by default: no Gravatar, no font CDN, no analytics, no images from other sites (4.5).
  Embeds are click-to-load placeholders in the editor and on the site; no request reaches the provider before
  the visitor clicks (D63). The update check (one daily request to GitHub) is a setting.
- Privacy requests (13.12) are confirmed by the data subject unless an admin skips that (with a password check).
  Export zips are mode 600 and deleted after 72 h. Logs carry the request id, never the email address.
- The cookie-consent plugin's log is anonymous, with no email, so it registers no exporter. The analytics and
  antispam plugins store no personal data. Plugins that store an email address or a user id register an
  exporter and an eraser (9.6); activity-log stores `ipKey(ip)`, never a full IP.
- With ai-assistant active and a key set, the text and images an editor sends with an Assist action go to
  Anthropic, and only when the editor runs an action. The plugin is off by default and stores no content.
- Webhook payloads leave out comment emails, IPs and user agents (9.11).
- Comment IPs and user agents are blanked after 30 days by default; the analytics plugin stores no IPs (a daily
  salted hash only).
- Logs carry the request id, method, path, status and duration; no bodies, no cookies, no passwords, no tokens,
  no email addresses. IPs only at `debug`.
- Demo and screenshot data use placeholders (`home.example.net`, `192.168.1.x`, made-up names from a fixed list
  of first names without surnames) per `AGENTS.md`.

### 14.10 Security tests

`server/test/security/`: route capability walk; CSRF (missing, wrong, cross-site `Sec-Fetch-Site`, wrong
Origin); XSS fixtures (`<script>`, `javascript:` links, `onerror`, SVG, `</script>` inside JSON, `{{ }}` in
content, a plugin returning a plain string) through save and render; html block trust (editor vs administrator,
unchanged block kept); path traversal (`/uploads/..%2f`, zip with `../`, symlink entries); upload sniffing (PNG
renamed `.pdf`, HTML renamed `.jpg`, SVG, a 30,000 x 30,000 pixel bomb); setup code race and throttle; login
timing (unknown vs known login within 20%); session rotation; CSP header present and hashes match the inline
scripts on a rendered page; outbound HTTP refuses `127.0.0.1`, `169.254.169.254`, a DNS name resolving to `169.254.169.254`
and a redirect to it. Second addendum additions: cookie flags with and without an https public URL; the 308 for
plain-http admin and auth requests; `req.ip` and `req.secure` with and without `FOLIO_TRUST_PROXY` (and
`config.ts` accepting the CIDR list); HTTP Basic accepted on `/api/v1` and refused on `/admin`, the session cookie
ignored when an `Authorization` header is present, no CSRF needed with Basic, `session_required` on
confirm-password routes, throttling after failures, a revoke taking effect at once despite the cache; webhook
URLs refused for private ranges unless the env flag is set, and the signature against a known vector; WXR entity
bomb with a DOCTYPE not expanded; privacy confirm GET changing nothing, token reuse refused, download expiring
after 72 h; the update request file written only with `update_core` and a recent confirm-password; the AI key
absent from every API response, admin payload and log line (ai-assistant tests).

### 14.11 Headless access and the update helper

Application passwords (D61, 7.1, 13.14):

- Stored as scrypt hashes only (`app_passwords.hash`, the users format); the password is shown once and never
  stored or logged in clear. 16 characters from a 32-symbol alphabet give 80 bits.
- HTTP Basic is accepted on `/api/v1` only, never for `/admin`, the site, `/install` or `/_folio`; over plain
  http only from private addresses. With an `Authorization` header the session cookie is ignored and no CSRF,
  Origin or `Sec-Fetch-Site` check applies, which is safe because a browser never adds that header to a
  cross-site request on its own.
- Routes that need a recent confirm-password, password and email changes, 2FA and application password
  management refuse Basic (`session_required`), so a leaked application password cannot create another one or
  take over the account.
- Failures count on the login throttle keys; `auth.login_failed` fires with reason `app_password`. Revoking takes
  effect at once (the 10 min verification cache entry is cleared). The security plugin can turn application
  passwords off (`auth.app_passwords_allowed`), and its 2FA does not apply to them.

Webhooks (D61, 9.11, 13.13):

- Secrets are sealed in the database with a key derived from `site_secret`, shown once, never logged and never in
  an export. Receivers check `X-Folio-Signature`.
- Outbound rules as in 14.2: private ranges refused unless `FOLIO_ALLOW_PRIVATE_WEBHOOKS=1`, checked after DNS
  pinning on save and on every attempt; no redirects; 10 s timeout. Payloads leave out personal data that is not
  needed (comment email, IP, user agent).

The update helper (D60, 13.15, 15.8):

- The container can only ask: it writes `request.json` with an id and `target: 'main'`. It never names a ref,
  image or command.
- The helper runs as root on the host, reads and deletes the file, validates the JSON (`{id, target}` with `id`
  matching `^[A-Za-z0-9-]{8,64}$` and `target` equal to `main`) and ignores anything else. The commands it runs
  are fixed in the script.
- `status.json` (mode 644) holds no secrets: state, step, versions, times and log lines from git and docker.
- The container still has no Docker socket and no host path beyond its volume and the `./update` bind mount.

## 15. Build, Docker, environment and logging

### 15.1 Workspace scripts (`folio/package.json`)

| Script | Does |
|---|---|
| `npm run build` | `tsc -b` over shared, plugin-api, server and the bundled plugins (project references), then `vite build` for the admin, then `node scripts/write-version.mjs` (`version.json`: version, commit, build time) |
| `npm run dev` | `scripts/dev.mjs`: `tsc -b -w`, `node --watch packages/server/dist/index.js` with `FOLIO_DATA_DIR=./.data` and `FOLIO_LOG_FORMAT=pretty`, and the Vite dev server on 5173 proxying `/api`, `/_folio`, `/uploads`, `/themes`, `/plugins` to 8070 |
| `npm run typecheck` | `tsc -b --noEmit`-equivalent for all projects plus `tsc --noEmit -p packages/admin` |
| `npm run lint` | ESLint flat config (typescript-eslint, react-hooks, the `react/no-danger` allowlist from 14.2) |
| `npm test` | `vitest run` with workspace projects (shared, server, admin jsdom, plugins) |
| `npm run e2e` | `playwright test` against `e2e/e2e-server.mjs` (a fresh temp data dir, `FOLIO_DEMO=1`) |
| `npm run screenshots` | `playwright test e2e/screenshots` (17) |
| `npm run check` | `i18n:check`, `scripts/check-templates.mjs`, `check-migrations.mjs`, `check-plugins.mjs`, `check-screenshots.mjs`, `check-docs.mjs` (banned words and em dashes in `README.md`, `CHANGELOG.md`, `docs/*.md`) |
| `npm run i18n:check` | 11.1; `node scripts/i18n-check.mjs` in P0 and P1 (English required), with `--complete` from P2 on (all five languages required) |

TypeScript settings: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` off (zod output types
clash with it), `module` and `moduleResolution` `NodeNext` for server-side packages, `Bundler` for the admin,
target ES2023. Packages emit ESM only.

Versioning: one version for Folio in `folio/package.json` (semver; `0.x` until phase 5 passes), copied into
every workspace package by `scripts/bump.mjs`. `CHANGELOG.md` gets a line per user-visible change in the same pull
request.

### 15.2 Docker image (`folio/Dockerfile`)

```dockerfile
# syntax=docker/dockerfile:1.7
FROM node:22-trixie-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/plugin-api/package.json packages/plugin-api/
COPY packages/server/package.json packages/server/
COPY packages/admin/package.json packages/admin/
# every plugin is a workspace package, so npm ci needs their package.json files
COPY plugins/ plugins/
RUN npm ci --no-audit --no-fund
COPY . .
ARG FOLIO_COMMIT=unknown
RUN FOLIO_COMMIT=$FOLIO_COMMIT npm run build && npm prune --omit=dev && rm -rf packages/*/test plugins/*/test

FROM node:22-trixie-slim
ENV NODE_ENV=production FOLIO_DATA_DIR=/data FOLIO_PORT=8070 NODE_OPTIONS=--max-old-space-size=512
WORKDIR /app
COPY --from=build /src/package.json /src/version.json ./
COPY --from=build /src/node_modules node_modules
COPY --from=build /src/packages packages
COPY --from=build /src/themes themes
COPY --from=build /src/plugins plugins
COPY --from=build /src/templates templates
COPY --from=build /src/locales locales
COPY --from=build --chmod=0755 /src/docker/folio-cli.sh /usr/local/bin/folio
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8070
VOLUME /data
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8070/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "packages/server/dist/index.js"]
```

- `node:22-trixie-slim` for both stages (D30). better-sqlite3 and sharp install their linux-arm64 and linux-x64
  glibc prebuilds; neither stage has a compiler. If a prebuild is missing for a new Node or library release,
  `npm ci` fails; the fix is to pin the previous version, not to add build tools.
- The admin's React, Vite, TipTap and dnd-kit are devDependencies: they end up in `packages/admin/dist` only.
- Everything under `/app` is owned by root and read-only to the `node` user (uid 1000). `/data` is the only
  writable path.
- `docker/folio-cli.sh` (W0) becomes `/usr/local/bin/folio`, so `docker compose exec folio folio <command>` runs
  the CLI (13.9). Its whole body is `#!/bin/sh` and `exec node /app/packages/server/dist/cli.js "$@"`; it writes
  nothing outside `/data`, so it works with `read_only: true`. `docker exec` can start it with umask 0000, so
  `cli.js` and `index.ts` add 022 to the umask before they write (`restrictUmask` in `paths.ts`): nothing under
  `/data` is group- or world-writable.
- `.dockerignore`: `node_modules`, `**/dist`, `.data`, `e2e/test-results`, `docs/screenshots`, `.git`.
- Image size goal: the layers above `node:22-trixie-slim` stay under 125 MB unpacked. A limit on the whole image
  would mostly measure the base, which is about 257 MB unpacked on amd64 by itself. The figure is the sum of the
  `docker history` layer sizes of the image minus that sum for the base, so it does not depend on the storage
  driver (on a containerd image store `docker image ls` also counts the compressed layers and shows 344 MB for
  the base). At the end of P0 it is 82 MB, 72.5 MB of it `node_modules`; in phase 1, with sharp 0.35.6 (3.4), it
  is 101.4 MB, 75.9 MB of it `node_modules`. The `image` job prints it for both architectures.

### 15.3 Compose files

`folio/docker-compose.yml` (production, D31):

```yaml
name: folio
services:
  folio:
    image: ghcr.io/johanhoel/folio:${FOLIO_TAG:-main}
    build: { context: ., args: { FOLIO_COMMIT: "${FOLIO_COMMIT:-unknown}" } }
    restart: unless-stopped
    init: true
    env_file: [{ path: .env, required: false }]   # compose 2.24+; a missing .env is not an error
    environment: { FOLIO_PORT: "8070", FOLIO_DATA_DIR: /data }   # fixed inside the container
    ports: ["${FOLIO_HTTP_PORT:-8070}:8070"]
    volumes:
      - folio-data:/data
      - ./update:/data/update    # bind mount for the update helper (13.15, 15.8); the installer creates it
    read_only: true
    tmpfs: [/tmp]
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    stop_grace_period: 20s
    logging: { driver: json-file, options: { max-size: "10m", max-file: "3" } }
volumes:
  folio-data:
```

`folio/docker-compose.staging.yml`: `name: folio-staging`, the same service with
`ports: ["${FOLIO_STAGING_PORT:-8071}:8070"]`, volume `folio-staging-data`, `env_file: [{path: .env.staging, required: false}]`, and
`FOLIO_DEMO=1` so it starts with demo content (`.env.staging` must then set `FOLIO_DEMO_PASSWORD`, or the server
refuses to start and says so in the log, 15.4). Staging is where an upgrade is tried first: copy a production
backup into the staging volume with the CLI `restore`, pull, start, look.

Image source: the compose file names the GHCR image built by CI from `main` and keeps `build: .` as the fallback.
The installer runs `docker compose pull` and, if that fails (no network to GHCR, or the package not public yet),
`docker compose build`. A Pi 4 needs about 10 minutes to build the admin; a pull takes about one.

`folio/.env.example` holds every variable from 15.4 with its default, commented, and placeholders only
(`FOLIO_PUBLIC_URL=http://192.168.1.x:8070`, `# ANTHROPIC_API_KEY=`).

The update bind mount: `./update` (next to the compose file, `/opt/amplitude/folio/update` on an installed host)
is mounted over `/data/update` inside the named volume, so the host helper can watch it at a stable path. The
installer creates it with owner 1000:1000 and mode 750. When it is missing, Docker creates it owned by root; the
container then cannot write the request file, Settings > Updates shows the manual commands, and the writable
directories check in site health names it.

Behind a reverse proxy (Caddy). This block also goes in `folio/README.md` under Install (W0):

```
# Caddyfile
home.example.net {
    reverse_proxy 127.0.0.1:8070
}
```

```
# .env
FOLIO_PUBLIC_URL=https://home.example.net
FOLIO_TRUST_PROXY=172.16.0.0/12
FOLIO_HTTP_PORT=127.0.0.1:8070
# FOLIO_HSTS=1
```

`FOLIO_HTTP_PORT=127.0.0.1:8070` publishes the port on loopback only, so the proxy is the only way in. A host
proxy reaches the container through the Docker bridge, so requests arrive from the bridge gateway, which
`172.16.0.0/12` covers. `FOLIO_HSTS=1` is optional. The text-action stream needs no Caddy setting; for nginx the
server already sends `X-Accel-Buffering: no`.

The server keeps an idle connection open for 65 s (`keepAliveTimeout`, with `headersTimeout` at 66 s) instead of
Node's 5 s, longer than the idle timeout of common proxies, so a proxy never reuses a connection the server has
just closed and a save does not fail with a reset.

### 15.4 Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `FOLIO_PORT` | `8070` | listen port inside the container (compose pins it; set it only outside Docker) |
| `FOLIO_HTTP_PORT` | `8070` | host port in compose |
| `FOLIO_HOST` | `0.0.0.0` | listen address |
| `FOLIO_DATA_DIR` | `/data` (`./.data` in dev) | database, uploads, installed themes and plugins |
| `FOLIO_PUBLIC_URL` | unset | the site's origin, for example `https://home.example.net`; overrides and locks the `site_url` option. An https value also makes cookies `Secure` (`__Host-folio_sid`) and sends admin and login traffic to it with a 308 (14.3) |
| `FOLIO_TRUST_PROXY` | unset | Express `trust proxy` value (`loopback`, `1`, or a comma-separated list of CIDRs, for example `172.16.0.0/12`, since from a host proxy Docker delivers requests from the bridge gateway) for a reverse proxy; without it `X-Forwarded-*` headers are ignored |
| `FOLIO_HSTS` | `0` | `1` sends `Strict-Transport-Security` (HTTPS sites only) |
| `FOLIO_UPLOAD_MAX_MB` | `32` | largest upload |
| `FOLIO_IMAGE_MAX_PIXELS` | `50000000` | sharp `limitInputPixels` |
| `FOLIO_MIN_FREE_MB` | `500` | uploads are refused below this much free space on `/data` |
| `FOLIO_SESSION_DAYS` | `14` | "Remember me" session length |
| `FOLIO_LOG_LEVEL` | `info` | `debug info warn error` |
| `FOLIO_LOG_FORMAT` | `json` | `json` or `pretty` |
| `FOLIO_SAFE_MODE` | `0` | `1` loads no plugins and the `base` theme (9.4); the file `/data/safe-mode` does the same |
| `FOLIO_ALLOW_FILE_MODS` | `0` | `1` allows zip uploads and deletes of plugins and themes from the admin (D23) |
| `FOLIO_DISALLOW_UNFILTERED_HTML` | `0` | `1` removes `unfiltered_html` from everyone, administrators included |
| `FOLIO_ALLOW_PRIVATE_WEBHOOKS` | `0` | `1` lets webhooks deliver to loopback, RFC 1918, `100.64.0.0/10` and `fc00::/7` addresses (9.11) |
| `FOLIO_IMPORT_MAX_MB` | `256` | largest WXR file for Tools > Import (13.16) |
| `ANTHROPIC_API_KEY` | unset | read by the ai-assistant plugin only (it overrides the plugin's key setting); never sent to the browser or written to a log; site health shows only whether it is set. Compose passes it through `env_file` |
| `FOLIO_DEMO` | `0` | `1` seeds demo content and a `demo` administrator at first start, skipping the wizard (e2e, screenshots, staging); never on a public site. `folio demo` adds the same content to a site that is already installed, without accounts (13.9) |
| `FOLIO_DEMO_PASSWORD` | unset | required with `FOLIO_DEMO=1`; the server refuses to start without it |
| `FOLIO_TAG` | `main` | image tag in compose |
| `FOLIO_COMMIT` | `unknown` | build argument, shown in site health |
| `TZ` | `UTC` | default for the site timezone at install |

`server/src/config.ts` parses all of them with zod at start and exits with one clear line per bad value.

### 15.5 Startup, upgrades and shutdown

Start order (`server/src/index.ts`):

1. Parse config; add 022 to the umask; check `/data` is writable; create the folders in 3.1 (`privacy/` with mode
   700); read `FOLIO_SAFE_MODE` and `/data/safe-mode`.
2. Apply a pending restore from `/data/restore-pending/` (9.11), moving the current database to
   `backups/replaced-<ts>.sqlite`.
3. Open the database with the pragmas in 5 (WAL, `foreign_keys`, `busy_timeout 5000`, `synchronous NORMAL`).
4. Read `schema_migrations`. A schema newer than the code: log "This database was written by a newer Folio
   (schema N). Restore a backup from before the upgrade, or run the newer image." and exit with code 78 (compose
   restarts it; the log says the same each time).
5. Pending core migrations: snapshot with better-sqlite3 `backup()` to `backups/pre-migration-<from>-<to>-<ts>.sqlite`
   (keep the last 3), run each in a transaction, record checksums. A failure restores nothing by itself: the
   transaction rolls back and the server exits with the snapshot path in the log.
6. Load themes, then plugins (crash marker, safe mode, plugin migrations), fire `app.init`.
7. Make the setup code when there is no user (13.2).
8. Listen; fire `app.ready`; log `Folio <version> listening on :8070`. Read `/data/update/status.json`; when it
   shows a finished run not yet reported (`update_last_seen_run`), fire `update.finished` once.

Upgrade path for users: press Update now on Settings > Updates (13.15, with the host helper of 15.8), or
`cd /opt/amplitude/folio && docker compose pull && docker compose up -d` (the installer does the same on a re-run).
Downgrades are refused by step 4; a rollback by the helper restores the pre-update backup with the old image, so
step 4 passes.

Shutdown on SIGTERM or SIGINT: stop accepting connections, let requests finish for up to 10 s, abort the running
job's `AbortSignal` (the job is marked `failed` with "interrupted" if it does not finish), fire `app.shutdown`,
`PRAGMA wal_checkpoint(TRUNCATE)`, close the database, exit 0. A second signal exits at once.

### 15.6 Logging

- One JSON object per line on stdout: `{t, level, msg, reqId?, area?, plugin?, ...}`. `pretty` prints aligned
  text for development.
- Request log at `info`: method, path (query removed), status, duration, request id, `servedBy` (`core`,
  `cache`). `/healthz` and static files log at `debug`. A path that carries a token (`/api/v1/auth/token/:token`,
  `/preview/:token`) is written with `:token` in its place, here and in `request.finished` and `site.not_found`.
  Their `referrer` keeps only the origin and that redacted path of the `Referer` header, without the query (which
  can hold a token too, as in `/admin/login/reset?token=`); a value that is not an http or https URL becomes `''`.
- Plugin errors log at `error` with the plugin id and land in `plugin_errors` (last 50 per plugin).
- No secrets, no bodies, no cookies, no email addresses; IPs at `debug` only (14.9). This covers
  `ANTHROPIC_API_KEY`, application passwords, webhook secrets and every token; privacy requests are logged by id.
- `api.audit.log` writes one line at `info` with `{audit: true, source, action, target, userId}`, so the trail
  reaches `docker logs` without the activity-log plugin.
- Docker's json-file driver rotates (10 MB x 3); nothing writes log files under `/data`, to spare SD cards.

### 15.7 Installer (`installers/linux/setup.sh folio`)

A new `folio)` case next to the others:

1. `docker_install`.
2. `cd "$SRC/folio"`; create `.env` from `.env.example` on the first run only, with `TZ` from the host (mode
   600). `FOLIO_PUBLIC_URL` stays unset, so the wizard records the address the owner opens it with.
3. `docker compose pull || docker compose build`, then `docker compose up -d`.
4. Wait up to 120 s for `http://127.0.0.1:8070/healthz`.
5. Write `/root/folio-install.txt` (mode 600): "Folio runs.", "Open: http://<ip>:8070/install", and the setup
   code from `docker compose exec -T folio folio setup-code` when the site is not set up yet.
6. Update helper (15.8): create `./update` (owner 1000:1000, mode 750) before step 3, copy
   `installers/linux/folio-update/folio-update.sh` to `/usr/local/sbin/folio-update` (mode 755) and the `.path` and
   `.service` units to `/etc/systemd/system/`, run `systemctl daemon-reload`,
   `systemctl enable --now folio-update.path` and `folio-update --hello`.

The usage lines, the `die` message and the header comment of `setup.sh` gain `folio`;
`installers/tests/check.py` checks for all four projects and for the update helper files; `installers/README.md` gets a Folio section; the root
`README.md` gets a Folio row with the one-line install command.

### 15.8 Update helper (`installers/linux/folio-update/`, W0)

The CamWatch and Home Deck pattern (D60): the admin writes a request file, a systemd path unit on the host notices
it, and a oneshot service does the work as root, outside the container.

Files:

- `folio-update.path`: `PathExists=/opt/amplitude/folio/update/request.json`, `Unit=folio-update.service`,
  `WantedBy=paths.target`.
- `folio-update.service`: `Type=oneshot`, `ExecStart=/usr/local/sbin/folio-update --request`,
  `TimeoutStartSec=30min`.
- `folio-update.sh` (installed as `/usr/local/sbin/folio-update`, bash with `set -euo pipefail`).

Steps of `--request`, as in CamWatch `release.sh`:

1. Read and delete `request.json`. Accept only `{id, target: 'main'}` (14.11); anything else is logged to the
   journal and ignored.
2. Write `status.json` with state `running` and step `backup`.
3. Back up with `docker compose exec -T folio folio backup --out /data/backups/pre-update-<ts>`.
4. Record the current image id and the git commit.
5. Step `pull`: `git -C /opt/amplitude pull --ff-only`, then `docker compose pull folio`; when the pull fails, step
   `build`: `docker compose build folio`.
6. Step `restart`: `docker compose up -d folio`.
7. Step `health`: poll `http://127.0.0.1:<FOLIO_HTTP_PORT port>/healthz` every 5 s for up to 120 s, and check
   that it reports the new version.

Rollback, when the new version is not healthy in time (step `rollback`):

- Retag the previous image, check out the previous commit, and stage the backup with
  `docker compose run --rm --no-deps folio folio restore /data/backups/pre-update-<ts>`.
- `docker compose up -d`, wait for `/healthz`, and write state `rolled_back` with the reason.
- If that also fails, write state `failed` with the two manual commands in `message`.

Otherwise it writes state `done`. Every step appends its output to `log` (the last 100 lines). The helper writes
`status.json` with mode 644 (atomically, through a temp file), keeps the last 3 pre-update backups and deletes
older ones. `folio-update --hello` writes `helper: true` and `hello` (the time) into `status.json` without
changing the rest; the installer calls it, and the service calls it at the end of every run.

Tests: `installers/tests/folio_update_test.py` runs the script with stub `docker`, `git` and `curl` on `PATH` and a
temporary folder for `/opt/amplitude`, for a healthy start, a timeout followed by a rollback, and a failed
rollback; it checks the `status.json` states and that the restore was staged. `installers/tests/check.py` checks
that the three files exist and that `setup.sh` installs them.

## 16. Testing and CI

### 16.1 Layers

| Layer | Tool | Where | Runs |
|---|---|---|---|
| Unit | vitest (D32) | `packages/*/test/`, `plugins/*/test/` | every push |
| Server integration | vitest + supertest over a temp data dir (`createTestApp`) | `packages/server/test/` | every push |
| Admin components and stores | vitest + jsdom + Testing Library | `packages/admin/test/` | every push |
| End to end | `@playwright/test` 1.63.0, Chromium, plus Firefox for the editor specs | `e2e/` | every push |
| Accessibility | `@axe-core/playwright` plus keyboard, focus and target size checks in Playwright | `e2e/a11y/` | every push, in the `e2e` job; a failure fails CI |
| Update helper | Python `unittest` with stub `docker`, `git` and `curl` on `PATH` | `installers/tests/folio_update_test.py` | every push touching `folio/` or `installers/` |
| Screenshots | Playwright, fixed viewport and demo data | `e2e/screenshots/` | on demand and before a release; checked by `check-screenshots.mjs` on every push |
| Image | `scripts/smoke-image.sh`, `scripts/smoke-upgrade.sh` | built image, amd64 and arm64 | every push to `main` and pull requests touching `folio/` |

No test reaches the internet. Outside services (DeepL, LibreTranslate, SMTP, the update check, webhook
receivers, WXR media hosts) are faked on `127.0.0.1` with port 0. The Claude API is never called: ai-assistant
tests mock `@anthropic-ai/sdk` with `vi.mock`, and the Assist e2e specs use the `echo-assist` fixture plugin.

### 16.2 What each workstream tests (minimum)

| Area | Must cover |
|---|---|
| Scaffold and release (W0) | `installers/tests/folio_update_test.py`: a healthy update, a timeout followed by a rollback, a failed rollback; the `status.json` states; the restore staged; `check.py` for the helper files |
| Block model (W1) | zod schemas of all 31 blocks; `parseDocument` limits (depth 9 refused, 2,001 blocks refused, 2 MB, duplicate ids); `migrate`; `canInsert` matrix; `cloneWithNewIds`; `diffDocs` (a move inside a column, a move between containers, a text edit with its word diff, an attribute change, add and remove, a nested container); `textToBlocks`; `parseEmbedUrl` for the map URLs; `translatableText`; rich text marks and `renderInline` escaping; `inlineToHtml` and `htmlToInline` round trip |
| Core blocks (W2) | a golden HTML file per block with default attributes and with every style option (`shared/test/blocks/golden/*.html`, updated only with `--update` and reviewed); XSS fixtures for every text attribute; Edit and `render()` root parity; embeds render a placeholder with no iframe and no provider URL in any `src`; a cover with no focal of its own uses the media point; an image with an `externalUrl` renders nothing; responsive images: image, gallery and cover write `srcset` with one entry per generated size, `sizes`, `width` and `height`, the first image-like block has `loading="eager"` and `fetchpriority="high"` and every later one `loading="lazy"`, and `sources` from `media.image_sources` give a `<picture>` |
| Server core (W3) | config parsing (the `FOLIO_TRUST_PROXY` CIDR list); migrations from empty and from every released schema (fixtures in `server/test/fixtures/db-<n>.sqlite`); auth, sessions, CSRF, throttling, setup code, password reset; token kinds and expiry; invites (the link returned without a transport and mailed through the capturing transport, accepting sets the password and signs in, expired gives 410, reuse refused, lost-password by email answers 204 for an unknown address); `server/test/cli.test.ts` runs every CLI command against a temporary data directory (user create, set-role, invite prints a link, cache clear, safe-mode on and off, export writes a zip that yauzl can read, `import-wxr --dry-run` prints the report); application passwords (format, alphabet, Basic rules of 7.1); webhooks (signature vector, retry schedule with the fake clock, private address refusal and its env override, CRUD, Send test against a local receiver, redeliver, the 14-day purge); jobs lanes and `run_after`; privacy (registry paging, timeouts, error isolation, core exporters and erasers on seeded rows; an editor gets 403; confirm GET has no effect, POST confirms, reuse gives 410; skip needs reauth; the zip holds `export.json` and `export.html`; the download expires after 72 h; erase records counts per eraser); site health checks with a fake fs, env and clock, the response shape and a report with no email address; updates (run writes `request.json`, 409 while running, the capability and reauth checks); cookie flags, the 308 and proxy handling (14.10); capability walk (14.10) |
| Content (W4) | save pipeline (each 4.9 step), statuses and scheduling, revisions cap, autosave, locks and `If-Match` (with the fake clock: a lock expires 60 s after the last heartbeat, takeover works, the previous holder's next heartbeat returns `takenOver`), revision compare (refuses an author on another user's post, 404 across posts), slugs, `old_paths` 301s, terms, search ranking, `search/admin` filtered per capability; bulk routes with mixed permissions return per-item failures; a trash purge with `trash_days` 7 under the fake clock; WXR import (block grammar, the classic HTML table, status mapping, link rewriting; a dry run leaves row counts unchanged; an import creates the expected rows; a second run skips; an unreachable image is reported and saved without an address; entities are not expanded; fixtures in `server/test/fixtures/wxr/`) |
| Media (W5) | sniffing table, sizes, EXIF rotation and stripping, pixel bomb, names, usage, delete in use, uploads headers; the focal-to-extract-box math; with a fixture image: rotate 90 swaps width and height, EXIF orientation is honored, a crop gives the exact size; capabilities, a 422 for a crop box outside the image, restore-original; media bulk |
| Site and themes (W6) | hierarchy order for every row of 8.5; parent and child lookup; tokens to CSS; customize values; menus; feeds; sitemaps; robots; 404; password-protected posts; CSP hashes; `ImageView.focal` in views |
| Comments and dashboard (W7) | 13.7 order of checks, threading, plain-text rendering, IP purge; dashboard by role |
| Admin shell (W8) | `SchemaForm` for every field type (with `assist`); `ListTable` (bulk menu, `aria-sort`); i18n provider; `can()`; the error summary and `aria-describedby`; dialogs return focus; dark tokens at 4.5:1 for text and 3:1 for UI; the palette filters commands and results by capability |
| Editor (W9) | 12.14, including the announcement strings in five languages |
| Extensions (W10) | manifest validation, activation, crash marker, safe mode (env and file), `uses` gating (`privacy`, `webhooks`, `editor`), hooks order and timeouts, plugin migrations prefix rule, resources CRUD and CSV, actions, jobs, tasks, mail, http rules, assets and CSP additions; text actions (the run route validates values and capability, the SSE stream sends `delta`, `done` and `error`, DELETE aborts the signal, at most 3 running); `registerCommand` (filtered by capability; an `action` command resolves to the route of the page, tab or resource that holds the action, and one whose action does not exist is left out); plugins bulk; registrations of all three kinds end on deactivate |
| Templates (W11) | 10.8 |
| Languages (W12) | 11.13 |
| Bundled plugins (W13) | each plugin's own tests (9.13) plus one e2e spec per plugin that has public output or an admin page |

### 16.3 End-to-end specs (`e2e/`)

- `e2e/e2e-server.mjs` starts the built server on port 0 with a temp `FOLIO_DATA_DIR`, `FOLIO_DEMO=1` and
  `FOLIO_DEMO_PASSWORD` from its arguments, and prints the URL once listening. `e2e/helpers/server.ts` is a
  worker-scoped fixture (`test.extend<{}, {folio: {url: string; password: string}}>`) that spawns it, waits for
  the URL, sets the worker's `baseURL` and stops the server when the worker ends; `startServer({demo: false})`
  gives a spec its own fresh, not-installed server (install specs, starter screenshots). `playwright.config.ts`
  has no `webServer`, because that starts one server for the whole run, not one per worker. Workers: one per CPU
  up to 4.
- `e2e/helpers/api.ts` logs in through the API and stores `storageState` per role; `helpers/dnd.ts` is 12.7's
  drag helper.
- Specs by area: `install/` (wizard with the setup code, wrong code throttled, starter import), `auth/` (login,
  2FA with the security plugin, reset link), `editor/` (12.14), `content/` (lists, bulk, trash, page tree drag),
  `media/`, `comments/` (post as visitor with JS off, moderate), `appearance/` (themes, customize preview, menus
  drag tree, site editor part), `templates/` (gallery, save as template, patterns, starters), `plugins/` (activate,
  settings, one spec per plugin), `languages/` (add language, translate a page, switcher, Translations screen,
  admin in Finnish), `site/` (every theme renders the demo with no console errors and no CSP violations;
  `embed.spec.ts`: a Playwright request listener sees no request to a provider before the click, and the iframe
  loads after it).
- Second addendum specs, each in its owner's folder: `auth/invite.spec.ts` (an admin invites, the link comes from
  the mail sink, the new user sets a password and lands on the dashboard), `editor/post-lock.spec.ts`,
  `editor/revisions-compare.spec.ts`, `editor/assist.spec.ts` (12.14), `content/bulk-actions.spec.ts` (posts:
  publish and change category; media: trash; users: role), `media/media-edit.spec.ts` (crop, rotate, focal point,
  restore original), `tools/privacy.spec.ts` (request, mail sink, confirm, download, erase),
  `tools/import-wxr.spec.ts` (upload the Gutenberg fixture, dry run, import, report CSV),
  `tools/webhooks.spec.ts` (create, Send test to a local receiver, deliveries log), `users/app-passwords.spec.ts`
  (create, use it with Basic from the spec's request context, revoke), `settings/settings-updates.spec.ts` (with
  fixture `status.json` files: helper present, running, rolled back, no helper), `shell/command-palette.spec.ts`
  (open, search a post, open it, run Toggle dark mode).
- Accessibility (`e2e/a11y/`, W14; D59, 13.11). Every spec uses `@axe-core/playwright` with the tags `wcag2a`,
  `wcag2aa`, `wcag21a`, `wcag21aa` and `wcag22aa`, and requires zero serious and zero critical violations:
  - `themes.spec.ts`: every view of templates.md 3.3 in all five themes (home, single, page, archive, category,
    tag, author, search with and without results, 404, password form, open comments), once with every plugin off
    and once with every bundled plugin with public output on. It also renders every layout with the demo post, a
    page made from each of the 21 page templates (plugins on, and in `base` with them off so the fallbacks are
    checked), a page holding every core pattern and an embed placeholder for each provider. The "plugins on" pass
    adds a page holding every plugin block with public output, the cookie-consent banner open, and the forms and
    newsletter error states (plugins.md, Conventions, Accessibility). It checks that nav links, pagination, tag
    links, the comment reply link and the language switcher are at least 24x24 CSS px; that with a sticky header
    no focused element is hidden under it (2.4.11); that the mobile menu opens with Enter on its `summary`; that
    the skip link moves focus to `main`; and that a 320 px wide window needs no sideways scrolling (1.4.10). The
    full list is in templates.md section 10.
  - `admin.spec.ts`: login, dashboard, the posts list, the editor with the demo post, the revision compare view,
    the media library and details modal, comments, users, profile, each settings section (Updates included),
    plugins, appearance and customize, templates, every Tools screen (site health, privacy, webhooks, import,
    export) and translations, in both the light and the dark scheme. On each screen a helper measures every
    visible button, link outside running text, input and toolbar control and fails when one is under 24x24 CSS px
    (WCAG 2.5.8, with its inline-text exception).
  - `keyboard.spec.ts`: moves a block with Space and the arrow keys and checks the live region text for lift, move
    and drop; cancels a second move with Escape and checks the cancel text and that the block is back; tries a
    refused slot and checks the refusal text; reorders a menu item with the Up and Down buttons. Focus order: it
    tabs through the login screen, the admin shell (skip link first) and the editor top bar and checks the order
    against the visual order, that the focus ring is visible, and that no focused element is hidden under the
    sticky bars (2.4.11). Dialogs return focus to their opener.
- Every spec runs against the admin in English except `languages/`, which runs the main flows in Swedish too.

### 16.4 CI workflow (`.github/workflows/folio.yml`)

Triggers: `push` and `pull_request` with `paths: ["folio/**", "installers/**", ".github/workflows/folio.yml"]`, and
`workflow_dispatch`. Concurrency group per ref, canceling older runs.

| Job | Runs on | Steps |
|---|---|---|
| `check` | `ubuntu-24.04` | checkout; `actions/setup-node@v4` with Node 22 and npm cache; `npm ci`; `npm run build`; `npm run typecheck`; `npm run lint`; `npm run check`; `npx playwright install --with-deps chromium` (some unit tests drive a headless Chromium: `embed.js`, the base theme layout checks); `npm test -- --coverage` (coverage report uploaded, no threshold gate in v1); `python3 installers/tests/folio_update_test.py` |
| `e2e` | `ubuntu-24.04`, needs `check` | `npm ci`; `npx playwright install --with-deps chromium firefox`; `npm run build`; `npm run e2e` (the `e2e/a11y/` specs included; an axe violation, a target under 24x24 px or a wrong focus order fails the job); upload the HTML report, the axe results as JSON and traces on failure |
| `image` | matrix `ubuntu-24.04` (amd64) and `ubuntu-24.04-arm` (arm64), needs `check` | `docker build --build-arg FOLIO_COMMIT=${GITHUB_SHA::7} -t folio:ci folio`; `scripts/smoke-image.sh folio:ci`; `scripts/smoke-upgrade.sh folio:ci`; print the size of the layers above the base (15.2). On `main` only (job `permissions: packages: write`): `docker/login-action` to GHCR with `GITHUB_TOKEN`, `docker/build-push-action` with `outputs: type=image,name=ghcr.io/johanhoel/folio,push-by-digest=true,push=true` (the layers are cached from the build above), and the digest uploaded as an artifact `digest-<arch>` |
| `publish` | `ubuntu-24.04`, needs `e2e` and `image`, only on `main`, `permissions: packages: write` | download both digests; `docker/setup-buildx-action`; `docker/login-action`; `docker buildx imagetools create -t ghcr.io/johanhoel/folio:main -t ghcr.io/johanhoel/folio:sha-<short> <both digests>`; `docker buildx imagetools inspect` to check both platforms are there. Nothing is built twice and no arm64 build runs under QEMU |

`smoke-image.sh`: runs the image read-only with a tmpfs `/tmp` and a temp volume, waits for `/healthz`, checks
that `/` redirects to `/install`, reads the setup code with the CLI, completes the wizard with `curl` (form posts
with the CSRF token), logs in through the API, creates a page with a paragraph and an image upload (a small JPEG
fixture), checks the page renders with the CSP header, confirms the password (`POST /api/v1/auth/confirm-password`,
which activation needs, 14.3), activates and deactivates every bundled plugin, sends SIGTERM and checks a clean
exit within 20 s.

`smoke-upgrade.sh`: starts the previous `ghcr.io/johanhoel/folio:main` image (skipped with a notice when none
exists yet) on a volume, installs it with demo content, stops it, starts `folio:ci` on the same volume, and checks
that migrations ran, a `pre-migration-*.sqlite` snapshot exists, and the demo pages still render with the same
text.

The repository's existing `checks.yml` `installers` job already runs `bash -n`, shellcheck and
`installers/tests/check.py` over all of `setup.sh`, so the new `folio` case is covered there.

### 16.5 Rules for pull requests

- A pull request touches the folders of one workstream (3.3), its locale area, its e2e folder, screenshots and
  `CHANGELOG.md`, and nothing else; shared contract changes (section 4, 5, 7, 9 types) go in their own small pull
  request first.
- CI is green before merge (AGENTS.md). A failing flaky test is fixed or quarantined with an issue, never retried
  until it passes.
- New user-visible features come with their screenshot (17) and `CHANGELOG.md` line in the same pull request.
- `docs/plugins.md` and `docs/templates.md` are updated with any change to the plugin API, a bundled plugin, a
  theme, a template or a starter site.

## 17. Screenshots

AGENTS.md asks for screenshots of every feature. They live in `folio/docs/screenshots/`, are JPEG, kebab-case,
and are made by `npm run screenshots` (`e2e/screenshots/<area>.spec.ts`), never by hand.

### 17.1 Rules

- Viewport 1280 x 800 at device scale 1 (phone shots 390 x 844, names ending in `-mobile`); written as PNG by
  Playwright and converted with sharp to JPEG quality 82, width 1280 (or 390).
- Demo data only (`server/demo/demo.ts`): site "Birch & Brook", placeholder addresses (`home.example.net`,
  `192.168.1.x`), first names without surnames, art from `templates/art/`, no faces, no passwords, tokens or keys
  on screen (secret fields show dots). Install shots use a fresh server without `FOLIO_DEMO` and show the setup
  code field empty.
- Deterministic: `page.clock.setFixedTime('2026-12-01T10:00:00Z')`, site timezone Europe/Stockholm, animations
  and the caret off (`reducedMotion: 'reduce'`, a stylesheet that hides carets), fonts loaded before the shot.
  The server's clock starts at the same time: the screenshots project sets the worker option `serverClock`, and
  `e2e-server.mjs --clock` loads `e2e/server-clock.mjs`, which runs the server's `Date.now()` from that time at a
  tenth of real speed. Saved times, revision times and post dates in the shots then match on every run.
- `scripts/check-screenshots.mjs` (CI): every image named in `README.md` and `docs/*.md` exists, is a JPEG of
  width 1280 or 390, has a kebab-case name, and every file in the folder is referenced somewhere.
- The same specs write `themes/<id>/screenshot.jpg` (1200 x 900), `templates/pages/thumbnails/<slug>.jpg` (640
  wide) and `templates/starters/<slug>/screenshot.jpg` (1280 wide).

### 17.2 The list

Install, login, dashboard and lists:

| File | Shows |
|---|---|
| `install-setup-code.jpg` | wizard step with the setup code field |
| `install-starting-point.jpg` | wizard step with the 6 starter sites |
| `login.jpg` | admin login |
| `menu-help.jpg` | the side menu with the help bubble of Pages open beside it |
| `login-two-factor.jpg` | the login asking for the two-factor code (security plugin active) |
| `set-password.jpg` | the "Set your password" screen from an invite link, with the strength meter |
| `lost-password.jpg` | the lost-password form on the login screen, which takes a login or an email address, after sending ("If the account exists, a link is on its way") |
| `dashboard.jpg` | the phase 1 dashboard: the welcome line with the site title, quick actions, at a glance (published posts, published pages, drafts, media items) and your recent drafts. Retaken in P2 when the activity widget and the plugin chart widget arrive |
| `posts-list.jpg` | the phase 1 posts list: status views with counts (one draft is added for the shot), search, and Title and Date sortable. Retaken with the month and category filters in P2 and the language chips in P3 |
| `posts-bulk.jpg` | posts list with three rows ticked and the bulk menu open on Change category |
| `command-palette.jpg` | the command palette over the dashboard, a search for "about" with a page, a command and a screen |
| `admin-dark.jpg` | the dashboard in the dark scheme, which follows the system setting until the Profile choice arrives in P2 |
| `pages-tree.jpg` | pages as a tree, one row being dragged |
| `terms.jpg` | categories with the side form and per-language names |

Editor:

| File | Shows |
|---|---|
| `editor.jpg` | the demo Home page: the foot of the cover, the section of three columns (selected) and the pull quote; inspector open on the section's settings |
| `editor-drag-drop.jpg` | a block dragged from the library into a column, drop line visible |
| `editor-nested-layout.jpg` | section > columns > group selected, list view open |
| `editor-rich-text.jpg` | the block toolbar's text controls over a paragraph with bold and italic words, and the link popover for the selected words with an address typed |
| `editor-slash-menu.jpg` | slash menu filtered to "ima" |
| `editor-patterns.jpg` | library Patterns tab with previews |
| `editor-mobile-preview.jpg` | the canvas at the Mobile preview width with the columns of the demo Home page stacked |
| `editor-revisions.jpg` | revision diff with added, changed and moved blocks |
| `editor-revision-compare.jpg` | two revisions side by side with word diff marks, a moved block and an attribute change |
| `editor-locked.jpg` | the dialog "Anna is editing this page" with Take over, Preview and Back to list |
| `editor-taken-over.jpg` | the read-only editor with "Erik took over this page" |
| `editor-keyboard-move.jpg` | a block lifted with the keyboard, the drop line at its new place, and the polite live region's announcement, which the spec shows in a bar at the bottom (on screen the region is visually hidden) |
| `editor-assist.jpg` | the Assist menu on a paragraph and the suggestion popover with Replace, Insert below, Copy and Discard (made with the fixture text action) |
| `editor-dark.jpg` | the editor in the dark scheme from the system setting, framed as `editor.jpg`: dark panels and top bar around a canvas that keeps the theme's light colors (13.17) |
| `editor-plugin-panel.jpg` | the seo document panel with its analysis |
| `editor-translation.jpg` | a Swedish translation with the source column and the out-of-date banner |

Templates, appearance and media:

| File | Shows |
|---|---|
| `template-gallery.jpg` | "Choose a starting point" with the 21 page templates |
| `templates-screen.jpg` | Templates screen with user templates and import and export |
| `site-editor.jpg` | header part open in the editor, language bar |
| `starters.jpg` | starter sites screen |
| `starter-import.jpg` | the import plan dialog |
| `themes.jpg` | themes screen with base and its four children |
| `customize.jpg` | Customize with colors open and the live preview |
| `menus.jpg` | menu tree builder mid-drag |
| `media-library.jpg` | library grid with the type filter and search. The month, "Unattached" and "Used in" filters come in P2 |
| `media-details.jpg` | details dialog of a demo image with "Used in 4 posts" |
| `media-picker.jpg` | the media picker of an image block, Media library tab, one image chosen |
| `media-alt-warning.jpg` | an image block without alt text: the toolbar badge and the inspector notice |
| `media-edit.jpg` | the details modal in Edit image mode, crop box at 16:9, rotate and flip buttons |
| `media-focal-point.jpg` | the focal point picker on a photo whose subject is off center |
| `comments.jpg` | moderation queue with a spam reason shown |

Plugins, users, settings, languages, tools:

| File | Shows |
|---|---|
| `plugins.jpg` | plugins screen with "This plugin can" lines |
| `users.jpg` | users list with roles |
| `user-invite.jpg` | the add-user form with "Send invite" chosen, and an invited row with its badge |
| `profile.jpg` | profile with admin language, color scheme and sessions |
| `app-passwords.jpg` | Profile > Application passwords with a new password shown once (a made-up value) and the list with last used times |
| `settings-general.jpg`, `settings-reading.jpg`, `settings-discussion.jpg`, `settings-media.jpg`, `settings-permalinks.jpg`, `settings-languages.jpg` | each settings section |
| `settings-writing.jpg` | Settings > Writing with "Empty trash after 30 days" |
| `settings-privacy.jpg` | Settings > Privacy with the page picker and the "Create privacy policy page" button |
| `settings-updates.jpg` | Settings > Updates with the helper present and an update available |
| `settings-updates-running.jpg` | Settings > Updates during a run, at the health step, with log lines |
| `settings-updates-manual.jpg` | Settings > Updates without the helper, showing the two commands |
| `translations.jpg` | Translations screen, Swedish, filter Missing |
| `admin-swedish.jpg` | dashboard in Swedish |
| `admin-finnish-editor.jpg` | the editor in Finnish |
| `site-health.jpg` | Tools > Site health with Fail, Warn and Pass groups; one Warn (the Proxy check) with its fix line visible |
| `privacy-tools.jpg` | Tools > Privacy, Export tab, with requests in several states |
| `privacy-export-html.jpg` | the `export.html` of a demo export opened in the browser |
| `privacy-confirm.jpg` | the `/_folio/privacy/confirm` page a person opens from the confirmation mail, with what was asked and the Confirm button |
| `webhooks.jpg` | Tools > Webhooks with the form and the events checklist |
| `webhook-deliveries.jpg` | the deliveries log with one retrying delivery opened |
| `import-wxr.jpg` | Tools > Import with a dry-run report |
| `tools-export.jpg` | Tools > Export with a finished export ready to download |

Public site:

| File | Shows |
|---|---|
| `theme-base.jpg`, `theme-journal.jpg`, `theme-studio.jpg`, `theme-harbor.jpg`, `theme-fjord.jpg` | the demo home page in each theme |
| `site-post.jpg` | a single post with featured image and comments |
| `site-search.jpg` | search results with highlights |
| `site-language-switcher.jpg` | a Swedish page with the switcher open |
| `site-mobile.jpg` | home on a phone, menu open once menus land in P2 (390 x 844, also named in the rules above) |
| `site-embed-placeholder.jpg` | a video embed on the site as a click-to-load placeholder, before the click |
| `starter-business.jpg`, `starter-agency.jpg`, `starter-restaurant.jpg`, `starter-blog.jpg`, `starter-portfolio.jpg`, `starter-event.jpg` | each starter site's home after import |

Bundled plugins (one admin shot each, plus the public output where there is one):

| File | Shows |
|---|---|
| `plugin-seo.jpg`, `plugin-seo-site.jpg` | SEO settings, Social section with the default share image; a page with the breadcrumbs block |
| `plugin-forms.jpg`, `plugin-forms-site.jpg` | form builder (the form block selected, its fields in the inspector); the contact form on the site |
| `plugin-antispam.jpg` | spam stats widget and blocklists |
| `plugin-cache.jpg` | cache stats and purge |
| `plugin-security.jpg` | two-factor setup with a demo QR code (`login-two-factor.jpg` shows the login step) |
| `plugin-backup.jpg` | backups list with a running job |
| `plugin-smtp.jpg` | mail log with one failed message (the SMTP settings are the page's other tab) |
| `plugin-analytics.jpg` | stats page with the line chart |
| `plugin-code-snippets.jpg` | snippet list and edit form |
| `plugin-custom-fields.jpg`, `plugin-custom-fields-site.jpg` | a field group with a repeater; a post showing its field values through the field block |
| `plugin-redirects.jpg` | the Rules tab with hit counts |
| `plugin-image-optimizer.jpg` | bulk optimize with progress |
| `plugin-cookie-consent.jpg`, `plugin-cookie-consent-site.jpg` | settings; the banner on the site |
| `plugin-extra-blocks.jpg`, `plugin-extra-blocks-site.jpg` | accordion in the editor; tabs, pricing and testimonials on the site |
| `plugin-content-types.jpg`, `plugin-content-types-site.jpg` | a custom post type form; that type's archive on the site |
| `plugin-tables.jpg`, `plugin-tables-site.jpg` | grid editor; a sortable table on the site |
| `plugin-toc.jpg`, `plugin-toc-site.jpg` | settings; a post with its table of contents |
| `plugin-share.jpg`, `plugin-share-site.jpg` | settings; share buttons under a post |
| `plugin-newsletter.jpg`, `plugin-newsletter-site.jpg` | subscribers; the signup block |
| `plugin-maintenance.jpg`, `plugin-maintenance-site.jpg` | settings with the admin bar notice; the coming soon page |
| `plugin-machine-translate.jpg` | the Usage tab: characters this month and the 12-month chart |
| `plugin-activity-log.jpg` | Tools > Activity log with filters and rows of several action groups |
| `plugin-activity-log-widget.jpg` | the "Recent activity" dashboard widget |
| `plugin-ai-assistant.jpg` | AI assistant settings with the "no key" explanation and the usage counter |

A new feature in a pull request adds its row here and its shot in `docs/screenshots/`. Plugin screenshots stay
in the light scheme; `admin-dark.jpg` and `editor-dark.jpg` are the only dark ones.

## 18. Phased delivery

Each phase ends with a pull request (or a set of them) merged into `main` with green CI, and `main` stays
installable after every merge (AGENTS.md). Workstreams inside a phase run in parallel; the "needs" column says
what must be merged first. Acceptance checks are written as tests where possible; the rest are steps a reviewer
runs on a fresh `docker compose up`.

### 18.1 Before phase 1: the two companion documents

`docs/plugins.md` and `docs/templates.md` are written from this plan before phase 3 starts. Plugin and template
agents build against those documents, and a pull request that changes the API updates them.

### 18.2 Phases

| Phase | Workstreams | Needs | Delivers |
|---|---|---|---|
| P0 Scaffold and contracts | W0, W1 (types only), W3 (skeleton and `runtime/`), W8 (shell skeleton), W12 (i18n core: `createTranslator`, catalogs, the bundle route, `i18n-check.mjs`), W14 | nothing | 18.3 |
| P1 Blocks, editor and the first page | W1, W2, W3, W4, W5, W6 (base theme), W8, W9, W11 (the marker resolver only, `shared/src/templates/resolve.ts`: W6 needs `resolveTemplate` in `part-default` mode for the base theme's parts) | P0 | 18.4 |
| P2 WordPress basics | W0 (the `folio` wrapper in the image), W1 (word diff), W2 (focal point attributes), W3 (users, invites, settings, site health, update API, core mails, CLI, privacy core, webhooks, application passwords, job lanes, HTTPS behind a proxy), W4, W5 (focal point, image edits, bulk), W6 (children, customize, menus), W7, W8 (Users, Profile, Settings, Tools screens, command palette, dark scheme), W9 (locks, revision compare), W11 (parts and site editor); every workstream writes sv, nb, da and fi for its own locale area | P1 | 18.5 |
| P3 Extensions, templates and languages | W10, W11, W12, W4 with W5, W3 and W8 (WXR import), W9 with W5 (Assist), W6 with W14 (theme accessibility spec) | P2 (W10 needs only P1) | 18.6 |
| P4 The 23 bundled plugins | W13 (groups below) | P3's W10 | 18.7 |
| P5 Release | W0 (update helper, installer, README), W14, every workstream for its screenshots and docs | P4 | 18.8 |

### 18.3 P0 Scaffold and contracts

- `folio/` workspace with every package, every stub in 3.2 and 12.5, `tsconfig` project references, ESLint,
  vitest workspace, Playwright config, `Dockerfile`, both compose files, `.env.example`, `folio/README.md` (AGENTS
  shape with "Not ready yet" under Use), `folio/AGENTS.md` pointing at this plan, `CHANGELOG.md`.
- Shared contracts as code: `Block`, `FolioDoc`, `LIMITS`, `Inline`, `StyleAttrs`, `BlockDef`, `BlockRegistry`,
  `SafeHtml`, `html```, `RenderContext`, `FieldSchema` and `fieldsToZod`, `FilterMap` and `ActionMap` with every
  hook in 9.7, the capability table (6), the `PluginApi` types (9.6), template file types (10), i18n
  `createTranslator`.
- Every interface of 3.5 as a stub with its final signature; `server/src/runtime/hooks.ts` working (the save
  pipeline and the site use it from P1), `tasks.ts`, `jobs.ts` and `mail.ts` working with core callers only.
- Server: config, logging, `0001_init` with the whole schema in 5.1, migration runner with checksums and the
  pre-migration snapshot, `/healthz`, sessions, CSRF, scrypt, setup code, the install wizard (title, language,
  admin account; starter choice grayed out until P3), `/admin` serving the shell with login and an empty
  dashboard.
- `t()` from the first line of admin and server code; `GET /api/v1/i18n/bundle`; English catalogs for `shell`,
  `install` and `server`.
- CI `check` and `image` jobs (no `publish` yet).

Acceptance: `npm ci && npm run build && npm run check && npm test` pass; `smoke-image.sh` passes on amd64 and
arm64 runners (wizard with setup code, login, logout); a second start of the image keeps the admin account;
`check-migrations.mjs` passes; a reviewer can open `/install`, finish it, and log in.

### 18.4 P1 Blocks, editor and the first page

- W1: schema, rich text, render, registry, migrations, `diffDocs`, `translatableText`, `cloneWithNewIds`.
- W2: all 31 blocks with render, zod, defaults, golden HTML and edit modules; `blocks.css`; public icons.
- Embeds (4.5, 14.9): W1 `parseEmbedUrl` with the map providers, W2 the click-to-load placeholder render, W3
  `/_folio/embed.js` and the frame hosts in the CSP.
- Responsive images (4.5, 13.6): W5 `imageSources` from the generated sizes, W2 `srcset`, `sizes`, `width`,
  `height`, lazy loading and the eager first image in image, gallery and cover. Focal point, crop and rotate are
  P2 (18.5).
- W4: post types, posts API with save pipeline, revisions, autosave, slugs, search, preview tokens, the posts and
  pages lists (`screens/Posts`).
- W5: upload pipeline, sizes, library screen, media picker.
- W6: site router, permalinks, template hierarchy, nunjucks engine, `base` theme with layouts and parts defaults,
  theme tokens CSS.
- W11: the marker resolver only, `resolveTemplate` in `shared/src/templates/resolve.ts` with both modes of 10.6,
  so W6 renders the `base` theme's default parts in `part-default` mode (8.6.6 step 4). The rest of W11 starts in
  P2 (parts and the site editor) and P3.
- W8: admin shell, menu, UI kit, `SchemaForm`, `ListTable`. `Chart`, `JobProgress`, `ConfirmPassword` and
  `CopyField` (13.1) come with the first screens that use them: the dashboard widgets, jobs and import (P2, P3),
  application passwords and plugin activation.
- W9: the editor (section 12) for posts and pages, with the editor rules of 13.11 from the start: the keyboard
  drag path and its announcements (12.7), block mover buttons and "Move to", 24x24 targets in the toolbar and list
  view, and the alt text prompts (12.8, 12.9).

Acceptance:
- In a fresh install, a user creates a page, drags a Columns block from the library, drags an Image into the
  second column (uploading a JPEG), types a heading and two paragraphs with bold and a link, publishes, and sees
  the same layout on the site at desktop and phone widths (`e2e/editor/first-page.spec.ts`).
- All `e2e/editor/` specs pass in Chromium and Firefox; the 250-block perf test passes.
- Golden HTML for 31 blocks; XSS fixtures pass; a 422 outlines the failing block.
- Autosave, restore after a killed tab and the 409 dialog work (e2e).
- `e2e/a11y/keyboard.spec.ts` passes its block part (lift, move, drop, cancel, refused slot, live region text).
- `site/embed.spec.ts` passes: no request reaches YouTube or the map host before the click.

### 18.5 P2 WordPress basics

- Categories and tags with per-language names (UI shows one language until P3), menus with the tree builder and
  locations, comments end to end, feeds, sitemaps, robots, search page, dashboard widgets, users and profile,
  all settings sections, Tools > Site health with its fix lines (W3 checks, W8 screen), update check, scheduled
  tasks and job lanes.
- Second addendum items that land here:
  - Users: invites, reset by login or email, the `folio` CLI and its image wrapper (W3, W8, W0; 13.9). The site
    export zip comes with the CLI: `folio export` and Tools > Export (W3 `server/src/export/`, W4 the
    `/api/v1/export` routes in `api/import.ts`, W8; 13.16).
  - Post locks with the 20 s heartbeat, the lock dialog and the taken-over notice (W4 routes, W9 UI; 12.10).
  - Compare two revisions with the word diff (W1 `diff.ts`, W4 route, W9 view; 12.11).
  - Privacy tools in core: requests, export zip, erase, the consent log and the privacy page button (W3, W8;
    13.12). The plugin API for them comes in P3, the plugin exporters in P4.
  - Settings > Updates and its API, reading `/data/update/status.json` (W3, W8; 13.15). The helper is P5.
  - HTTPS behind a reverse proxy: `FOLIO_PUBLIC_URL`, `FOLIO_TRUST_PROXY`, the 308 and the `__Host-` cookie (W3;
    7.1, 15.4). The README section is P5.
  - Focal point and image edits: crop, rotate, flip, restore original (W5 media, W2 attributes and render, W6
    featured images in views, W9 inspector; 13.6).
  - Bulk actions on posts, pages, media, comments, terms and users (W4, W5, W3, W8 lists; 9.8). Plugins bulk
    comes with the Plugins screen in P3.
  - Trash auto-empty: `trash_days` ("Empty trash after [n] days" on Settings > Writing, W8) and the daily tasks
    `core.trash_purge` (W4) and `core.media_trash_purge` (W5) on the task runner (W3; 13.4, 13.6, 13.10).
  - Application passwords and webhooks with the jobs lanes (W3 auth, webhooks, jobs; W8 screens; 13.13, 13.14).
    `api.webhooks` for plugins is P3.
  - Command palette and the dark scheme (W8; W4 for `/api/v1/search/admin`; 13.17). `GET /api/v1/admin/commands`
    answers `[]` from its phase 0 stub until W10 builds `api.admin.registerCommand` in P3.
  - The admin rules of 13.11 on every screen as it is built (W8).
- Child themes `journal`, `studio`, `harbor`, `fjord`; Customize with live preview; template parts and the site
  editor (10.4).
- Admin strings complete in en, sv, nb, da and fi for every screen built so far; `npm run i18n:check` gains
  `--complete` here and stays clean (11.1).

Acceptance: every row marked v1 in 2.1, 2.2, 2.5, 2.8, 2.9, 2.10, 2.11 and 2.12 works in a reviewer's
walk-through on a Pi 4 (or the arm64 runner), except WXR import, Assist and the plugin-facing APIs, which are P3,
and the update helper, which is P5 (the screen shows the two commands until then); themes render the demo
content with no console errors and no CSP violations; `e2e/a11y/admin.spec.ts` passes in light and dark with zero
serious and zero critical violations and no target under 24x24 CSS px; the second addendum specs of 16.3 that
belong to P2 pass; the admin can be used end to end in Finnish.

### 18.6 P3 Extensions, templates and languages

- W10: loader, manifest validation, `uses` gating, crash marker, safe mode, hooks, plugin tables and migrations,
  routes and middleware, assets and CSP, declarative admin (resources, forms, actions, tabs, dashboards, charts),
  the plugin-facing parts of jobs, tasks and mail (wrapping W3's `runtime/`), `api.spam` (over W7's
  `comments/spam.ts`), http, auth challenges, translation provider registry, `core.backup`,
  zip install behind `FOLIO_ALLOW_FILE_MODS`, the testing kit, `check-plugins.mjs`, the Plugins screen.
- W11: templates registry and store, the gallery, save as template, import and export, patterns (synced and
  unsynced), the 21 page templates, core patterns, art, the 6 starter sites and the starter import job.
- W12: content languages, translation groups, Add translation (copy and machine), source column, out-of-date
  tracking, URL prefixes, hreflang, switcher, per-language menus and parts, feeds, sitemaps and search per
  language, the Translations screen, export and import.
- W10 also builds `api.privacy`, `api.consent.record`, `api.webhooks`, `api.editor.registerTextAction`,
  `api.admin.registerCommand`, the text action routes and SSE stream (12.15), and bulk actions on the Plugins
  screen.
- WXR import (13.16): W4 the parser, block conversion, the dry run, the job and `runWxrImport` (which fires
  `import.old_paths` and `import.finished`); W5 media download (`importRemote`) under the `api.http.fetch`
  rules; W3 the `folio import-wxr` command and `createUser` for authors; W8 Tools > Import.
- W5 and W9: "Insert from URL" for image blocks, which fetches the file into the media library through
  `importRemote` (the outbound guard of 9.11 refuses private and link-local addresses, also after a redirect, and
  the upload checks of 13.6 apply) and sets `mediaId`; core never stores or renders an outside image address
  (4.5).
- W9 and W5: the Assist menu and suggestion popover on the text action registry (12.15).
- W6 and W14: `e2e/a11y/themes.spec.ts` once the child themes are final.

Acceptance:
- A test plugin in `packages/plugin-api/test/fixtures/` registers a block, a resource with a table migration, an
  admin page of each view kind, a widget, a public route, a task and a translation provider, and the e2e suite
  drives all of them.
- A plugin that throws in `activate`, one that blocks the event loop at start (crash marker), and one with a
  migration touching `posts` are each reported and disabled without taking the site down.
- Each of the 21 page templates creates a page that renders on all five themes with plugins off (fallbacks used)
  and with the recommended plugins on (`e2e/templates/all-templates.spec.ts`).
- Each starter imports on a blank site and on a site with content, without changing existing rows (row counts
  and checksums before and after).
- A page translated into Swedish with the fake DeepL server keeps its block ids, shows out-of-date after a text
  edit of the English page, and the switcher, hreflang, `/sv/feed/` and `/sitemap-sv.xml` are right.
- `tools/import-wxr.spec.ts` imports the Gutenberg fixture after a dry run; `editor/assist.spec.ts` streams a
  suggestion from the `echo-assist` fixture plugin and Replace undoes in one step; `e2e/a11y/themes.spec.ts`
  passes for all five themes.

### 18.7 P4 The 23 bundled plugins

Built in five groups so agents do not wait on each other; each plugin is one pull request with its tests, e2e
spec, five language files, screenshots and its section of `docs/plugins.md` checked against the code.

| Group | Plugins | Why this order |
|---|---|---|
| A | `backup`, `smtp`, `security`, `activity-log` | the install wizard turns on backup; password reset mail and two-factor login build on smtp and security; activity-log audits the same auth events, so it is tested with them |
| B | `seo`, `forms`, `antispam`, `cache` | most-used slots; forms and antispam test the spam service together |
| C | `analytics`, `cookie-consent`, `code-snippets`, `redirects`, `maintenance` | middleware and consent interplay, tested as a set; the WXR old permalinks handoff to redirects (`import.old_paths`) is tested here |
| D | `extra-blocks`, `tables`, `toc`, `share`, `custom-fields`, `content-types` | block and content plugins; templates use extra-blocks |
| E | `image-optimizer`, `newsletter`, `machine-translate`, `ai-assistant` | outside services and media variants; ai-assistant needs the P3 text actions |

Acceptance per plugin: `check-plugins.mjs` clean; activate, use the main flow, deactivate (content stays, unknown
blocks show placeholders), reactivate, purge (all `p_<id>_` objects gone); with the cache plugin on, the
plugin's public output still updates after a change. Plugins that hold personal data register their privacy
exporter and eraser, and `tools/privacy.spec.ts` finds their data in an export. A plugin with public output adds
its blocks, banner or form states to the "plugins on" page of `e2e/a11y/themes.spec.ts`, and that pass stays at
zero serious and zero critical violations (16.3). Acceptance for the group: all 23 active at once on a Pi 4
serve an uncached page in under 300 ms and keep the server's RSS under 300 MB with the demo content.

### 18.8 P5 Release

- Every screenshot in 17.2 made and referenced; `folio/README.md` in the AGENTS shape (Screenshots, Features,
  Install, Use, How it is built, Troubleshooting, Notes); `docs/plugins.md`, `docs/templates.md` final;
  `CHANGELOG.md` complete.
- `publish` job on; the multi-arch image on GHCR; `smoke-upgrade.sh` passes against the previous `main` image.
- `installers/linux/setup.sh folio`, its checks, the root README row; the update helper in
  `installers/linux/folio-update/` and its install step (15.8), with `installers/tests/folio_update_test.py` green.
- The README sections for HTTPS behind a reverse proxy (15.3) and for updates with and without the helper.
- Accessibility specs green: `e2e/a11y/themes.spec.ts`, `admin.spec.ts` and `keyboard.spec.ts` (16.3).
- Security review against 14.10 and a manual pass over 14.1 to 14.9; dependency audit (`npm audit --omit=dev`)
  with no high findings unaddressed.
- A manual run on a real Raspberry Pi 4 (4 GB, 64-bit Raspberry Pi OS): install with the installer, wizard,
  starter import, 23 plugins on, upload a 12 MP photo, publish, upgrade with `docker compose pull`, then a real
  update from Settings > Updates through the helper (backup, pull, health check, state `done`). Results go into
  the pull request description; the rollback path is covered by `folio_update_test.py`.

Acceptance: all of the above, and `main` installs from scratch on a clean Debian 13 machine and on the Pi with
the one-line command.

## 19. Risks

| Risk | Effect | What the plan does about it |
|---|---|---|
| Native modules on arm64 (better-sqlite3, sharp) | the image does not build or crashes on a Pi | glibc prebuilds only, no compiler in the image, native `ubuntu-24.04-arm` runners build and smoke-test every change (D30) |
| Stored XSS through blocks, plugins or templates | administrator takeover on a shared origin | `SafeHtml` brand, autoescape, `\| safe` banned, sanitize on save and render, `unfiltered_html` for administrators only, CSP with hashes, iframe previews without scripts, XSS fixtures in CI (4.8, 14) |
| Data loss on upgrade | a family site gone | pre-migration snapshots, refusal to run on a newer schema, `smoke-upgrade.sh`, staging compose, the backup plugin on by default |
| dnd-kit fighting ProseMirror | drags start on text selection, text dropped across blocks, lost focus | handles are the only activators, ProseMirror's drag and drop off, one live TipTap editor, Firefox in e2e (12.7) |
| Editor speed on long pages | typing lag on a 250-block page | normalized store, selector subscriptions, static rich text outside the live field, no sortable shuffling, a perf test with a budget (12.1) |
| Scope: 23 plugins, 5 themes, 21 templates, 6 starters, 5 languages, the 16 second addendum items | v1 never ends | phases with acceptance checks, plugins in independent groups, a hard "Later" list (2, 20), contracts frozen after P0 |
| Contract drift between parallel agents | blocks, hooks or tables differ from what docs say | contracts as code in P0, `FilterMap`/`ActionMap` types, `check-plugins.mjs`, `i18n:check`, docs updated in the same pull request |
| Fresh-install takeover | the first visitor owns the site | setup code from the log and a 600 file, throttled, wizard closed once a user exists (13.2) |
| `main` not installable for a while | the one-line install breaks | green CI before merge, `smoke-image.sh` on both architectures, the build fallback in the installer |
| Node 22 end of life on 2027-04-30 | security fixes stop | site health shows the date; moving to Node 24 is a roadmap item to start in early 2027 (the image change is one line plus a test run) |
| SD card wear on a Pi | a dead card | WAL, `synchronous NORMAL`, no log files under `/data`, autosave every 30 s at most, `last_seen_at` written once a minute, a cache plugin whose disk tier can be switched off |
| Plugin trust | a bad installed plugin can do anything | stated plainly in the README and the Plugins screen, zip install off by default, crash marker and safe mode for recovery (9.1) |
| Template, pattern and part confusion | users pick the wrong tool | one names table (10.1) used in every label and doc; templates are copied once, patterns inserted, parts shared |
| Block id drift across translations | the source column and out-of-date tracking lose blocks | translations copy ids, `cloneWithNewIds` only for duplicates and unsynced patterns, tests for both (11.6) |
| GHCR package visibility | pulls fail on a fresh machine | the installer falls back to a local build; README Troubleshooting says how to make the package public |
| Machine translation sends text out | a privacy surprise | a click per use, the settings page names the service, LibreTranslate on the LAN as an option (11.12) |
| The AI assistant sends text to Anthropic and costs money | a surprise bill, or post drafts leaving the site unnoticed | the plugin is off by default and does nothing without a key; a per-user rate limit (20 a minute) and a monthly token counter on its settings page; only roles given `use_ai_assistant` can run its actions; each run is one click on chosen text, and the output is a suggestion the author must accept; the key never reaches the browser or the logs (12.15, 14.9) |
| The update helper runs as root on the host | a bad request file or a failed update takes the site down | the helper accepts only `{id, target: 'main'}`, takes a backup first, checks `/healthz` for the new version and rolls back on failure; the container can only write the request file, never run commands on the host; tests cover the rollback (14.11, 15.8) |
| Imported WordPress content | unsafe HTML, huge files or requests to the LAN from a WXR file | no DTD or entity expansion, `core/html` sanitized with the `post` policy, media fetched under the `api.http.fetch` rules and upload checks, a size limit and a dry run first (13.16, 14.7) |
| Translations rot as English changes | Swedish screens show stale text | `i18n:check` in CI, "Changed in English" filter, every shipped key in all five files |

## 20. Roadmap (not in v1)

In rough order of value. None of these may start in a v1 pull request; v1 code must not make them harder.

1. Node 24 base image (before Node 22's end of life on 2027-04-30).
2. WXR export to WordPress, and importing a Folio site export zip into another site (D26; WXR import and the
   export zip are v1, 13.16).
3. Block locking in templates, overrides inside synced patterns, columns inside columns.
4. Single and archive layouts built from blocks (full site editing for every template, not only parts).
5. Translated archive bases (`/sv/kategori/`), a domain per language, translation memory, per-language editor
   permissions, PO and XLIFF import and export, an RTL admin.
6. Text color marks and footnotes in rich text.
7. Media folders, video poster frames, transcoding.
8. Real-time co-editing (Yjs over WebSocket on the same store patches); v1 has the courtesy lock (12.10).
9. Out-of-process plugins with a narrower API, signed plugin updates, a plugin and theme directory.
10. Custom roles and a role editor.
11. Atom feeds, post formats.
12. Multisite, a shop, memberships and paywalls, newsletters with campaigns (the newsletter plugin stays
    signup-only in v1).
13. Grandchild themes and theme JSON style variations.
