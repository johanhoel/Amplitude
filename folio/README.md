# Folio

A self-hosted CMS for people who know WordPress, running as one Docker container on a PC or a Raspberry Pi.

Version 1 is planned to have posts and pages written in a block editor with inline rich text and drag and drop,
five themes, 23 bundled plugins, 21 page templates, 6 starter sites, an admin in five languages and content in as
many languages as you add. It runs on amd64 and 64-bit Raspberry Pi OS, keeps everything in one SQLite database
and an uploads folder, and makes no outside requests unless you turn something on.

Folio is being built in phases, and [docs/PLAN.md](docs/PLAN.md) says what each phase delivers. Phase 0 (install,
login and the admin shell) is done. From phase 1, the public site works: the base theme, all 31 content blocks,
uploads, the content API and demo content. The block editor and the Posts, Pages and Media screens work too.

## Screenshots

### Public site

| | |
|---|---|
| ![Base theme](docs/screenshots/theme-base.jpg)<br>**Base theme**: the demo home page with a cover, a section of columns, a pull quote and the latest posts | ![Click-to-load embed](docs/screenshots/site-embed-placeholder.jpg)<br>**Click-to-load embeds**: a YouTube video waits behind a placeholder, and nothing reaches YouTube before you press Load video |
| <img src="docs/screenshots/site-mobile.jpg" alt="The home page on a phone" width="300"><br>**Phone**: the same home page 390 px wide | |

### Admin

| | |
|---|---|
| ![Install wizard](docs/screenshots/install-setup-code.jpg)<br>**Install**: the first step asks for the setup code from the server log | ![Login](docs/screenshots/login.jpg)<br>**Login**: the admin login under the site's name |
| ![Dashboard](docs/screenshots/dashboard.jpg)<br>**Dashboard**: quick actions, counts of posts, pages, drafts and media, and your recent drafts | ![Dashboard in the dark scheme](docs/screenshots/admin-dark.jpg)<br>**Dark scheme**: the admin turns dark when the system asks for it |
| ![Menu help](docs/screenshots/menu-help.jpg)<br>**Menu help**: rest the pointer on a side menu entry, or tab to it, to see what its screen is for | ![Posts list](docs/screenshots/posts-list.jpg)<br>**Posts and pages**: status views with counts, search, and sorting by title or date |

### Block editor

| | |
|---|---|
| ![Editor](docs/screenshots/editor.jpg)<br>**Editor**: the demo Home page with a section selected and its settings in the inspector | ![Drag and drop](docs/screenshots/editor-drag-drop.jpg)<br>**Drag and drop**: an Image block on its way from the library into a column; the blue line shows where it lands |
| ![Nested layout](docs/screenshots/editor-nested-layout.jpg)<br>**Nested layout**: a group in a column in a section, selected on the canvas and in the list view | ![Keyboard move](docs/screenshots/editor-keyboard-move.jpg)<br>**Keyboard move**: Space lifts a block and the arrow keys move it. The bar at the bottom shows what a screen reader hears, made visible for this image |
| ![Rich text](docs/screenshots/editor-rich-text.jpg)<br>**Rich text**: bold, italic and links from the block toolbar, with the link popover open | ![Slash menu](docs/screenshots/editor-slash-menu.jpg)<br>**Slash menu**: type / and a few letters in an empty paragraph to pick a block |
| ![Mobile preview](docs/screenshots/editor-mobile-preview.jpg)<br>**Mobile preview**: the canvas at phone width, with the three columns stacked | ![Revisions](docs/screenshots/editor-revisions.jpg)<br>**Revisions**: what a save changed: a moved, a changed and an added paragraph, with the changed words marked |
| ![Editor in the dark scheme](docs/screenshots/editor-dark.jpg)<br>**Dark editor**: the editor when the system asks for the dark scheme | |

### Media

| | |
|---|---|
| ![Media library](docs/screenshots/media-library.jpg)<br>**Media library**: a grid with a type filter and search; drop files anywhere on the screen to upload them | ![Media details](docs/screenshots/media-details.jpg)<br>**Media details**: the file's facts, its alt text, and the posts and pages that use it |
| ![Media picker](docs/screenshots/media-picker.jpg)<br>**Media picker**: choose an image for a block from the library, or upload one | ![Missing alt text](docs/screenshots/media-alt-warning.jpg)<br>**Alt text prompt**: an image without alt text is flagged in the block toolbar and in the inspector |

The other screens arrive in phases 2 and 3, and their screenshots go in `docs/screenshots/` as each one lands
(PLAN.md section 17 lists them).

## Features

Planned for v1 (PLAN.md section 2). The status above says which parts work today.

- Block editor: inline rich text, drag and drop into sections, groups and columns, undo, slash inserter, keyboard
  drag with screen-reader announcements, responsive preview.
- Posts, pages, categories and tags, revisions with a side-by-side word diff, autosave, edit locks, scheduling.
- Five themes (a parent and four children), a Customize screen with live preview, menus, header and footer parts.
- 21 page templates, patterns and 6 starter sites, imported without overwriting anything.
- 23 bundled plugins: SEO, forms, antispam, cache, security, backup, SMTP, analytics, redirects, cookie consent
  and more, all off until you turn them on.
- Admin in English, Swedish, Norwegian, Danish and Finnish; content in any number of languages with linked
  translations, language-prefixed URLs and a language switcher.
- Media library with image sizes, focal points, crop and rotate.
- Comments with moderation, feeds, sitemaps, full-text search.
- WordPress (WXR) import, a site export zip, privacy export and erase by email.
- Application passwords and outgoing webhooks for outside tools.
- One-click updates through a host helper, with a backup first and a rollback on a failed health check.

## Install

What you need: Docker with compose 2.24 or newer. For development, Node 22.12 or a newer 22.x.

An early preview: the container gives you the public site with the base theme, the block editor and the Posts,
Pages and Media screens; the other admin screens come in later phases. The one-line installer
(`installers/linux/setup.sh folio`) arrives in phase 5; until then the commands below start Folio by hand.

```bash
cd folio
cp .env.example .env
docker compose up -d
```

The site listens on port 8070. Staging runs the same image with demo content on port 8071. It needs a password
of at least 10 characters for the demo accounts in `.env.staging`, or the server stops at start and says so in
its log:

```bash
printf 'FOLIO_DEMO_PASSWORD=%s\n' "$(openssl rand -base64 18)" > .env.staging
docker compose -f docker-compose.staging.yml up -d
```

Every demo account logs in with that password: `demo` (administrator), `demo-editor`, `demo-author`,
`demo-contributor` and `demo-subscriber`.

### Behind a reverse proxy

Caddy terminates HTTPS and passes requests to Folio on loopback:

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

`FOLIO_HTTP_PORT=127.0.0.1:8070` publishes the port on loopback only, so the proxy is the only way in. Docker
delivers the proxy's requests from the bridge gateway, which `172.16.0.0/12` covers.

### Development

```bash
cd folio
npm ci
npm run dev     # server on 8070, admin dev server on http://localhost:5173/admin/
```

Before a pull request: `npm run build && npm run typecheck && npm run lint && npm run check && npm test`.

## Use

An early preview. After the install, add the demo pages and posts with `docker compose exec folio folio demo` (or
tick "Load demo posts" in the install wizard), then open the site. `folio demo` keeps a front page you chose
before; `folio demo --front-page` makes the demo Home the front page and Journal the posts page anyway, also on a
site that has the demo already, and adds no second copy. The admin screens are still being built; see
docs/PLAN.md section 18.

## How it is built

One container (`ghcr.io/johanhoel/folio`, built from `Dockerfile`) runs a Node 22 server on port 8070 inside;
compose publishes it on `FOLIO_HTTP_PORT` (8070) and staging on `FOLIO_STAGING_PORT` (8071). Everything Folio
writes lives in the `/data` volume: `folio.sqlite`, `uploads/`, backups, installed themes and plugins. The rest of
the image is read-only.

```
folio/
  packages/shared       @folio/shared: block model, renderer, core blocks, fields, capabilities, i18n
  packages/plugin-api   @folio/plugin-api: types and the testing kit for plugin authors
  packages/server       @folio/server: Express 5, SQLite, the site, the REST API under /api/v1, the CLI
  packages/admin        @folio/admin: the React admin and block editor, served at /admin
  plugins/              the 23 bundled plugins (phase 4; empty until then)
  themes/               base; the journal, studio, harbor and fjord child themes come in phase 2
  templates/            page templates, patterns, starter sites (phase 3; empty until then)
  locales/              UI strings in English; sv, nb, da and fi so far for the blocks and drag and drop
  scripts/              build, dev and the checks npm run check runs
  docker/               the folio CLI wrapper
  docs/                 PLAN.md, plugins.md, templates.md
```

CI (`.github/workflows/folio.yml`) builds, typechecks, lints, runs the checks and unit tests, runs the Playwright
end-to-end specs in Chromium and Firefox, and builds the image on amd64 and on a native arm64 runner and
smoke-tests it.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `npm ci` fails while installing better-sqlite3 or sharp | A prebuilt binary is missing for your Node version or platform. Use Node 22.12 or a newer 22.x (`.nvmrc`). In the image, pin the previous version of the package; the image has no compiler on purpose. |
| `docker compose up` says the port is in use | Set `FOLIO_HTTP_PORT` in `.env` to a free port. |
| `npm run check` fails in check-docs | The README, changelog or a doc has a banned word or an em dash. The rules are in the repository's `AGENTS.md`. |

## Notes

- Privacy: Folio makes no outside requests on its own. Embeds load only after a visitor clicks them. The daily
  update check arrives in phase 2: it will be on by default, off on Settings > Updates, and fetch
  `folio/package.json` from GitHub. Plugins that talk to outside services will do nothing until you add their
  settings.
- Folio ships original code, names and designs. It cannot run WordPress plugins or themes.
- Licenses: the files Folio ships from other projects, such as the common-password list, are listed with their
  licenses in [THIRD_PARTY.md](THIRD_PARTY.md).
- Roadmap: PLAN.md section 20.
