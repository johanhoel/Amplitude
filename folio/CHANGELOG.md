# Changelog

## Unreleased

- Scaffold (phase 0): the npm workspace with the shared, plugin-api, server and admin packages, TypeScript
  project references, ESLint, vitest, the Dockerfile, the production and staging compose files, the repo checks
  in `scripts/`, the CI workflow, and a stub for every shared module, API module, core block and admin screen.
- Admin side menu help: every entry and sub-entry has a bubble with one sentence on what its screen is for
  (`shell.menu_help.*` keys, `AdminMenuItem.description`). Hover shows it after 400 ms, keyboard focus at once;
  under 600 px only keyboard focus shows it. New screenshot `docs/screenshots/menu-help.jpg`. `Tooltip` has a
  `showOnHover` option, and a click that focuses its control no longer skips the hover delay.
- Blocks and the first page (phase 1, server side): the document schema, rich text, render and registry in
  `@folio/shared`; the 31 core blocks with golden HTML and `blocks.css`; the posts API with the save pipeline,
  revisions, autosave, slugs, search and preview tokens; the upload pipeline with image sizes and `srcset`; the
  site router with permalinks, the template hierarchy, nunjucks, the `base` theme and its theme tokens CSS.
  Uploads are served from `/uploads`, and the markup of the HTML block goes through the server sanitizer.
- Embeds load on click: a YouTube, Vimeo or map embed renders as a placeholder with a "Load" button, and
  `/_folio/embed.js` swaps in the frame. No request reaches the provider before the click.
- `FOLIO_DEMO=1` seeds "Birch & Brook" with an account per role, generated pictures, a menu PDF, a sound, four
  pages and five posts. `folio demo` adds the same media, pages and posts to a site that is already installed,
  by its first administrator, once; the install wizard's "Load demo posts" does the same.
- An Ogg file with a Theora or VP8 stream is stored as video (`.ogv`, `video/ogg`); before, every Ogg file was
  stored as audio.
- New hourly task `core.tmp_cleanup` deletes files and folders in `/data/tmp/` older than 24 hours.
- A block's own attribute may reuse a style attribute name (`width` on `core/site-logo`) when the block does not
  support that style attribute and its schema refuses the style values; `checkBlockDef` checks it.
- Security fixes in the phase 1 server side:
  - `GET /api/v1/posts?search=` no longer finds a password-protected post for a reader who may not edit it, so
    its hidden excerpt cannot be probed word by word. The site search already left such posts out.
  - `response.page_sent` reports a page as `cacheable` only when no user is signed in and the request has no
    `folio_sid` or `__Host-folio_sid` cookie. It looked for a cookie name the server never sets.
  - `/preview/<token>` pages send `Referrer-Policy: no-referrer`. The `referrer` of `request.finished` and
    `site.not_found` keeps only the origin and the path, with tokens replaced by `:token`.
  - A preview link stops working when its post is trashed or when the user who made it may no longer edit it.
  - The `usage` of a media item, and the 409 of its delete, leave out the titles of posts the caller may not read.
  - Canonical and hreflang links come from `site_url` only, never from the request's `Host` header.
- Base theme spacing: paragraphs, headings, figures and quotes in a flow keep the gap `blocks.css` puts between
  blocks. `content.css` reset their margins with a stronger selector, so the intro on Visit us touched the map
  placeholder and the pull quote on Home touched the section above it. A heading now sits 1 rem above the block
  it introduces, a full-width band gets 2.5 rem from its neighbors, and the cover image fills its cover on a phone.
- The demo Home page has its one `h1`: the full-width layout prints no page title, so the cover heading is now
  level 1. A test checks one `h1` on every demo page and post.
- American spelling in the admin, the base theme, `README.md` and `THIRD_PARTY.md`: "color", "centered", "canceled",
  "license".
- New screenshots `docs/screenshots/theme-base.jpg`, `site-embed-placeholder.jpg` and `site-mobile.jpg`, made by
  `npm run screenshots` (`e2e/screenshots/site.spec.ts`).
- The wizard's "Load demo posts" makes the demo Home the front page and Journal the posts page, as `FOLIO_DEMO=1`
  does. Before, the front page listed posts and nothing on the site linked to the four demo pages. `folio demo` on
  an existing site still leaves both settings alone and prints the addresses. Home links to the journal, Journal
  lists the posts where it is a plain page, and the Visit us page no longer links to `/feed/`, which answers 404
  until feeds arrive in phase 2. Visit us uses `h2` under its `h1` instead of jumping to `h3`. Tests follow every
  link from `/` on the seeded and on the wizard-installed demo, and check heading levels on every page.
- The Home cover has an overlay of 60 instead of 45, and its heading and text are centered over the centered
  buttons. White text over the pale birch trunks was at 3.4:1; it is now at 5.7:1 or more, measured in Chromium
  by a test.
- Base theme on a phone: the site title, a page title, the text, the cards and the footer start at one edge,
  24 px in. The header and footer sections had 24 px of padding on top of the 24 px block gutter, and page titles
  and cards had 16 px. A stacked column with nothing in it no longer leaves a gap in the footer, and the footer
  stays at the bottom of the window on a short page.
- Base theme buttons fade only into hover and focus. On the button itself the fade also ran at page load, so the
  white label of an outline button on a cover showed the browser's link blue for a moment. Reduced motion now turns
  the fade off; its rule lost to the button's stronger selector.
- The `folio` command and the server mask group and other write bits (umask 022) before they write to `/data`.
  `docker exec` can start a command with umask 0000, and `folio demo` then made world-writable upload folders.
- Social links keep the flow gap above them and stay centered in the content column. `blocks.css` set all four
  of their margins to 0, so on Visit us the list touched the paragraph above it.
- The login, reset and invite screens sit in a `main` landmark.
- `scripts/proxmox-lxc.sh`: `folio-test demo` adds the demo content and `folio-test cli <command>` runs any `folio`
  command in the container. On an installed site `folio-test up` prints the admin address instead of the wizard
  address and a missing setup code.
- The wizard's demo help text says that Home becomes the front page, and no longer tells you to delete the demo
  content.
- Updated screenshots `docs/screenshots/theme-base.jpg` and `site-mobile.jpg` for the cover, the edges and the
  footer.
