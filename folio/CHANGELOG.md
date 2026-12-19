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
  does. Before, the front page listed posts and nothing on the site linked to the four demo pages. `folio demo`
  does the same through the same code, but only on a site that has no front page or posts page of its own yet;
  otherwise it leaves both settings alone and says so. A second run adds and changes nothing. Home links to the
  journal, Journal lists the posts where it is a plain page, and the Visit us page no longer links to `/feed/`,
  which answers 404 until feeds arrive in phase 2. Visit us uses `h2` under its `h1` instead of jumping to `h3`.
  Tests follow every link from `/` on the seeded and on the wizard-installed demo, and check heading levels on
  every page.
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
- Admin dashboard (phase 1): a welcome line with the site title; Write a post, Add a page, Upload media and View
  site; counts of published posts and pages, drafts and media items; and your five most recent drafts with edit
  links. Each part shows only with its capability, and a count of 0 links to the next step. New screenshot
  `docs/screenshots/dashboard.jpg`. `GET /api/v1/posts?counts=1` is now in PLAN.md 7.4.
- The block editor asks for no token list, block preview or user list while the server answers those routes
  with 501, so the browser logs no failed requests. `GET /api/v1/editor/context` tells it which with
  `features: {tokens, blockRender, users}`, all three false in phase 1. A block without an edit module says it
  shows on the site, and the author field says another author can be chosen once the Users screen arrives.
- A file dragged onto an empty image, gallery, video, audio or file block uploads into that block instead of
  adding a new one. An image dragged in from the media library keeps its alt text.
- The save conflict dialog can compare your version with theirs, and "Load theirs" keeps your version in the
  browser until you save.
- Choosing an item in the media picker no longer clears the block selection, so the image block stays selected
  with its settings open.
- List view: a row's line is the treeitem, and the rows of its children sit in a group it owns. A container row
  held the rows of its children, so its name left out most of the text inside it (WCAG 2.5.3, Label in Name).
- Keyboard drag: an arrow pressed right after Space lifts a block is no longer lost on a busy page, and holding
  Space down no longer drops the block it lifted.
- Images come from the media library only. Saving an image block with an outside address (`externalUrl`) answers
  422 with the path of the block, and one saved before renders nothing. The HTML block keeps an `<img>` only when
  its `src` is a path on the site, such as `/uploads/...`, and the site's `img-src` is `'self' data:` instead of
  allowing any `https:` host, so a reader's browser loads no image from another site. Inserting an image from an
  address, copied into the library first, is planned for phase 3.
- The base theme footer on a desktop leaves out a column whose blocks all render nothing, such as an empty menu,
  and the one column left takes the full width. Before, with no footer or social menu, two empty columns kept
  half the row.
- The server keeps an idle connection open for 65 s instead of Node's 5 s (`keepAliveTimeout`, `headersTimeout`
  66 s), so a proxy or client that reuses a connection no longer gets a reset on a save.
- Undoing an inserted block moves focus to the block before it, else the one after it, else its parent, else the
  page's "Start writing or add a block" button. Before, focus fell to the page body. Ctrl+Z, Ctrl+Shift+Z and
  Ctrl+Y now also work with focus on the page body or the canvas background, but not in a dialog, the document
  panel or another text field.
- Text typed right after a link is plain text; it no longer becomes part of the link.
- The block toolbar's Tab stop is directly before the selected block: Shift+Tab from the block goes to the toolbar,
  and Tab from the toolbar goes back to the block. Before, the toolbar came after the last block on the page.
  Alt+F10 still moves focus into it.
- The restore prompt offers a local copy whenever its content differs from the post as it opened, whatever the
  times say. Before, the copy that "Load theirs" keeps was deleted unseen as soon as an autosave of later typing
  reached the server, because that autosave was newer. A copy with the same content as the post is still never
  offered.
- The Revisions screen, the restore prompt and the conflict dialog compare documents with `diffDocs` from
  `@folio/shared/schema`, so all three show the same added, removed, moved and changed blocks, with word diffs by
  jsdiff.
- American spelling in the editor, the media upload messages and the docs: "Move canceled.", "The upload of
  {name} was canceled.", "color overlay". The keys `media.upload.cancelled` and `shell.repeater.cancelled` are
  now `media.upload.canceled` and `shell.repeater.canceled`.
- Admin and editor screenshots, made by `npm run screenshots` from the new `e2e/screenshots/admin.spec.ts`: new
  `install-setup-code.jpg`, `login.jpg`, `admin-dark.jpg`, `posts-list.jpg`, `media-library.jpg`,
  `media-details.jpg`, `media-picker.jpg`, `media-alt-warning.jpg`, `editor.jpg`, `editor-drag-drop.jpg`,
  `editor-nested-layout.jpg`, `editor-rich-text.jpg`, `editor-slash-menu.jpg`, `editor-mobile-preview.jpg`,
  `editor-revisions.jpg`, `editor-keyboard-move.jpg` and `editor-dark.jpg`. `dashboard.jpg` and `menu-help.jpg`
  had no spec; the same file now makes them, from the demo site. A shot fails on an uncaught exception or a
  console error. The README shows them all, and PLAN.md 17.2 has a `media-picker.jpg` row.
- `npm run screenshots` writes the same files on every run. The screenshots project starts the demo server's
  clock at 2026-12-01 10:00 UTC (the worker option `serverClock`, `e2e-server.mjs --clock`, `e2e/server-clock.mjs`),
  so the editor's "Saved" time, revision times and post dates no longer change with the day of the run. Chromium
  runs with `--disable-partial-raster`, which keeps rounded corners from coming out one shade apart, and a shot
  waits two frames after its images decode. `e2e/site/demo-clock.spec.ts` checks the clock in the e2e job. Every
  screenshot was made again on that clock.
- `folio demo --front-page` makes the demo Home the front page and Journal the posts page even when the site has
  a choice of its own, such as a test site where an older `folio demo` left the list of posts. When the demo is
  there already it adds nothing and uses the published `home` and `journal` pages; when either is gone it changes
  nothing and exits 1. It prints both settings before and after. A plain `folio demo` that keeps the owner's front
  page now names the flag, and `folio-test demo` in `scripts/proxmox-lxc.sh` passes it on.
- Saving an image block with an outside address answers 422 with its own message,
  `content.validation.external_image_not_allowed`, instead of the generic "This value is not allowed."
- sharp 0.35.6 (was 0.34.5): libvips 8.18.8, with the fixes for CVE-2026-33327, CVE-2026-33328, CVE-2026-35590 and
  CVE-2026-35591 and the libheif and librsvg advisories. JPEG, PNG, WebP and GIF output of the demo art and the
  upload sizes is the same byte for byte; AVIF uploads come out larger (10 KB instead of 8 KB for a 768 px test
  image), since 0.35 tunes AVIF quality with SSIMULACRA2. The image is 101.4 MB above its base instead of 88.0 MB;
  8.6 MB of that is sharp's WebAssembly fallback, which npm installs and Linux never loads.
- vitest and @vitest/coverage-v8 5.1.2 (were 3.2.7). The tinypool, @vitest/mocker, test-exclude, glob and
  minimatch advisories are gone, and `npm audit` reports none. Every project runs the same tests as before. The
  coverage report lists only `.ts` and `.tsx` files under `src/`: without `coverage.extensions`, which vitest 4
  removed, it also listed the CSS modules.
- American spelling in the server, `@folio/shared`, the base theme CSS and their tests: "color", "center",
  "license", "recognize", "neighbor", "labeled", "harbor". The plugin container layout `stack-labelled` is now
  `stack-labeled`, and the child theme in the theme loader test is `quayside`, since `harbor` is the id of a
  bundled theme from phase 2.
- The image inspector has no "Image address" field. An image block saved with an outside address before images
  came from the library only shows "This image is from another site. Choose one from the media library." on the
  canvas, with Replace, which opens the media picker and clears the address, and Remove.
- In the dark scheme the editor canvas and the title above it keep the theme's page and text colors
  (`color-scheme: light`), as PLAN.md 13.17 asks. Before, the canvas took the admin's dark background.
- The editor's Tablet and Mobile previews are 820 px and 390 px wide (were 768 px and 375 px).
- The link popover says "Searching" until the results for what you typed arrive. Before, it showed "Nothing
  found." while it waited.
- With reduced motion on, the admin turns transitions off instead of making them 0.01 ms long. Every style change
  ran as a transition that drew one frame at the old value, so for a frame after you selected a block its toolbar
  stood at the edge of the canvas, and a click or a screenshot taken then missed it.
- Typed `tel:` and `folio:` addresses become links, as web addresses do. TipTap registered both schemes with
  linkify only after each field opened, so text typed first made linkify warn and leave them out, and it
  required `//` after the colon, so they never matched. The rich text fields now register them once when they
  load.
- Updated screenshots `docs/screenshots/editor-dark.jpg` (the light canvas) and `editor-mobile-preview.jpg` (the
  390 px preview). `editor-nested-layout.jpg`, `editor-rich-text.jpg`, `editor-slash-menu.jpg` and
  `media-alt-warning.jpg` were made again; they differ from the old files by a few shades of antialiasing, not in
  content.
- Typing in the media details dialog stays in the field you type in. The dialog moved focus to its first field or
  link on every render, so after the first key the rest of a word went into another field, such as a caption
  typed into the alt text. `useLayer` now returns the same object while the layer state is unchanged.
- `GET /api/v1/posts?search=` matches the text and excerpt of a draft, pending, scheduled or trashed post only
  for a user who may edit it; for anyone else it matches only the title. Before, a contributor could find the
  words of an editor's draft by searching for prefixes.
- `GET /api/v1/theme` gives the palette, font size and font family names in the admin language ("Background",
  "Small", "System sans") instead of their keys.
- In a text field, a bold or italic change, a paste and a link or token inserted by a command are undo steps of
  their own. Before, one undo took back the typing before them as well.
- The canvas and the title field take the post's language and text direction, so a page in a right-to-left
  language such as Arabic is written right to left.
- Once the whole file is sent, an upload shows "Processing on the server" without a Cancel button. Cancel at
  that point said canceled while the server still made the media item, which the library then did not show.
- Each editor loads its media items again, so an item trashed or changed in the Media screen since the last
  editor opened shows as it is now, not from the old copy.
- The Posts, Pages and Media lists go back to the last page when the page in the address is past it, for
  example after the last item on it went to the trash. The media library no longer says it is empty then.
- The publish panel shows a saved password-protected post as password protected instead of public.
- "Load theirs" in the conflict dialog also takes their link, saved slug and password state, so the document
  panel matches the post it loaded.
- Moving a media item to the trash from its details dialog no longer asks the server for that item again, which
  answered 404 and logged a console error.
- The Social links inspector names its entries "Service 1", "Service 2" and so on from a translated key. It used
  the plain word "service", which logged a missing-key warning and showed "service 1".
- A plain `folio demo` on a site that has the demo already and keeps a front page of its own also says how to
  use Home and Journal instead (`folio demo --front-page`).
- The install wizard lists UTC as a time zone also when Node's `Intl.supportedValuesOf('timeZone')` leaves it
  out, as Node 22.23 does, so the default is in the list.
- After a revision is restored, focus is on the title field instead of the page body.
- With reduced motion on, the loading spinner stands still and other endless animations run once. Before, the
  spinner went round about 1,700 times a frame and stopped at any angle.
- The Pages list marks the page that is the front page with a "Front page" label. `GET /api/v1/posts?type=page`
  gives `frontPageGroup`, the translation group of that page, or null when the front page lists the posts.
  `docs/screenshots/menu-help.jpg`, which shows the Pages list, was made again and has the label on Home.
- The document panel of a page has "Parent page", a search for another page of the same type and language (never
  the page itself or one below it), and "Order". Both were saved but could not be changed in the editor.
- After the slash menu or the inserter adds an Image, Gallery, Video, Audio, File or Embed block, the new block
  has focus; before, focus fell to the page body. A new Buttons block puts the caret in its first button's label,
  so you can type the text right away.
- A block named by a refused save (422) has `data-invalid="true"` next to its red outline, and
  `e2e/editor/save-errors.spec.ts` checks the outline, the focus and the "Go to" button of the error list.
- `linkifyjs` is a dependency of `@folio/admin` (`^4.3.3`); the rich text fields import it, and it was only
  there as a dependency of TipTap's link extension. `engines.node` is `>=22.12 <23`, which vitest 5 and Vite
  need. Only `StaticInline.tsx` may use `dangerouslySetInnerHTML`; the six site block files on the ESLint
  allowlist no longer use it.
- The editor no longer grows taller than the window when a block is selected. The inspector's hidden radio
  buttons and switches were placed outside its scrolling, so at 1280 by 720 with a section selected the page was
  296 px taller than the window. A scroll wheel then moved the whole editor, top bar and all, and a drag near the
  bottom of the window scrolled the page under the pointer. `e2e/editor/page-height.spec.ts` checks it.
- `@playwright/test` is 1.66.1 (Chromium 161, Firefox 162). With 1.63.0, Playwright's Firefox sometimes lost the
  message that a navigation had committed when the page was sent with `Cross-Origin-Opener-Policy: same-origin`,
  so `page.goto` timed out on admin pages such as the editor. Playwright fixed it in 1.64.
- A drag on a long page no longer renders every block. Each block's `useDraggable` and each container's
  `useDroppable` run in a small component of their own, and so does each list view row's draggable. A block
  renders again only when its own state changes. The pointer and touch sensor options are constants, so a drag
  start no longer gives every block new listeners. A new selection renders only the blocks whose tab stop
  changes. On the 250 blocks of `e2e/editor/perf.spec.ts`, the slowest pointer move took 63 to 69 ms in Chromium
  and 121 to 123 ms in Firefox; it now takes 42 to 44 ms and 49 to 53 ms. In full runs with 4 workers, Firefox
  took 177 to 255 ms (over the 200 ms budget in 2 of 3 runs) and now takes 49 to 79 ms. Two tests in
  `packages/admin/test/editor` count the renders: one drags a block among 250, and one lifts a list view row.
