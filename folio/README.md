# Folio

A self-hosted CMS for people who know WordPress, running as one Docker container on a PC or a Raspberry Pi.

Folio has posts and pages written in a block editor with inline rich text and drag and drop, five themes, 23
bundled plugins, 21 page templates, 6 starter sites, an admin in five languages and content in as many languages
as you add. It runs on amd64 and 64-bit Raspberry Pi OS, keeps everything in one SQLite database and an uploads
folder, and makes no outside requests unless you turn something on.

Folio is being built in phases, and [docs/PLAN.md](docs/PLAN.md) says what each phase delivers. Phase 0 (install,
login and the admin shell) is done. From phase 1, the public site works: the base theme, all 31 content blocks,
uploads, the content API and demo content. The block editor and the Posts, Pages and Media screens come next.

## Screenshots

| | |
|---|---|
| ![Base theme](docs/screenshots/theme-base.jpg)<br>**Base theme**: the demo home page with a cover, a section of columns, a pull quote and the latest posts | ![Click-to-load embed](docs/screenshots/site-embed-placeholder.jpg)<br>**Click-to-load embeds**: a YouTube video waits behind a placeholder, and nothing reaches YouTube before you press Load video |
| <img src="docs/screenshots/site-mobile.jpg" alt="The home page on a phone" width="300"><br>**Phone**: the same home page 390 px wide | ![Menu help](docs/screenshots/menu-help.jpg)<br>**Menu help**: rest the pointer on a side menu entry, or tab to it, to see what its screen is for |

The other screens arrive in phases 1 to 3, and their screenshots go in `docs/screenshots/` as each one lands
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

What you need: Docker with compose 2.24 or newer. For development, Node 22.

Not ready yet: the container builds and starts, but there is no site in it to use. The one-line installer
(`installers/linux/setup.sh folio`) arrives in phase 5; until then the commands below start Folio by hand.

```bash
cd folio
cp .env.example .env
docker compose up -d
```

The site listens on port 8070. Staging, with demo content, runs on port 8071:

```bash
docker compose -f docker-compose.staging.yml up -d
```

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
tick "Load demo posts" in the install wizard), then open the site. The admin screens are still being built; see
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
  plugins/              the 23 bundled plugins
  themes/               base, journal, studio, harbor, fjord
  templates/            page templates, patterns, starter sites
  locales/              UI strings in en, sv, nb, da, fi
  scripts/              build, dev and the checks npm run check runs
  docker/               the folio CLI wrapper
  docs/                 PLAN.md, plugins.md, templates.md
```

CI (`.github/workflows/folio.yml`) builds, typechecks, lints, runs the checks and unit tests, then builds the
image on amd64 and on a native arm64 runner and smoke-tests it.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `npm ci` fails while installing better-sqlite3 or sharp | A prebuilt binary is missing for your Node version or platform. Use Node 22 (`.nvmrc`). In the image, pin the previous version of the package; the image has no compiler on purpose. |
| `docker compose up` says the port is in use | Set `FOLIO_HTTP_PORT` in `.env` to a free port. |
| `npm run check` fails in check-docs | The README, changelog or a doc has a banned word or an em dash. The rules are in the repository's `AGENTS.md`. |

## Notes

- Privacy: Folio makes no outside requests on its own. The daily update check (on by default, off on Settings >
  Updates) fetches `folio/package.json` from GitHub; embeds load only after a visitor clicks them; plugins that
  talk to outside services do nothing until you add their settings.
- Folio ships original code, names and designs. It cannot run WordPress plugins or themes.
- Licenses: the files Folio ships from other projects, such as the common-password list, are listed with their
  licenses in [THIRD_PARTY.md](THIRD_PARTY.md).
- Roadmap: PLAN.md section 20.
