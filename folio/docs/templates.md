# Folio themes, templates and starter sites

This file specifies the five bundled themes, the core patterns, the 21 built-in page templates (20 for the
gallery and a starting privacy policy), the six starter sites, the abstract art they use and the keys of their
text. `docs/PLAN.md` is the contract. Theme files follow its
8.6 and 8.7; templates, patterns and starters follow its part 10; blocks are its core blocks (4.5) and the plugin
blocks specified in `docs/plugins.md`. When a theme or template needs something PLAN.md does not define, PLAN.md
changes first, in the section that owns it. Bare numbers in brackets, such as (10.6), point to PLAN.md; references
to this file say "section", such as section 6.11.

## 1. Conventions

### 1.1 Who writes what

| Folder | Workstream | Section here |
|---|---|---|
| `themes/base/` | W6 | 2, 3 |
| `themes/journal/`, `themes/studio/`, `themes/harbor/`, `themes/fjord/` | W6 | 2, 4 |
| `templates/patterns/` | W11 | 5 |
| `templates/pages/` | W11 | 6 |
| `templates/starters/` | W11 | 7 |
| `templates/art/`, `scripts/gen-art.mjs`, `scripts/check-templates.mjs` | W11 | 8, 10 |
| `locales/templates/`, `locales/site/` | W11, W6 | 9 |
| `e2e/a11y/themes.spec.ts` (the theme and template part of PLAN 16.3) | W14 | 2.5, 10 |

### 1.2 Text

- Files hold no literal text with letters at a translatable path or in a `Marker` field (10.6): every human
  string is a `$t` marker. Literal punctuation, numbers without letters (`09:00`, `120+`) and non-text attributes
  (`href: "#pricing"`, `level`, palette slugs) are fine.
- Quoted text in this file ("Start free") is the English string; text in square brackets is a brief for the
  writer, who writes the English in the same plain style as the rest of Folio, then the sv, nb, da and fi strings.
  Sample copy is about a believable small business or project. No lorem ipsum, no real brands, no real people,
  first names only, `example.com` addresses, the phone number `+00 123 456 789` (no country uses `+00`).
- Keys are listed relative to the file's prefix: `hero.title` in the `about` template is
  `tpl.about.hero.title`. The full scheme is in section 9.

### 1.3 Block outline notation

Outlines in sections 3 to 7 list blocks in document order, children indented. Each line is the block type
(`core/` dropped, plugin types in full), its attributes in shorthand, then the key and the English text or brief.

| Shorthand | Attribute |
|---|---|
| `full`, `wide` | `width` (`core/section` and `core/cover` default to `full`) |
| `inner wide` | `core/section` `innerWidth: 'wide'` |
| `bg <slug>`, `text <slug>` | `color.background`, `color.text` (palette slugs) |
| `pad <y> <x>` | `spacing.padding: [y, x, y, x]` |
| `gap <ref>` | `gap` of `core/group` or `core/columns` |
| `small`, `large`, `x-large`, `xx-large`, `huge` | `fontSize` |
| `center` | `textAlign: 'center'` on text, `justify: 'center'` on buttons and groups, `vAlign: 'center'` on columns |
| `muted` | `color.text: 'muted'` |
| `h1` to `h4` | heading `level` |
| `[2,1]` | `core/columns` `ratios` |
| `stack tablet` | `core/columns` `stackBelow: 'tablet'` (default `mobile`) |
| `grid 3` | `core/group` `layout: 'grid'`, `gridColumns: 3` |
| `row` | `core/group` `layout: 'row'` |
| `fill`, `outline`, `link` | `core/button` `variant` |
| `-> x` | `href` of a button, image or link mark |
| `alt <key>` | `core/image` `alt` set to that key instead of `art.<name>` |
| `decorative` | `core/image` `decorative: true` with `alt: ''` |
| `#name` | `anchor` |
| `art:<name>` | a media attribute set to `{"$media": "art:<name>"}` |
| `page:<key>` | a link set to `{"$link": "page:<key>"}` |
| `+90d 09:00` | `{"$date": {"days": 90, "time": "09:00"}}` |
| `fallback:` | the `$fallback` blocks of the line above (10.6) |
| `xN` | the line, or the indented lines under it, repeated N times with keys numbered `.1` to `.N` |

A word in parentheses at the end of a line, such as `(hero)`, is a comment naming the section. A colon after the
attributes introduces the inline content of a rich-text attribute: quoted literal text, keys, `link -> x` (a link
mark on the text that follows), `bold`, `hardBreak` and `token <name>` (4.2). A button line always sits in a
`core/buttons` block; consecutive buttons share one. Every `core/image` and gallery
item with `art:<name>` sets its `alt` to `{"$t": "art.<name>"}` unless the outline names another key (`alt <key>`)
or says `decorative`, and `decorative` stays false otherwise. Two rules decide which: a portrait placeholder that a
person's name follows as a heading is `decorative` (the name says who it is, as in the extra-blocks team card), and
an image with `linkTo custom` takes the title key of the item it links to as its alt, so the link has a name that
says where it goes (WCAG 2.4.4). A linked image is never `decorative`. `core/cover` has no alt attribute: the art
behind a cover is background, and the cover's text carries the content.

## 2. What every theme shares

### 2.1 Font stacks

No theme ships font files or loads fonts from elsewhere. Every theme uses system stacks from Modern Font Stacks
(modernfontstacks.com, CC0), declared once in `base` and inherited:

| Slug | Name key | Stack |
|---|---|---|
| `system-sans` | `fonts.system-sans` "System sans" | `system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Liberation Sans", Arial, sans-serif` |
| `system-serif` | `fonts.system-serif` "Transitional serif" | `Charter, "Bitstream Charter", "Sitka Text", Cambria, "Noto Serif", "Liberation Serif", Georgia, serif` |
| `mono` | `fonts.mono` "Monospace" | `ui-monospace, "Cascadia Code", "Source Code Pro", Menlo, Consolas, "DejaVu Sans Mono", monospace` |
| `humanist` | `fonts.humanist` "Humanist sans" | `Seravek, "Gill Sans Nova", Ubuntu, Calibri, "DejaVu Sans", source-sans-pro, sans-serif` |
| `geometric` | `fonts.geometric` "Geometric sans" | `Avenir, Montserrat, Corbel, "URW Gothic", source-sans-pro, sans-serif` |
| `industrial` | `fonts.industrial` "Industrial" | `Bahnschrift, "DIN Alternate", "Franklin Gothic Medium", "Nimbus Sans Narrow", sans-serif-condensed, sans-serif` |
| `old-style` | `fonts.old-style` "Old style serif" | `"Iowan Old Style", "Palatino Linotype", "URW Palladio L", P052, serif` |
| `rounded` | `fonts.rounded` "Rounded sans" | `ui-rounded, "Hiragino Maru Gothic ProN", Quicksand, Comfortaa, Manjari, "Arial Rounded MT", Calibri, source-sans-pro, sans-serif` |

The `fontBody` and `fontHeading` settings offer all eight; their values are `var(--fo-font-<slug>)`.

### 2.2 Spacing and font sizes

Spacing (all themes except where section 4 overrides it):

| Ref | Value |
|---|---|
| `xs` | `0.5rem` |
| `s` | `1rem` |
| `m` | `1.5rem` |
| `l` | `2.5rem` |
| `xl` | `clamp(3rem, 2rem + 3vw, 4.5rem)` |
| `2xl` | `clamp(4rem, 2.5rem + 6vw, 7.5rem)` |

Font sizes:

| Slug | Name key | Size | Used for |
|---|---|---|---|
| `small` | `sizes.small` "Small" | `0.875rem` | captions, meta lines, footers |
| `medium` | `sizes.medium` "Medium" | `1.125rem` | lead text in narrow spaces, h4 |
| `large` | `sizes.large` "Large" | `clamp(1.25rem, 1.1rem + 0.6vw, 1.5rem)` | lead paragraphs, h3 |
| `x-large` | `sizes.x-large` "Extra large" | `clamp(1.5rem, 1.2rem + 1.2vw, 2.125rem)` | h2 |
| `xx-large` | `sizes.xx-large` "Very large" | `clamp(2rem, 1.4rem + 2.4vw, 3.25rem)` | h1, big numbers |
| `huge` | `sizes.huge` "Display" | `clamp(2.5rem, 1.5rem + 4.5vw, 5rem)` | hero headings |

`content.css` maps heading levels to sizes when a heading has no `fontSize`: h1 `xx-large`, h2 `x-large`, h3
`large`, h4 `medium`, h5 and h6 the body size in bold. Body text is `var(--fo-body-size)` (setting `bodySize`).

### 2.3 Palettes

Every theme defines the eight required slugs (8.6.2) in this order. Name keys are `palette.<slug>` ("Background",
"Surface", "Text", "Muted text", "Border", "Accent", "Text on accent", "Second accent"). `accent-2` is for
decoration (dividers, highlights, chart bars, icon colour); it is never used for body text.

| Theme | base | surface | contrast | muted | border | accent | accent-contrast | accent-2 |
|---|---|---|---|---|---|---|---|---|
| `base` | `#ffffff` | `#f4f5f7` | `#1c1f24` | `#5b6270` | `#dde1e7` | `#2456d6` | `#ffffff` | `#0f8a6a` |
| `journal` | `#fbf8f3` | `#f1ebe1` | `#221d17` | `#6a6157` | `#e2d9cc` | `#b0412e` | `#ffffff` | `#2f5d62` |
| `studio` | `#ffffff` | `#f2f0ec` | `#111111` | `#555555` | `#e3e1dc` | `#5b3df5` | `#ffffff` | `#ff6a3d` |
| `harbor` | `#ffffff` | `#f3f6f9` | `#13243a` | `#51627a` | `#d9e1ea` | `#0a6e86` | `#ffffff` | `#f2a516` |
| `fjord` | `#fafaf8` | `#eef1f0` | `#1f2a2e` | `#5f6b6e` | `#dde3e1` | `#2f6f73` | `#ffffff` | `#b5654a` |

`contrast` and `muted` on `base` and `surface`, and `accent-contrast` on `accent`, all reach 4.5:1 (WCAG AA for body
text). `border` is for decoration only (dividers, card edges, table lines): at about 1.3:1 on `base` it is too light
for anything a visitor must see to use a control (section 2.5).

A W6 test (`packages/server/test/site/themes.test.ts`) computes these ratios from each merged `theme.json`, and
again with each starter's `themeSettings` colours on top (section 7: `restaurant`, `portfolio`), and fails when:

| Pair | Minimum | Why | Lowest today |
|---|---|---|---|
| `contrast` and `muted` on `base` and `surface` | 4.5 | body and secondary text (1.4.3) | 4.84, fjord `muted` on `surface` |
| `accent` on `base` and `surface` | 4.5 | links in running text are `accent` | 4.55, portfolio's `#c2410c` on studio's `surface` |
| `accent-contrast` on `accent` | 4.5 | button labels, text in `bg accent` sections | 5.18, portfolio |
| `base` and `border` on `contrast` | 4.5 | text and the muted text of dark header, footer and top bar areas (section 2.5) | 11.30, fjord `border` |
| `accent` (focus ring) and `muted` (input border) on `base` and `surface` | 3 | non-text contrast (1.4.11) | 4.55 |

The last row follows from the first two today; it is tested on its own so a change to one rule cannot drop the
other. The embed placeholders of section 2.7 use only these pairs. No palette colour changed with the accessibility
work of section 2.5; any later change reruns this test.

### 2.4 Widths

| Theme | `contentWidth` | `wideWidth` |
|---|---|---|
| `base` | `42rem` | `72rem` |
| `journal` | `40rem` | `68rem` |
| `studio` | `46rem` | `80rem` |
| `harbor` | `44rem` | `74rem` |
| `fjord` | `38rem` | `68rem` |

### 2.5 Accessibility and behaviour

The target is WCAG 2.2 AA (PLAN D59) for `base` and the four children: every view of section 3.3, every layout,
every page template and pattern, with the plugins on and off. Colours are checked in section 2.3, images are in
section 2.6 and embeds in section 2.7; the checks that hold the rest are in section 10.

Structure:

- Every layout starts with a skip link (`site` key `skip_to_content`, "Skip to content") to `#main`, visible on
  focus. It is the first focusable element after anything `site.body_open` adds (the cookie-consent banner comes
  first on purpose, `docs/plugins.md`). `<main id="main" tabindex="-1">`.
- Landmarks: one `main` per page. The `header` part renders as `<header>` and the `footer` part as `<footer>`
  straight under `body` (8.6.6), so they are the banner and content info landmarks; the `sidebar` part is an
  `<aside>`; the `topbar` area is a plain `div` around its menu. The `landing` layout has only `main`. Search forms
  carry `role="search"`, and pagination is a `nav` with its own label (section 3.3).
- `<html lang>` is the page's language (`site.lang`, 11.9), and `main` gets its own `lang` when a post is shown in
  the default language as a fallback (section 3.2).
- Headings: one `h1` per page. The views print it (the post or page title, the archive title, the search heading,
  a visually hidden site title on a front page that lists posts), except in the `full-width`, `landing` and
  `canvas` layouts, where the page's template holds its own `h1`. Below it no level is skipped going down: content
  starts at `h2`; post card titles are `h2` in a list straight under the `h1` and `h3` under a section's `h2`;
  comments, the sidebar's heading and the password form's title are `h2`. Templates, patterns and starters follow
  the rules of sections 5, 6 and 7, which `check-templates.mjs` enforces.

Focus and targets:

- Focus outline on `:focus-visible`: `outline: 2px solid var(--fo-focus, var(--fo-color-accent)); outline-offset:
  2px`, never removed. `accent` reaches 3:1 against `base` and `surface` in every palette (section 2.3). Where the
  background is something else, the ring takes the text colour of the area: `--fo-focus: currentColor` on
  `.fo-cover`, on blocks that set both a background and a text colour (`fo-has-bg fo-has-text`, 4.3), and in the
  header, footer and top bar when their background setting is `contrast` or `accent`. The text colour of those
  areas reaches 4.5:1 on their background, so the ring reaches 3:1 there too.
- Focus is never hidden behind a sticky header (2.4.11). With `headerSticky`, `site.css` gives the header a known
  block size, `--fo-header-height` (base: `4.5rem` for the `left` and `split` layouts, `8rem` for `centered`; the
  logo in a sticky header is at most `2.5rem` tall), and sets `scroll-padding-top: calc(var(--fo-header-height) +
  var(--fo-space-s))` on `html`. A child whose header part is taller sets its own value (journal: `14rem`). The
  a11y spec (section 10) measures the header against it.
- Targets are at least 24 by 24 CSS pixels (2.5.8): navigation links, pagination links, tag links, the comment
  reply link, language switcher links, social links and the menu toggle. They are `inline-flex` with
  `min-block-size: 24px`, `min-inline-size: 24px` and padding; pagination numbers are `2.5rem` squares. Links inside
  running text fall under the inline exception of 2.5.8 and keep the line height.

Menus and the language switcher:

- No theme ships JavaScript (`scripts` is absent). The mobile menu is core's `<details class="fo-nav-toggle">`
  (4.5), and its `summary` is the menu toggle. Browsers expose a `summary` as a button with an expanded or
  collapsed state, which is the state `aria-expanded` reports, so the toggle is right without a script; ARIA in
  HTML does not allow `aria-expanded` on a `summary`, so nothing adds it. The toggle's name is its visible text,
  "Menu" (`site` key `nav.toggle`), shown next to the icon the theme draws in CSS. The theme hides the default
  marker with `list-style: none` and never hides the text.
- The switcher's links carry `hreflang` and `lang` (11.9), so a screen reader reads each language's name in that
  language. With `label: 'code'` (fjord's header, the top bars of journal and harbor) the visible text is a code
  such as "SV", so the link also holds the language's own name ("Svenska") as visually hidden text. Dropdowns
  (`style: 'dropdown'`) are `<details>` like the menu, with the summary named "Language" (`site` key
  `languages.label`) before the current code.
- What the themes need from core block markup (PLAN 4.5, W2): `core/navigation` renders `<nav aria-label>` with
  the label of its menu location (the theme's `menus.*` labels, "Main menu", "Footer menu"), so the menus of one
  page have distinct names, and puts the `nav.toggle` text in its `summary`; `core/language-switcher` adds the
  hidden name for code labels and the `languages.label` name on its dropdown; dropdown submenus open from a
  `summary` button (a nested `<details>`), not on `:hover` or `:focus-within`, because content that appears on
  hover or focus must be dismissible with Escape (1.4.13), which needs a script; `core/post-list` writes its item
  titles as `h3`.

Motion, text and colour:

- `prefers-reduced-motion: reduce` turns off every transition, `scroll-behavior: smooth` and studio's hover zoom.
  No theme animates beyond 150 ms colour and transform transitions on hover and focus, and nothing moves on its
  own.
- Nothing that holds text has a fixed height, so text grows to 200% and takes the 1.4.12 spacing overrides, and
  every view reflows at 320 CSS pixels without sideways scrolling (1.4.10).
- Links in running text always carry an underline (1.4.1): `accent` against `contrast` is 2.55:1 to 3.08:1 in the
  five palettes, so colour alone does not mark a link. The `linkUnderline` setting picks its weight: `always` (the
  font's own underline) or `thin` (1px, offset `0.2em`, 2px on hover and focus). Navigation, buttons and cards
  carry no underline.
- Areas with their own colours: inside `.fo-cover` and inside blocks with `fo-has-bg fo-has-text`, links and
  `outline` and `link` buttons take the area's text colour (`currentColor`), and a `fill` button gets a 2px
  `currentColor` border, so nothing sits in `accent` on an `accent` or dark background. In the header, footer and
  top bar with a `contrast` background, `site.css` sets `--fo-color-muted` to `var(--fo-color-border)` (11.30:1 or
  more on `contrast`) and links to `base`; with an `accent` background, both to `accent-contrast`. Templates never
  put `muted` or `accent` text inside a block with an `accent` or `contrast` background (section 6).
- Form fields (the search form, the comment form and plugin forms that use the theme's styles) have a 1px `muted`
  border, never `border`: `#dde1e7` on `#ffffff` is about 1.3:1, while `muted` reaches 4.8:1 or more on `base` and
  `surface`, above the 3:1 that 1.4.11 asks for control boundaries. Checkboxes and radios use `accent-color:
  var(--fo-color-accent)`.
- Cover text: `textColor: 'light'` is `#ffffff`, `dark` is `contrast`. Covers in templates keep their overlay dark
  enough for 4.5:1 (section 6).
- No dark scheme for themes in v1. The admin has its own dark scheme (PLAN 13.17), and the editor canvas keeps the
  theme's light colours.

### 2.6 Images

The renderer writes image markup (4.5, 4.7, 13.6); themes style it and templates choose where images sit. Folio
has no separate media-and-text block: an image beside text is `core/columns` with an image in one column
(`hero-split`, `features-alternating` and the split sections of the templates). Every image in a view, template,
pattern or starter gets:

- `width` and `height` of the file its `src` points to, so the browser reserves the box before the file arrives.
  Theme CSS keeps `img { max-inline-size: 100%; block-size: auto }` and never sets a fixed height on an image;
  where a block has an `aspect` (cards at 4/3, avatars at 1/1) or is a cover, the box comes from `aspect-ratio` and
  `object-fit: cover` in `blocks.css`.
- `srcset` with every uncropped size of 13.6 and the original, so the browser picks the file by `sizes` and pixel
  density. The block's `size` (`large` by default, `medium` on avatars and logos) chooses the `src` and its
  `width` and `height`. The square `thumbnail` crop is in a `srcset` only when the image itself is square.
- `sizes` that describe the slot, not the file, so a phone never fetches the 1920 px file for a 390 px column.
  The slot is the block's width (`full`: the viewport; `wide`: the theme's `wideWidth`; otherwise `contentWidth`,
  section 2.4), shared out among `core/columns` by their ratios and among a gallery's columns, and `100vw` below
  the width where the row stacks (600 px for `stackBelow: 'mobile'`, 1024 px for `tablet`). With base's `72rem`
  wide width:

  | Placement | Where in this file | `sizes` |
  |---|---|---|
  | Cover | `hero-cover`, business-home, case-study, restaurant-menu, event, coming-soon, nonprofit-donate, the restaurant starter's home | `100vw` |
  | Image at `wide` width | about, blog-post-hero, the event starter's venue page | `(min-width: 72rem) 72rem, 100vw` |
  | Image in one of two equal columns of a wide section | `hero-split`, `features-alternating`, `contact-details`, landing-product, business-home, services, case-study, event, nonprofit-donate, course | `(min-width: 72rem) 36rem, (min-width: 600px) 50vw, 100vw` (`1024px` for `stack tablet`) |
  | Image in a three-column row or grid, a 3-column gallery | `features-three`, `team-grid`, `gallery-grid`, portfolio-grid, team, restaurant-menu, the restaurant starter's dishes | `(min-width: 72rem) 24rem, (min-width: 600px) 33vw, 100vw` |
  | 2-column grid or gallery | studio's `project-grid`, case-study and blog-post-hero galleries, the agency starter's work grid | `(min-width: 72rem) 36rem, (min-width: 600px) 50vw, 100vw` |

  Children use their own widths from section 2.4 in place of `72rem`.
- Loading: the first image-like block of a document (image, gallery or cover) gets `loading="eager"` and
  `fetchpriority="high"`; every later one gets `loading="lazy"`, and all get `decoding="async"` (4.5, 13.6).
  Templates put their hero image first (a cover, or the image column of a split hero), so the eager image is the
  one in view. On a single with `showFeaturedImage`, the featured image is the eager one, so W6 starts the content
  render with `firstImageDone: true` and the first image in the post's own content loads lazily.
- Focal point: every crop follows the media focal point (`MediaInfo.focal`, 13.6). Covers in templates, patterns
  and starters never set their own `focal` (it stays `null`); images with an `aspect` and cropped gallery items
  get `object-position` from the media; theme views crop featured images (cards at 16/9, journal's reading layout
  at up to 70vh) through `image()`, whose `html` writes the same `object-position` (8.4). Art gets its focal point
  from `art.json` when it is imported (section 8), so on a phone a cover keeps the sun or the cluster of shapes in
  view.
- Art arrives as JPEG. A `$media` marker rasterizes the SVG at its own width and imports it through the upload
  pipeline (10.6, section 8.1), so it gets sizes and a `srcset` like a photo, and visitors never receive the SVG.
  From its width (section 8.4) a piece gets: 1920 px and 1600 px pieces `medium` and `large` (and `xlarge` at
  1920), 1200 px pieces `medium`, avatars (600 px, square) the `thumbnail` and the original, logos (480 px) the
  original only, so a logo renders with one `src`.
- An SVG served as it is (an upload through the image-optimizer's sanitized SVG type, or a theme's own
  `assets/img/*.svg`) has no sizes: it renders as a plain `<img>` with `width` and `height` from its `viewBox` and
  no `srcset` or `sizes`, since it scales without loss.

### 2.7 Click-to-load embeds

Core renders every embed on the site as a placeholder until the visitor clicks (4.5, D63): `<figure class="fo-embed
fo-embed--<provider>" style="aspect-ratio:<ratio>">` around `<div class="fo-embed-ph">` with a `<p>` naming the
provider, a `<button data-folio-embed-load>` and an "Open on <provider>" link. The extra-blocks map uses the same
markup through `ctx.embedPlaceholder()`. `blocks.css` (W2) lays the placeholder out as a centred column that fills
the figure; themes give it colour and type in `content.css` (`child.css` for children):

| Theme | Box | Text | Button | Link |
|---|---|---|---|---|
| `base` | `surface`, 1px `border` edge, `--fo-radius` corners, padding `m` | `contrast` at the body size, lines at most `32rem` | the `fill` button | `accent`, underlined |
| `journal` | `surface`, a `border` rule above and below instead of an edge, 4px corners | `contrast` in the body serif, italic | the `outline` button | `accent`, underlined |
| `studio` | `contrast`, no edge, square corners, padding `l` | `base`, the provider line in uppercase `small` with letter spacing | `outline` in `base` (border and label) | `base`, underlined |
| `harbor` | `surface`, a 4px `accent` start border, `--fo-radius` corners | `contrast` | the `fill` button | `accent`, underlined |
| `fjord` | `base`, 1px `border` edge, padding `l` | `muted` at `small` | the `outline` button, square | `contrast`, underlined |

Rules for all five:

- The text and button pairs are the ones section 2.3 checks: `contrast` on `surface` (12.93:1 or more), `base` on
  `contrast` (studio, 18.88:1), `muted` on `base` (fjord, 5.27:1). Studio's `child.css` sets `color` and
  `--fo-focus: currentColor` on its dark `.fo-embed-ph`, so the button, the link and the focus ring are `base`
  there (section 2.5).
- No provider logo, thumbnail or fake player: nothing comes from the provider before the click.
- The box keeps the figure's aspect ratio, so nothing below it moves when the frame replaces it. The theme never
  sets `overflow: hidden` or a fixed height on `.fo-embed-ph`: on a phone a 21/9 map placeholder grows to fit its
  text instead of cutting it off.
- The button and link are at least 24 by 24 CSS pixels; with reduced motion nothing animates on load.

The visitor text is in the `site` domain (W6 writes it, core's renderer reads it in the page language; PLAN writes
these keys as `site.embed.*`): `embed.notice` "Content from {provider}. Loading it sends data to {provider}.",
`embed.load_video` "Load video" (YouTube, Vimeo), `embed.load_audio` "Load audio" (Spotify, SoundCloud),
`embed.load_map` "Load map" (OpenStreetMap, Google Maps), `embed.open` "Open on {provider}", and `embed.frame_title`
"Content from {provider}", the iframe title when the block has none. `{provider}` is the service's own name, the
same in every language.

## 3. `base`

The parent theme: light, neutral and driven by the Customize screen. Every child inherits its views, layouts,
parts and CSS and changes as little as it can.

### 3.1 `theme.json`

| Key | Value |
|---|---|
| `id`, `version`, `author` | `base`, `1.0.0`, `Folio` |
| `name`, `description` | `manifest.name` "Base", `manifest.description` "A clean starting theme. Change colours, fonts, widths and the header on the Customize screen." |
| `requires.folio` | `>=1.0.0 <2.0.0` |
| `screenshot` | `screenshot.jpg` |
| `tokens` | section 2 (palette `base`, all eight font stacks, spacing, sizes, widths `42rem` and `72rem`) |
| `archiveLayout` | `default` |
| `menus` | `primary`: `menus.primary` "Main menu", `footer`: `menus.footer` "Footer menu", `social`: `menus.social` "Social links" |
| `menuDepth` | 3 |
| `styles` | `content: ["assets/content.css"]`, `site: ["assets/site.css"]` |
| `editor` | `{canvasBackground: "var(--fo-color-base)"}` |

Areas:

| Area | Label key | `default` | `tag` |
|---|---|---|---|
| `header` | `areas.header` "Header" | `header` | `header` |
| `footer` | `areas.footer` "Footer" | `footer` | `footer` |
| `sidebar` | `areas.sidebar` "Sidebar" | `sidebar` | `aside` |

Layouts (no `postTypes`, so all of them are offered for every type):

| Key | Label key | File | Parts | What it does |
|---|---|---|---|---|
| `default` | `layouts.default` "Default" | `layouts/default.njk` | header, footer | the page title above the content, block padding `l` at the top |
| `full-width` | `layouts.full-width` "Full width, no title" | `layouts/full-width.njk` | header, footer | no page title and no top padding, for pages that open with a hero (they hold their own `h1`) |
| `landing` | `layouts.landing` "Landing page" | `layouts/landing.njk` | none | no header, footer or title |
| `sidebar` | `layouts.sidebar` "With sidebar" | `layouts/sidebar.njk` | header, footer, sidebar | content and the sidebar part side by side from 64rem of viewport width, stacked below |
| `narrow` | `layouts.narrow` "Narrow" | `layouts/narrow.njk` | header, footer | like `default`, with `--fo-wide-width` set to the content width, so wide blocks stay narrow |

Settings, with label keys `settings.<key>` and option labels `settings.<key>.<value>`. Option values that are not
a plain key segment (`[a-z0-9_-]`) get these label keys instead: the font selects use `fonts.<slug>` (section
2.1), `bodySize` uses `settings.bodySize.16` to `.20`, and the `''` option of `contentWidth` and `wideWidth` uses
`settings.theme_default` ("Theme default"). So `settings.radius.4px` is a key and `settings.bodySize.1.0625rem`
never is. Sections in the order shown:

| Section | Key | Field | Default | Output |
|---|---|---|---|---|
| `colors` "Colours" | `colorBase`, `colorSurface`, `colorContrast`, `colorMuted`, `colorBorder`, `colorAccent`, `colorAccentContrast`, `colorAccent2` | color, `palette: false` (hex only) | `''` | cssVar `--fo-color-base` and so on |
| `typography` "Typography" | `fontBody` | select of the eight stacks, values `var(--fo-font-<slug>)` | `var(--fo-font-system-sans)` | cssVar `--fo-font-body` |
| | `fontHeading` | same | `var(--fo-font-system-sans)` | cssVar `--fo-font-heading` |
| | `headingWeight` | select `400`, `600`, `700`, `800` | `700` | cssVar `--fo-heading-weight` |
| | `bodySize` | select `1rem`, `1.0625rem`, `1.125rem`, `1.1875rem`, `1.25rem` (labels "16 px" to "20 px") | `1.0625rem` | cssVar `--fo-body-size` |
| `layout` "Layout" | `contentWidth` | select `''` ("Theme default"), `36rem`, `38rem`, `40rem`, `42rem`, `44rem`, `46rem`, `48rem` | `''` | cssVar `--fo-content-width` |
| | `wideWidth` | select `''`, `64rem`, `68rem`, `72rem`, `76rem`, `80rem`, `90rem` | `''` | cssVar `--fo-wide-width` |
| | `radius` | select `0`, `4px`, `8px`, `16px` | `8px` | cssVar `--fo-radius` |
| | `buttonShape` | select `radius` (follows `radius`), `pill`, `square` | `radius` | bodyClass `fo-buttons-{value}` |
| | `linkUnderline` | select `always`, `thin` ("Thin, thicker on hover"; links keep an underline either way, section 2.5) | `always` | bodyClass `fo-links-{value}` |
| `header` "Header" | `headerLayout` | select `left`, `centered`, `split` | `left` | bodyClass `fo-header-{value}` |
| | `headerSticky` | boolean | false | bodyClass `fo-header-sticky` |
| | `headerBackground` | select `base`, `surface`, `contrast`, `accent` | `base` | bodyClass `fo-header-bg-{value}` |
| `footer` "Footer" | `footerBackground` | select `base`, `surface`, `contrast`, `accent` | `surface` | bodyClass `fo-footer-bg-{value}` |
| `blog` "Blog" | `blogLayout` | select `list`, `grid`, `featured` | `grid` | views |
| | `blogColumns` | select `2`, `3` | `3` | views |
| | `showFeaturedImage`, `showDate`, `showExcerpt` | boolean | true | views |
| | `showAuthor` | boolean | false | views |
| | `sidebarPosition` | select `end`, `start` | `end` | bodyClass `fo-sidebar-{value}` |

Colour and width settings default to `''`, which writes nothing (8.6.4), so a child's palette and widths apply until
someone picks a value. A child that wants another default for a setting with a non-empty default repeats the whole
setting entry with the new default (settings merge by key, 8.6.3).

### 3.2 Layouts

`layouts/document.njk` is the shell every layout extends; it is not listed in `layouts`:

```njk
<!doctype html>
<html lang="{{ site.lang }}" dir="{{ site.dir }}">
<head>{{ head }}</head>
<body class="{{ bodyClass }}">
{{ bodyOpen }}
<a class="site-skip" href="#main">{{ t('skip_to_content') }}</a>
{% block chrome %}{% endblock %}
{{ footer }}
</body>
</html>
```

`layouts/default.njk` (and, with their own class, `full-width.njk` and `narrow.njk`):

```njk
{% extends "layouts/document.njk" %}
{% block chrome %}
{{ part('topbar') }}{{ part('header') }}
<main id="main" tabindex="-1" class="site-main site-main-default"
      {%- if post and post.lang != site.lang %} lang="{{ post.lang }}"{% endif %}>
  {% include "partials/untranslated.njk" %}
  {% block content %}{% endblock %}
</main>
{{ part('footer') }}
{% endblock %}
```

`landing.njk` has only the `main` element. `sidebar.njk` puts `main` and `{{ part('sidebar') }}` in
`<div class="site-columns">`. `part('topbar')` renders nothing in `base` (8.6.6) and gives the children their top
bar without new layout files.

`partials/untranslated.njk` shows `t('notice.untranslated', {language: <name of the current entry in
site.languages>})` in `<p class="site-notice" role="note">` when `post.lang` differs from `site.lang` (11.9).

### 3.3 Views

Views extend `layoutFile` and fill `content`. Block content always sits in its own `.fo-content` element so the
width rules of `blocks.css` apply to its direct children; theme chrome around it (titles, meta, cards) uses
`.site-measure` (max-width `--fo-content-width`, centred, inline padding `s`) or `.site-wide` (the same with
`--fo-wide-width`).

| View | Content |
|---|---|
| `index.njk` | fallback: `post` set gives the `singular` markup, else the `home` markup |
| `home.njk` | posts index. An `h1` with `post.title` on a posts page, or `site.title` visually hidden (`.site-sr`) on a front page that lists posts (8.4). Then `partials/post-list.njk` and `partials/pagination.njk` |
| `single.njk` | `<article class="entry entry-<type>">`: header in `.site-measure` (category links from `post.terms.category`, `h1.entry-title`, `partials/post-meta.njk`), the featured image in `.site-wide` when `showFeaturedImage` (`image(post.featuredImage, 'xlarge', {loading: 'eager'})`, alt from the media), `<div class="fo-content entry-content">` with `post.passwordForm` when protected, else `post.content`; footer in `.site-measure` with tag links (`post.terms.tag`, label `post.tags`); then `partials/comments.njk` |
| `singular.njk` | other post types: as `single` without categories, tags and author |
| `page.njk` | `h1.entry-title` in `.site-measure` unless `theme.layout` is `full-width`, `landing` or `canvas`; then the content as in `single`; comments when `comments` is set and open or has comments |
| `archive.njk` | `<header class="archive-header site-wide">` with `query.archive.title` as `h1` and its description; author archives add the avatar and `bio`. Then the post list and pagination, or `archive.empty` "Nothing here yet." |
| `search.njk` | `h1` `search.title` ("Search results for “{query}”"), `partials/search-form.njk` with the query filled in, `search.count` (plural, "{count} result(s)"), the post list as `list` with excerpts, pagination; no results: `search.none` "Nothing matched your search. Try other words." |
| `404.njk` | `h1` `not_found.title` "Page not found", `not_found.text` "The page may have moved, or the link may be wrong.", the search form and a link `not_found.home` "Go to the home page" (`url('home')`) |

Partials:

| Partial | Content |
|---|---|
| `post-list.njk` | `<div class="cards cards-<blogLayout> cards-cols-<blogColumns> site-wide">` of `post-card.njk`; `featured` makes the first card span the full row with the image beside the text (stacked below 48rem of container width); `list` puts the image (when shown) beside the text at a third of the width |
| `post-card.njk` | `<article class="card">`: image (`post.featuredImage`, size `large`, aspect 16/9 through `object-fit`) when `showFeaturedImage`, `h2.card-title` (h3 when inside a section that has an `h2`) with the link, meta line, excerpt when `showExcerpt`, and a `post.read_more` "Read more" link whose visually hidden part reads `post.read_more_about` "about {title}". Sticky posts get a `post.sticky` "Featured" label |
| `post-meta.njk` | `<p class="entry-meta">`: date (`post.dateText` in `<time datetime="{{ post.dateIso }}">`) when `showDate`, `post.by_author` "By {name}" linking `post.author.url` when `showAuthor`, and the comment count link (`comments.title`, plural) when comments are open or exist |
| `pagination.njk` | `<nav class="pagination site-wide" aria-label="{{ t('pagination.label') }}">` with `pagination.prev` "Previous", the page numbers (`aria-current="page"` on the current one, label `pagination.page` "Page {n}") and `pagination.next` "Next"; nothing when `pagination` is null |
| `search-form.njk` | `<form role="search" method="get" action="{{ url('search') }}">` with a label (`search.label` "Search"), input `s`, button `search.button` "Search" |
| `comments.njk` | `<section class="comments site-measure" id="comments">`: `h2` `comments.title` (plural, "{count} comment(s)") or `comments.none` "No comments yet."; the threaded list through the recursive macro in `comment.njk` (avatar, author link, `<time datetime="{{ comment.dateIso }}">`, content, a reply link `comments.reply` "Reply" with `aria-label` `comments.reply_to` "Reply to {name}"); `comments.notice`; `comments.form` when open, else `comments.closed` "Comments are closed." |
| `comment.njk` | the macro used by `comments.njk` |
| `password-form.njk` | wraps `post.passwordForm` in `.site-measure` with `password.title` "This content is protected" as an `h2` (the view's `h1` is the post title) |
| `untranslated.njk` | 3.2 |

All the keys in these views are in the `site` domain (W6 owns `locales/site/`, 11.1). Child themes use the same
keys, so a child view never needs new strings for these parts.

### 3.4 Parts

Default parts are `PartFile`s (10.6: blocks without ids, with markers) in the `theme.base` domain (keys
`part.<area>.*`). Class names
in `className` are hooks for `site.css`.

`parts/header.json`:

```
section inner wide, pad s 0, className site-header
  group row, justify space-between, align center, className site-header-bar
    group row, gap s, align center, className site-brand
      site-logo width 40, fallbackToTitle false
      site-title
    navigation location primary, collapse mobile, className site-nav
    button fill, size s, className site-header-cta -> page:contact      part.header.cta "Get in touch"
```

`site.css` lays the bar out by the `headerLayout` class: `left` puts the brand at the start and the navigation at
the end; `centered` stacks the brand over the navigation, both centred; `split` puts the brand at the start, the
navigation in the middle and the button at the end. The button is hidden unless the layout is `split`; in the
theme's file its link resolves to `#` (10.6), and starter sites that use `split` bring their own header part with a
real link. With `headerSticky` the header part is `position: sticky; top: 0` with a bottom border.

`parts/footer.json`:

```
section inner wide, pad l 0, className site-footer
  columns [2,1,1] stack tablet
    column
      site-title
      site-tagline muted
    column
      navigation location footer, orientation vertical, collapse never
    column
      navigation location social, orientation vertical, collapse never
      language-switcher style list
  divider
  paragraph small muted: "© ", token core/year, " ", token core/site-title
```

The last paragraph holds no letters, so it needs no key.

The header and footer sections have no inline padding. The gutter blocks.css gives the blocks in a section keeps
them off the edge, at the distance `.site-measure`, `.site-wide` and the content keep, so on a 390 px phone the site
title, a page title, the cards, the body text and the footer all start 24 px in. A stacked column with nothing in it
(the footer's menu columns while no menu is set) is hidden, so it leaves no gap.

`parts/sidebar.json`:

```
group gap l
  search
  group gap s
    heading h2 medium                                                part.sidebar.recent "Recent posts"
    post-list layout list, count 5, show date only, excludeCurrent
```

### 3.5 CSS

- `assets/content.css`: type, colour and spacing of blocks under `.fo-content` (headings use `--fo-font-heading`
  and `--fo-heading-weight`; body `--fo-font-body` at `--fo-body-size`, line height 1.6, headings 1.2); links in
  `accent`; buttons (`fill` in `accent` with `accent-contrast` text, `outline` with an `accent` border, radius from
  `buttonShape`); quotes with an `accent-2` start border; tables with `border` lines and `surface` stripes; code
  in `mono` on `surface`; and the classes core patterns and templates set through `className`: `eyebrow` (small
  uppercase label with letter spacing), `plan-highlight` (a 2px `accent` border) and `menu-table` (a table without
  rules, the price column right-aligned and never wrapped). It names tokens only, so children restyle through
  tokens. It also holds the focus ring and `--fo-focus`, the area colour rules for covers and `fo-has-bg
  fo-has-text` blocks, the cover text colours and the `muted` border on form fields (section 2.5), the `img` rules
  (section 2.6) and the embed placeholder (section 2.7).
- `assets/site.css`: skip link, header and footer backgrounds by class (`contrast` and `accent` backgrounds switch
  text and links to `base` and `accent-contrast`, and `--fo-color-muted` as section 2.5 says), the header layouts,
  `--fo-header-height` and `scroll-padding-top` for the sticky header, `.site-measure` and `.site-wide` (inline
  padding `m`, the block gutter), the footer at the bottom of the window on a short page, cards,
  pagination, comments, the 24 px targets of navigation, pagination, tags, reply and switcher links, the menu
  toggle `summary`, `fo-links-always` and `fo-links-thin`, the sidebar layout (`fo-sidebar-start` swaps the order)
  and the archive header.
- Both use logical properties and no media queries for content; the sidebar layout and sticky header use
  `@media (min-width: 64rem)`, which is page chrome and not block layout.

### 3.6 Strings (`themes/base/i18n/<lang>.json`)

`manifest.*`, `areas.*`, `layouts.*`, `menus.*`, `palette.*`, `fonts.*`, `sizes.*`, `sections.*`, `settings.*`
(and `settings.<key>.<value>` for every option), `part.header.cta`, `part.sidebar.recent`.

### 3.7 Screenshot

`themes/base/screenshot.jpg` and `docs/screenshots/theme-base.jpg`: the demo home page (17.2) with
`headerLayout: left`.

## 4. Child themes

Each child sets `parent: "base"`, its own `id`, `name`, `description` and `screenshot`, its palette and widths
(section 2), and only the settings, layouts, areas, menus, views, parts and patterns listed here. Everything else
comes from `base`. A child's `styles` lists only its own files (`assets/child.css`), which load after base's.

### 4.1 `journal`

Blog and magazine: warm paper colours, serif text, a featured first post, a reading layout and a sidebar on
archives. `manifest.description` "A theme for writers: serif type, a featured post on the front page and a quiet
reading layout."

| Key | Value |
|---|---|
| tokens | palette `journal`, widths `40rem` and `68rem` |
| `archiveLayout` | `sidebar` |
| `areas` | adds `topbar`: `areas.topbar` "Top bar", default `topbar`, tag `div` |
| `layouts` | `default`, `full-width`, `sidebar`, `narrow` repeated with `topbar: true` in `parts`; adds `reading` |
| settings repeated with new defaults | `fontBody` `var(--fo-font-system-serif)`, `fontHeading` `var(--fo-font-old-style)`, `headingWeight` `600`, `bodySize` `1.125rem`, `radius` `4px`, `headerLayout` `centered`, `blogLayout` `featured`, `blogColumns` `2`, `showAuthor` true |

Layout `reading` (`layouts.reading` "Reading", `layouts/reading.njk`, parts topbar, header, footer, `postTypes:
["post"]`): the post header centred (category label, the title at `huge`, meta), the featured image across the
window up to 70vh tall, the content at `min(36rem, var(--fo-content-width))` with the body size a step up, no
sidebar.

Views and partials:

- `single.njk`: base's, plus `partials/author-box.njk` (avatar, `post.by_author`, link to the author archive)
  after the tags when `showAuthor`.
- `partials/post-card.njk`: the first category as a small label in `accent` above the title; in `list` layout a
  thin `border` rule between cards instead of card backgrounds.

Parts (`theme.journal` keys):

```
parts/topbar.json
section inner wide, pad xs m, bg surface, className site-topbar
  group row, justify space-between, align center
    paragraph small muted: token core/date {style: long}
    group row, gap m, align center
      navigation location social, collapse never
      language-switcher style dropdown, label code

parts/header.json
section inner wide, pad m m, className site-header
  group gap xs, align center, className site-brand
    site-logo width 64, fallbackToTitle false
    site-title xx-large, center
    site-tagline small muted, center
  navigation location primary, collapse mobile, justify center, className site-nav
```

The footer and sidebar come from `base`.

Patterns (`themes/journal/patterns/`, keys `pattern.<slug>.*` in `theme.journal`). In patterns a `$link` other
than `page:home` resolves to `#` (10.6), so pattern links are written as `#` and the person inserting the pattern
sets them:

```
featured-posts (posts) "Featured posts"
section inner wide, pad l m
  heading h2                                                           .title "Latest stories"
  post-list layout featured, count 4, columns 3, show image date excerpt

about-author (text) "About the author"
section pad l m, bg surface
  columns [1,3] center
    column
      image art:avatar-2, aspect 1/1, rounded
    column
      heading h2 large                                                 .title "About me"
      paragraph                                                        .text [two sentences: who writes here and what about]
      button link -> #                                                 .button "More about me"

newsletter-box (call-to-action) "Newsletter signup"
section pad l m, bg surface
  heading h2 center                                                    .title "Get new posts by email"
  paragraph center muted                                               .text [one sentence: one email a month, no spam]
  newsletter/signup layout inline
    fallback: button fill, center -> mailto:hello@example.com          .fallback "Write to us"
```

CSS: `assets/child.css` adds the drop cap style (`core/paragraph` `dropCap`), the top bar, card labels, the
reading layout, `--fo-header-height: 14rem` for its taller header (section 2.5) and its embed placeholder
(section 2.7).

### 4.2 `studio`

Agency and portfolio: big condensed headings, black and white with a violet accent, square corners, full-bleed
sections. `manifest.description` "Bold type and full-width sections for studios, agencies and portfolios."

| Key | Value |
|---|---|
| tokens | palette `studio`, widths `46rem` and `80rem`; font sizes `xx-large` `clamp(2.25rem, 1.5rem + 3vw, 4rem)` and `huge` `clamp(3rem, 1.5rem + 6vw, 7rem)` |
| `layouts` | adds `canvas` |
| settings repeated with new defaults | `fontHeading` `var(--fo-font-industrial)`, `headingWeight` `800`, `radius` `0`, `buttonShape` `square`, `headerLayout` `split`, `footerBackground` `contrast`, `linkUnderline` `thin`, `blogColumns` `2` |

Layout `canvas` (`layouts.canvas` "Canvas, no width limit", `layouts/canvas.njk`, parts header and footer): no
title, and `--fo-content-width` and `--fo-wide-width` set to `100%` on `main`, so every block spans the window;
sections keep an inline padding of `s`.

Views and partials: `partials/post-card.njk` puts the image first at 4/3 with a slight zoom on hover (off with
reduced motion) and the title at `large`.

Parts (`theme.studio` keys):

```
parts/header.json
as base's header, with site-title large and the button outline         part.header.cta "Start a project"

parts/footer.json
section inner wide, pad xl m, className site-footer
  heading h2 huge                                                      part.footer.title "Have a project in mind?"
  button fill, size l -> mailto:hello@example.com                      part.footer.cta "Say hello"
  spacer l
  columns [2,1,1] stack tablet
    column
      site-title
    column
      navigation location footer, orientation vertical, collapse never
    column
      navigation location social, orientation vertical, collapse never
      language-switcher
  paragraph small: "© ", token core/year, " ", token core/site-title
```

Patterns (`theme.studio`):

```
project-grid (gallery) "Project grid"
section inner wide, pad l m
  group grid 2, gap l
    x4 group gap xs
      image art:project-<n>, aspect 4/3, linkTo custom -> #, alt       .item.<n>.title
      heading h2 large                                                 .item.<n>.title [project name, two or three words]
      paragraph small muted                                            .item.<n>.text [disciplines, "Brand · Website"]

big-statement (text) "Big statement"
section pad 2xl m
  heading h2 huge                                                      .title "We design and build websites for small teams."
  paragraph large muted                                                .text [one sentence: how the studio works]
```

CSS: tight heading letter spacing (`-0.02em`), uppercase small labels, a thick `accent` underline on hovered
links (on top of the `thin` underline every link in running text keeps, section 2.5), the canvas layout and its
dark embed placeholder (section 2.7).

### 4.3 `harbor`

Business: navy and teal with an amber second accent, a dark top bar with contact details, a sticky header and a
dark footer. `manifest.description` "A business theme with a contact bar, a sticky header and service sections."

| Key | Value |
|---|---|
| tokens | palette `harbor`, widths `44rem` and `74rem` |
| `areas` | adds `topbar` as in `journal` |
| `menus` | adds `topbar`: `menus.topbar` "Top bar links" |
| `layouts` | `default`, `full-width`, `sidebar`, `narrow` repeated with `topbar: true` |
| settings repeated with new defaults | `fontHeading` `var(--fo-font-humanist)`, `radius` `4px`, `headerSticky` true, `footerBackground` `contrast` |

Parts (`theme.harbor` keys):

```
parts/topbar.json
section inner wide, pad xs m, bg contrast, text base, className site-topbar
  group row, justify space-between, align center
    paragraph small                                                    part.topbar.hours "Open Monday to Friday, 08:00 to 17:00"
    group row, gap m, align center
      navigation location topbar, collapse never
      language-switcher style dropdown, label code

parts/footer.json
section inner wide, pad l m, className site-footer
  columns [2,1,1] stack tablet
    column
      site-title
      site-tagline
      paragraph small: link -> mailto:hello@example.com                part.footer.email "hello@example.com"
                       hardBreak, link -> tel:+00123456789 "+00 123 456 789"
    column
      navigation location footer, orientation vertical, collapse never
    column
      navigation location social, orientation vertical, collapse never
      language-switcher
  divider
  paragraph small: "© ", token core/year, " ", token core/site-title
```

The header and sidebar come from `base`.

Patterns (`theme.harbor`):

```
services-grid (features) "Services grid"
section inner wide, pad xl m, bg surface
  heading h2 center                                                    .title "What we do"
  paragraph center muted                                               .text [one sentence on the range of services]
  group grid 3, gap m
    x6 group pad m m, bg base
      heading h3                                                       .item.<n>.title [service name]
      paragraph                                                        .item.<n>.text [one sentence]
      button link -> #                                                 .item.<n>.button "Read more"

contact-bar (contact) "Contact bar"
section inner wide, pad l m, bg accent, text accent-contrast
  columns [2,1] center
    column
      heading h2                                                       .title "Talk to us today"
      paragraph                                                        .text [one sentence: who answers and how fast]
    column
      button outline -> tel:+00123456789                               .call "Call us"
      button fill -> mailto:hello@example.com                          .email "Email us"
```

CSS: the top bar, a shadow on the sticky header (its height stays within base's `--fo-header-height`, section
2.5), cards with a `border` and the radius, and its embed placeholder (section 2.7).

### 4.4 `fjord`

Minimal Nordic: pale grey-green, serif headings at normal weight, a lot of white space, the language switcher in
the header. Built for sites in several languages. `manifest.description` "A calm, minimal theme with serif
headings and the language switcher in the header, for sites in more than one language."

| Key | Value |
|---|---|
| tokens | palette `fjord`, widths `38rem` and `68rem`; spacing `l` `3rem`, `xl` `clamp(4rem, 3rem + 3vw, 6rem)`, `2xl` `clamp(5rem, 3rem + 7vw, 9rem)` |
| settings repeated with new defaults | `fontHeading` `var(--fo-font-system-serif)`, `headingWeight` `400`, `radius` `0`, `buttonShape` `square`, `blogLayout` `list`, `footerBackground` `base` |

Views and partials: `partials/post-card.njk` in `list` layout is a two-column row: the date in `mono` at `small`
on the left (8rem), the title and excerpt on the right; no image in the list.

Parts (`theme.fjord` keys):

```
parts/header.json
section inner wide, pad m m, className site-header
  group row, justify space-between, align center, className site-header-bar
    site-title
    group row, gap l, align center
      navigation location primary, collapse mobile, className site-nav
      language-switcher style list, label code

parts/footer.json
section inner wide, pad xl m, className site-footer
  group row, justify space-between, align center
    paragraph small muted: "© ", token core/year, " ", token core/site-title
    navigation location footer, collapse never
    language-switcher style list, label name
```

Patterns (`theme.fjord`):

```
quiet-hero (hero) "Quiet hero"
section pad 2xl m
  heading h1 huge                                                      .title [a short calm promise, under eight words]
  paragraph large muted                                                .text [one sentence]

language-intro (text) "Language introduction"
section pad l m, bg surface
  heading h2                                                           .title "Read this site in your language"
  paragraph                                                            .text [one sentence: the site is in several languages]
  language-switcher style list, label name
```

CSS: line height 1.7, thin rules, small caps labels and its embed placeholder (section 2.7).

### 4.5 Screenshots

Each child's `screenshot.jpg` and `docs/screenshots/theme-<id>.jpg` show the demo home page (17.2) with the
theme's defaults.

## 5. Core patterns

Files in `templates/patterns/<slug>.json` (10.3), theme-independent: they name palette slugs and spacing refs only,
so they look right in every theme. Keys are `pattern.<slug>.*` in the `templates` domain, group `patterns`; the
pattern's own title is `pattern.<slug>.name`. Links other than `page:home` resolve to `#` in patterns (10.6), so
they are written as `#`. The art each pattern uses is listed in section 8.

A pattern can land anywhere in a page, so each one is checked on its own: hero patterns start at `h1`, every other
pattern that has headings at `h2`, and no level is skipped going down inside it. Covers and images in patterns never
set `focal`, so the art's focal point applies (section 2.6), and covers with light text follow the overlay rule of
section 6.

### 5.1 Hero

```
hero-centered (hero) "Centred hero"
section pad 2xl m, bg surface
  heading h1 huge, center                                              .title "Make something people remember"
  paragraph large, center, muted                                       .text [one sentence on the offer]
  buttons center
    button fill -> #                                                   .primary "Get started"
    button outline -> #                                                .secondary "Learn more"

hero-cover (hero) "Hero with background image"
cover art:hero-1, overlay contrast, overlayOpacity 65, minHeight 75vh, contentPosition center-start, textColor light
  heading h1 huge                                                      .title "Good work, close to home"
  paragraph large                                                      .text [one sentence]
  button fill -> #                                                     .primary "See what we do"

hero-split (hero) "Hero with image beside"
section inner wide, pad xl m
  columns [1,1] center, stack tablet
    column
      heading h1 xx-large                                              .title "A clearer way to plan your week"
      paragraph large muted                                            .text [one or two sentences]
      button fill -> #                                                 .primary "Start free"
      button link -> #                                                 .secondary "See how it works"
    column
      image art:hero-2, aspect 4/3, rounded, size large
```

### 5.2 Features

```
features-three (features) "Three features"
section inner wide, pad xl m
  heading h2 center                                                    .title "Why people choose us"
  paragraph center muted                                               .text [one sentence]
  columns [1,1,1] gap l
    x3 column
      image art:card-<n>, aspect 4/3, rounded
      heading h3                                                       .item.<n>.title [two to four words]
      paragraph                                                        .item.<n>.text [two sentences]

features-alternating (features) "Image and text, alternating"
section inner wide, pad xl m
  columns [1,1] center
    column: image art:card-4, aspect 4/3, rounded
    column
      heading h2                                                       .one.title "Start in minutes"
      paragraph                                                        .one.text [two sentences]
  spacer l
  columns [1,1] center, reverseOnStack
    column
      heading h2                                                       .two.title "Grow at your own pace"
      paragraph                                                        .two.text [two sentences]
    column: image art:card-5, aspect 4/3, rounded

features-checklist (features) "Checklist"
section inner wide, pad xl m
  columns [1,1] stack tablet
    column
      heading h2                                                       .title "What is included"
      paragraph muted                                                  .text [one sentence]
    column
      list (bullet) x6                                                 .item.<n> [one line each]

numbers (features) "Numbers"
section inner wide, pad l m
  group grid 3, gap l
    x3 group gap xs
      paragraph xx-large, center                                       .item.<n>.value "12,000+" / "98%" / "4 min"
      paragraph center muted                                           .item.<n>.label "teams" / "would recommend us" / "to set up"

logo-row (features) "Row of logos"
section inner wide, pad l m
  paragraph small center muted                                         .title "Trusted by teams of every size"
  group row, justify center, align center, gap l
    x5 image art:logo-<n>, size medium, alt                            .item.<n>.alt "Partner logo"
```

### 5.3 Call to action

```
cta-banner (call-to-action) "Banner"
section pad xl m, bg accent, text accent-contrast
  heading h2 center                                                    .title "Ready when you are"
  paragraph center                                                     .text [one sentence]
  button outline, center -> #                                          .button "Get in touch"

cta-split (call-to-action) "Text and button"
section inner wide, pad l m, bg surface
  columns [2,1] center
    column
      heading h2                                                       .title "Questions before you start?"
      paragraph muted                                                  .text [one sentence]
    column
      buttons justify end
        button fill -> #                                               .button "Talk to us"
```

### 5.4 Testimonials

```
testimonials-quotes (testimonials) "Three quotes"
section inner wide, pad xl m
  heading h2 center                                                    .title "What our clients say"
  columns [1,1,1] gap l
    x3 column
      quote                                                            .item.<n>.quote [one or two sentences]
                                                                       .item.<n>.cite [first name, role]

testimonial-single (testimonials) "Single quote"
section pad xl m, bg surface
  quote variant pull, center                                           .quote [two sentences]
                                                                       .cite [first name, company type]
```

### 5.5 Pricing

```
pricing-columns (pricing) "Three plans"
section inner wide, pad xl m
  heading h2 center                                                    .title "Simple pricing"
  paragraph center muted                                               .text [one sentence: no setup fees]
  columns [1,1,1] gap m, stack tablet
    x3 column pad m m, bg surface (the second one bg base with a border through className plan-highlight)
      heading h3                                                       .plan.<n>.name "Starter" / "Team" / "Business"
      paragraph xx-large                                               .plan.<n>.price "€9" / "€29" / "€79"
      paragraph small muted                                            .plan.<n>.period "per month"
      list (bullet) x4                                                 .plan.<n>.feature.<m> [one line each]
      button fill (outline for 1 and 3) -> #                           .plan.<n>.button "Choose plan"
```

`plan-highlight` is styled by `base`'s `content.css` (section 3.5). Prices are keys because currency and formatting
differ by language (sv "9 €" or "99 kr").

### 5.6 Team

```
team-grid (team) "Team grid"
section inner wide, pad xl m
  heading h2 center                                                    .title "The people behind the work"
  group grid 3, gap l
    x6 group gap xs
      image art:avatar-<n>, aspect 1/1, rounded, size medium, decorative
      heading h3 medium                                                common.name.<n>
      paragraph small muted                                            common.role.<n>
```

`common.name.1` to `.6` are Anna, Erik, Sofia, Jonas, Maja, Oskar; `common.role.1` to `.6` are "Founder",
"Designer", "Developer", "Project lead", "Writer", "Support". The same keys appear wherever a template shows people.

### 5.7 Gallery

```
gallery-grid (gallery) "Image grid"
section inner wide, pad xl m
  heading h2                                                           .title "Recent work"
  gallery columns 3, crop, gap s, items art:project-1 to art:project-6 (alt from art.*), linkTo none
```

### 5.8 Contact

```
contact-details (contact) "Contact details"
section inner wide, pad xl m
  columns [1,1] stack tablet
    column
      heading h2                                                       .title "Get in touch"
      paragraph                                                        .text [one sentence: when to expect a reply]
      list (bullet)
        item: link -> mailto:hello@example.com                         .email "hello@example.com"
        item: link -> tel:+00123456789 "+00 123 456 789"
        item                                                           .address "Example Street 12, 000 00 Hometown"
    column
      image art:card-6, aspect 4/3, rounded
```

### 5.9 Text

```
text-intro (text) "Introduction"
section pad xl m
  paragraph small muted, className eyebrow                             .eyebrow "About us"
  heading h2 xx-large                                                  .title "Small team, careful work"
  paragraph large                                                      .text [two sentences]

text-two-columns (text) "Two columns of text"
section inner wide, pad l m
  heading h2                                                           .title "How we work"
  columns [1,1] gap l
    column: paragraph x2                                               .left.<n> [three sentences each]
    column: paragraph x2                                               .right.<n> [three sentences each]

faq-list (text) "Questions and answers"
section pad xl m
  heading h2                                                           .title "Questions and answers"
  x5 group gap xs
    heading h3 medium                                                  .item.<n>.q [a question]
    paragraph                                                          .item.<n>.a [two sentences]
```


### 5.10 Header and footer

For the part editor. They use no keys except the header button.

```
header-simple (header) "Simple header"
group row, justify space-between, align center, pad s m
  group row, gap s, align center: site-logo width 40, fallbackToTitle false; site-title
  navigation location primary, collapse mobile

header-centered (header) "Centred header"
group gap xs, align center, pad m m
  site-title large, center
  navigation location primary, collapse mobile, justify center

header-with-button (header) "Header with button"
as header-simple, with a button after the navigation
  button fill, size s -> #                                             .button "Contact"

footer-columns (footer) "Footer with columns"
the blocks of base's parts/footer.json (section 3.4)

footer-minimal (footer) "Minimal footer"
group row, justify space-between, align center, pad l m
  paragraph small muted: "© ", token core/year, " ", token core/site-title
  navigation location footer, collapse never
```

### 5.11 Posts

```
posts-latest (posts) "Latest posts"
section inner wide, pad xl m
  heading h2                                                           .title "Latest news"
  post-list layout grid, count 3, columns 3, show image date excerpt

posts-list (posts) "Post list"
section pad l m
  heading h2                                                           .title "From the blog"
  post-list layout list, count 5, show date excerpt
```

### 5.12 Privacy policy

```
privacy-policy (text) "Privacy policy"
the blocks of template privacy-policy (section 6.22), with the same common.privacy.* keys
```

This is the `core:privacy-policy` pattern of PLAN 10.3. Settings > Privacy inserts it as a draft page ("Create
privacy policy page", PLAN 13.12), so an owner who picked no starter still gets the text. Its only key of its own
is `pattern.privacy-policy.name`; the text is the `common.privacy.*` keys, shared with template 21 and the starter
sites. `check-templates.mjs` fails when the pattern's blocks and the template's blocks differ.

## 6. The 21 page templates

Files in `templates/pages/<slug>.json` (`PageTemplateFile`, 10.2): `name` is `{"$t": "tpl.<slug>.name"}`,
`description` is `{"$t": "tpl.<slug>.description"}`, and keys in the outlines are relative to `tpl.<slug>.`
(except `common.*`). Each template's strings live in `locales/templates/page-<slug>/<lang>.json`.

Templates 1 to 20 (sections 6.1 to 6.20) fill the "Choose a starting point" gallery. Template 21, `privacy-policy`
(section 6.22, after the thumbnails), is the starting privacy policy that the starter sites use for their privacy
page; it shows in the gallery too.

Rules for all 21:

- A template with layout `full-width` or `landing` opens with its own `h1`; a template with no layout (the
  default layout prints the title) has no `h1` and starts with a lead paragraph.
- Headings never skip a level going down: below the `h1` (the template's own, or the page title the view prints)
  the next level is `h2`, and a heading below an `h2` in the same section is `h3`. Plugin blocks count at their
  documented level: `extra-blocks/pricing` plan names and `extra-blocks/tabs` labels are `h3`, accordion summaries
  are not headings, and `core/post-list` item titles are `h3` (section 2.5), so a pricing block or post list always
  sits under an `h2`. The outlines below follow this; `check-templates.mjs` enforces it on every template, pattern,
  part and starter page.
- Covers with light text use `overlay contrast` at `overlayOpacity 65` or more. White text then reaches 4.5:1 over
  the lightest colour of every art palette in every theme; the lowest case is 4.99:1 (fjord's `contrast` over
  ember's `#fff3e0`), where 45 gave 2.5:1 to 3.5:1. `check-templates.mjs` blends each cover's overlay, resolved in
  all five palettes, over the lightest colour of its art's palette and fails below 4.5.
- A block with an `accent` or `contrast` background never holds `muted` or `accent` text (section 2.5).
- Images follow section 2.6; embeds and maps are click-to-load placeholders that keep the block's aspect ratio
  (section 2.7).
- Links to other pages are `$link page:<key>` markers. In the gallery they resolve to `#` (or `/` for
  `page:home`); a starter site that uses the template points them at its own pages (10.6). The keys used are
  listed per template and match the page keys of section 7.
- Plugin blocks always carry a `$fallback` made of core blocks, so no template `needs` a plugin; `requires` is
  left out.
- Sections are `core/section` blocks with the anchor named after the section where an outline shows `#name`.

### 6.1 `landing-product`

Category `landing`, scope `page`, layout `full-width`. Name "Product landing page"; description "A product page
with a hero, features, numbers, pricing, questions and a signup form." Links: none outside the page.

```
section inner wide, pad xl m, bg surface                               (hero)
  columns [1,1] center, stack tablet
    column
      paragraph small muted, className eyebrow                         hero.eyebrow "New: shared calendars"
      heading h1 huge                                                  hero.title "Plan your week in ten minutes"
      paragraph large muted                                            hero.text [one sentence: a planning app for small teams]
      button fill -> #signup                                           hero.primary "Try it free"
      button link -> #features                                         hero.secondary "See how it works"
    column
      image art:hero-2, aspect 4/3, rounded
section inner wide, pad l m                                            (logos)
  paragraph small center muted                                         logos.title "Used by teams in 30 countries"
  extra-blocks/logo-strip grayscale, items x5 art:logo-<n>, alt        logos.alt "Customer logo"
    fallback: group row, justify center, gap l: x5 image art:logo-<n>, size medium, alt logos.alt
section #features inner wide, pad xl m
  heading h2 center                                                    features.title "Everything your week needs"
  paragraph center muted                                               features.text [one sentence]
  columns [1,1,1] gap l
    x3 column
      image art:card-<n>, aspect 4/3, rounded
      heading h3                                                       features.item.<n>.title [shared calendar, reminders, reports]
      paragraph                                                        features.item.<n>.text [two sentences]
section inner wide, pad xl m, bg surface                               (detail)
  columns [1,1] center, reverseOnStack
    column
      heading h2                                                       detail.title "Your whole team on one page"
      paragraph                                                        detail.text [two sentences]
      list x4                                                          detail.item.<n> [one line each]
    column
      image art:card-4, aspect 4/3, rounded
section inner wide, pad l m                                            (numbers)
  extra-blocks/counter items x3: value 12000 / 98 / 4, suffix          numbers.item.<n>.suffix "+" / "%" / " min"
                                 label                                 numbers.item.<n>.label "teams" / "would recommend us" / "to set up"
    fallback: the blocks of pattern numbers, values                    numbers.item.<n>.value "12,000+" / "98%" / "4 min"
section #pricing inner wide, pad xl m
  heading h2 center                                                    pricing.title "Pick a plan"
  extra-blocks/pricing plans x3, the second highlighted
    name, price, period, description                                   pricing.plan.<n>.name / .price / .period / .description
    features x4                                                        pricing.plan.<n>.feature.<m>
    buttonLabel, buttonHref #signup                                    pricing.plan.<n>.button "Choose"
    badge on plan 2                                                    pricing.plan.2.badge "Most popular"
    fallback: the columns of pattern pricing-columns with these keys
section pad xl m                                                       (faq)
  heading h2                                                           faq.title "Questions"
  extra-blocks/accordion faqSchema
    x4 extra-blocks/accordion-item title                               faq.item.<n>.q
      paragraph                                                        faq.item.<n>.a
    fallback: x4 heading h3 medium faq.item.<n>.q, paragraph faq.item.<n>.a
section #signup pad xl m, bg accent, text accent-contrast
  heading h2 center                                                    signup.title "Start your free month"
  paragraph center                                                     signup.text [one sentence: no card needed]
  forms/form name signup, fields name (text, required, half) and email (email, required, half)
    submitLabel                                                        signup.button "Request access"
    successMessage                                                     signup.thanks "Thanks. Check your inbox for the next step."
    fallback: button outline, center -> mailto:hello@example.com       signup.fallback "Email us to get started"
```

### 6.2 `business-home`

Category `business`, scope `page`, layout `full-width`. Name "Business home page"; description "A home page for a
local business: hero, services, reasons to choose you, a client quote, news and a call to action." Links:
`page:contact`, `page:services`, `page:about`.

```
cover art:hero-1, overlay contrast, overlayOpacity 65, minHeight 75vh, contentPosition center-start
  heading h1 huge                                                      hero.title "Practical help for growing businesses"
  paragraph large                                                      hero.text [one sentence: who you help and where]
  button fill -> page:contact                                          hero.primary "Book a call"
  button outline -> page:services                                      hero.secondary "Our services"
section inner wide, pad xl m                                           (services)
  heading h2 center                                                    services.title "How we can help"
  columns [1,1,1] gap l
    x3 column
      heading h3                                                       services.item.<n>.title [service name]
      paragraph                                                        services.item.<n>.text [two sentences]
      button link -> page:services                                     services.item.<n>.button "Read more"
section inner wide, pad xl m, bg surface                               (why)
  columns [1,1] center, stack tablet
    column
      image art:card-2, aspect 4/3, rounded
    column
      heading h2                                                       why.title "Why clients stay"
      list x4                                                          why.item.<n> [one line each]
      button fill -> page:about                                        why.button "About us"
section pad xl m                                                       (quote)
  quote variant pull, center                                           quote.text [two sentences], quote.cite [first name, business type]
section inner wide, pad xl m                                           (news)
  heading h2                                                           news.title "News"
  post-list layout grid, count 3, columns 3, show image date excerpt
    emptyText                                                          news.empty "News is on its way."
section pad xl m, bg accent, text accent-contrast                      (cta)
  heading h2 center                                                    cta.title "Let us talk about your business"
  paragraph center                                                     cta.text [one sentence: the first meeting is free]
  button outline, center -> page:contact                               cta.button "Book a call"
```

### 6.3 `about`

Category `about`, scope `page`, no layout. Name "About"; description "Your story, what you care about and a few
numbers, ending with a way to get in touch." Links: `page:contact`.

```
paragraph large                                                        intro.lead [two sentences: who you are and what you do]
image art:hero-3, wide, caption                                        intro.caption [one short line]
heading h2                                                             story.title "Our story"
paragraph x2                                                           story.text.<n> [three sentences each]
section inner wide, pad l m, bg surface                                (values)
  heading h2                                                           values.title "What we care about"
  columns [1,1,1] gap l
    x3 column
      heading h3                                                       values.item.<n>.title [one or two words]
      paragraph                                                        values.item.<n>.text [two sentences]
group grid 3, gap l, wide                                              (numbers)
  x3 group gap xs
    paragraph xx-large                                                 numbers.item.<n>.value "2012" / "300+" / "8"
    paragraph muted                                                    numbers.item.<n>.label "founded" / "clients" / "people"
the blocks of pattern cta-split                                        cta.title "Want to work with us?", cta.text, cta.button "Get in touch" -> page:contact
```

### 6.4 `services`

Category `business`, scope `page`, layout `full-width`. Name "Services"; description "Three services with
details, how you work and common questions." Links: `page:contact`.

```
the blocks of pattern hero-centered, one button                        hero.title "Services", hero.text, hero.primary "Ask for a quote" -> page:contact
x3 section inner wide, pad xl m (bg surface on the second)             (service <n>)
  columns [1,1] center (text first and reverseOnStack on the second)
    column
      image art:card-<n>, aspect 4/3, rounded
    column
      heading h2                                                       service.<n>.title [service name]
      paragraph                                                        service.<n>.text [three sentences]
      list x3                                                          service.<n>.item.<m> [what is included]
      button outline -> page:contact                                   service.<n>.button "Ask about this"
section inner wide, pad xl m                                           (process)
  heading h2 center                                                    process.title "How we work"
  columns [1,1,1,1] gap m, stack tablet
    x4 column
      paragraph xx-large, text accent: "1" to "4"
      heading h3                                                       process.step.<n>.title "Talk" / "Plan" / "Do the work" / "Follow up"
      paragraph                                                        process.step.<n>.text [one sentence]
section pad l m                                                        (faq)
  heading h2                                                           faq.title "Common questions"
  x3 heading h3 medium, paragraph                                      faq.item.<n>.q, faq.item.<n>.a
the blocks of pattern cta-banner                                       cta.title "Tell us what you need", cta.text, cta.button "Get a quote" -> page:contact
```

### 6.5 `pricing`

Category `business`, scope `page`, layout `full-width`. Name "Pricing"; description "Three plans, a comparison
table, billing questions and a way to ask." Links: `page:contact`.

```
section pad 2xl m, bg surface                                          (hero)
  heading h1 huge, center                                              hero.title "Pricing"
  paragraph large, center, muted                                       hero.text [one sentence: monthly or yearly, cancel any time]
section inner wide, pad l m                                            (plans)
  heading h2 center                                                    plans.title "Choose your plan"
  extra-blocks/pricing as in landing-product, keys plans.plan.<n>.*, buttonHref page:contact, plan 2 highlighted
    fallback: the columns of pattern pricing-columns with these keys
section inner wide, pad xl m, bg surface                               (compare)
  heading h2                                                           compare.title "Compare plans"
  table headRow, headCol, striped, colAlign [start, center, center, center]
    caption                                                            compare.caption "What each plan includes"
    head row                                                           compare.head "Feature", then plans.plan.1.name to plans.plan.3.name
    x6 rows: first cell                                                compare.row.<n> [feature name]
             other cells: "✓", "–" or a number ("3", "10", "50"), no letters
section pad xl m                                                       (faq)
  heading h2                                                           faq.title "Billing questions"
  extra-blocks/accordion faqSchema, x4 items                           faq.item.<n>.q, faq.item.<n>.a
    fallback: x4 heading h3 medium, paragraph
the blocks of pattern cta-split                                        cta.title "Need something else?", cta.text, cta.button "Ask us" -> page:contact
```

### 6.6 `contact`

Category `contact`, scope `page`, no layout. Name "Contact"; description "A contact form with your address, phone,
email, opening hours and a map." Links: none (the form's privacy link comes from `privacy_page_group`).

```
paragraph large                                                        intro.lead [one sentence: how to reach you and how fast you answer]
columns [3,2] gap l, wide, stack tablet
  column
    forms/form name contact, privacyLink on, fields name (required, half), email (required, half),
               phone (phone, label form.phone "Phone (optional)"), message (textarea, rows 6, required);
               name, email and message keep empty labels, so the plugin's defaults show
      fallback: paragraph                                              form.fallback [one sentence: write to us by email]
                button fill -> mailto:hello@example.com                form.fallback_button "Email us"
  column pad m m, bg surface
    heading h2 medium                                                  details.visit "Visit us"
    paragraph: details.address_1, hardBreak, details.address_2         "Example Street 12" / "000 00 Hometown"
    heading h2 medium                                                  details.reach "Call or write"
    paragraph: link -> tel:+00123456789 "+00 123 456 789", hardBreak,
               link -> mailto:hello@example.com                        details.email "hello@example.com"
    heading h2 medium                                                  details.hours_title "Opening hours"
    list x3                                                            details.hours.<n> "Monday to Friday: 08:00 to 17:00" /
                                                                       "Saturday: 10:00 to 14:00" / "Sunday: closed"
extra-blocks/map wide, height m, showLink, title                       map.title "Map to our office"
  fallback: none (an empty list drops the block)
```

The map is a click-to-load placeholder (section 2.7) that keeps its 16/9 ratio (`height m`); nothing loads from
OpenStreetMap until the visitor presses "Load map". The `h2` headings of the details column sit directly under the
page title, so the order holds.

### 6.7 `team`

Category `about`, scope `page`, no layout. Name "Team"; description "The people behind the work, with a note for
people who want to join." Links: `page:careers`.

```
paragraph large                                                        intro.lead [two sentences]
section inner wide, pad l m
  group grid 3, gap l
    x6 group gap xs
      image art:avatar-<n>, aspect 1/1, rounded, size medium, decorative
      heading h2 medium                                                common.name.<n>
      paragraph small muted                                            common.role.<n>
      paragraph small                                                  people.<n>.bio [one sentence]
section pad xl m, bg surface                                           (join)
  heading h2                                                           join.title "Work with us"
  paragraph                                                            join.text [one sentence]
  button fill -> page:careers                                          join.button "See open roles"
```

### 6.8 `faq`

Category `about`, scope `page`, no layout. Name "Questions and answers"; description "Questions grouped by topic,
with a way to ask your own." Links: `page:contact`.

```
paragraph large                                                        intro.lead [one sentence]
x3 (topic <n>)
  heading h2                                                           topic.<n>.title "Getting started" / "Billing" / "Privacy and data"
  extra-blocks/accordion (faqSchema on the first only: one FAQPage per page)
    x4, x3, x3 extra-blocks/accordion-item title                       topic.<n>.item.<m>.q
      paragraph                                                        topic.<n>.item.<m>.a
    fallback: heading h3 medium and paragraph per item
section pad xl m, bg surface                                           (ask)
  heading h2                                                           ask.title "Still have a question?"
  paragraph                                                            ask.text [one sentence]
  button fill -> page:contact                                          ask.button "Ask us"
```

### 6.9 `portfolio-grid`

Category `portfolio`, scope `page`, layout `full-width`. Name "Portfolio"; description "A grid of projects with
short descriptions, each linking to a case study." Links: `page:case-study`, `page:contact`.

```
section pad xl m                                                       (intro)
  heading h1 xx-large                                                  intro.title "Selected work"
  paragraph large muted                                                intro.text [one sentence]
section inner wide, pad l m
  group grid 3, gap l
    x6 group gap xs
      image art:project-<n>, aspect 4/3, linkTo custom -> page:case-study, alt project.<n>.title
      heading h2 medium: link -> page:case-study                       project.<n>.title "Harbour bakery", then [two or three words]
      paragraph small muted                                            project.<n>.tags [disciplines, "Brand · Website"]
the blocks of pattern cta-split                                        cta.title "Have a project in mind?", cta.text, cta.button "Start a conversation" -> page:contact
```

### 6.10 `case-study`

Category `portfolio`, scope `page`, layout `full-width`. Name "Case study"; description "One project from brief
to results, with images and a client quote." Links: `page:work`.

```
cover art:project-1, overlay contrast, overlayOpacity 65, minHeight 75vh, contentPosition bottom-start
  paragraph small, className eyebrow                                   hero.eyebrow "Case study"
  heading h1 huge                                                      hero.title "A new look for a harbour bakery"
  paragraph large                                                      hero.text [one sentence: what was made for whom]
section inner wide, pad l m                                            (facts)
  columns [1,1,1,1] stack tablet
    x4 column
      paragraph small muted                                            facts.<n>.label "Client" / "Year" / "Role" / "Scope"
      paragraph                                                        facts.<n>.value [short value]
section pad l m                                                        (brief)
  heading h2                                                           brief.title "The brief"
  paragraph x2                                                         brief.text.<n> [three sentences each]
section inner wide, pad xl m, bg surface                               (approach)
  columns [1,1] center
    column
      image art:card-7, aspect 4/3, rounded
    column
      heading h2                                                       approach.title "Our approach"
      paragraph                                                        approach.text [three sentences]
      list x3                                                          approach.item.<n>
section inner wide, pad xl m
  gallery columns 2, crop, items art:project-2 to art:project-5
section inner wide, pad l m                                            (results)
  heading h2 center                                                    results.title "Results"
  group grid 3, gap l
    x3 group
      paragraph xx-large, center                                       results.<n>.value "+40%" / "2 weeks" / "4.8 of 5"
      paragraph center muted                                           results.<n>.label [what was measured]
the blocks of pattern testimonial-single                               quote.text, quote.cite
section pad xl m, bg surface                                           (next)
  heading h2 center                                                    next.title "See more work"
  button fill, center -> page:work                                     next.button "All projects"
```

### 6.11 `blog-post-hero`

Category `blog`, scope `post`, no layout. Name "Post with a large image"; description "A long post that opens with
a lead and a wide image, with a pull quote and a gallery." Links: none. The single view prints the title, date
and featured image; the wide image below is part of the story.

```
paragraph large                                                        lead [two sentences that set up a trip along the coast]
image art:post-1, wide, caption                                        image.caption [one short line]
heading h2                                                             part1.title [a section heading]
paragraph x2                                                           part1.text.<n> [three or four sentences each]
quote variant pull                                                     pull.quote [one sentence from the post]
heading h2                                                             part2.title
paragraph                                                              part2.text.1
gallery columns 2, crop, items art:post-2, art:post-3, caption         gallery.caption [one line]
paragraph                                                              part2.text.2
heading h2                                                             end.title "What I would do differently"
paragraph                                                              end.text [three sentences]
```

### 6.12 `restaurant-menu`

Category `food`, scope `page`, layout `full-width`. Name "Restaurant menu"; description "Your menu by course with
prices, photos of dishes and a booking link." Links: `page:contact`.

```
cover art:hero-4, overlay contrast, overlayOpacity 65, minHeight 50vh, contentPosition center
  heading h1 huge, center                                              hero.title "Menu"
  paragraph large, center                                              hero.text [one sentence: seasonal, from nearby farms, changes monthly]
section pad l m
  paragraph center muted                                               intro.text [served Tuesday to Saturday from 17:00]
x4 section pad l m (bg surface on the second and fourth)               (course <n>)
  heading h2 center                                                    course.<n>.title "Starters" / "Mains" / "Desserts" / "Drinks"
  table headRow false, colAlign [start, end], className menu-table
    x4, x4, x3, x4 rows
      cell 1: bold course.<n>.dish.<m>.name, hardBreak, course.<n>.dish.<m>.text
      cell 2:                                                          course.<n>.dish.<m>.price ("145 kr" in sv, "€14" in en)
  after courses 1 and 2: gallery columns 3, crop, items art:dish-1 to -3, then art:dish-4 to -6
section pad l m
  paragraph small center muted                                         note.text [prices include VAT; ask us about allergies; (v) marks vegetarian dishes]
the blocks of pattern cta-banner                                       book.title "Book a table", book.text, book.button "Book a table" -> page:contact
```

### 6.13 `event`

Category `events`, scope `page`, layout `full-width`. Name "Event"; description "A page for a conference or
festival: countdown, about, speakers, programme, venue and tickets." Links: `page:register`, `page:schedule`,
`page:venue`.

```
cover art:hero-5, overlay contrast, overlayOpacity 65, minHeight 75vh, contentPosition center-start
  paragraph, className eyebrow                                         hero.eyebrow "Two days · One venue · 30 talks"
  heading h1 huge                                                      hero.title "Two days for people who make things"
  paragraph large                                                      hero.text [one sentence]
  button fill -> page:register                                         hero.primary "Get tickets"
  button outline -> page:schedule                                      hero.secondary "See the programme"
section pad l m, bg surface                                            (countdown)
  extra-blocks/countdown target +90d 09:00, label                      countdown.label "Doors open in"
                         expiredText                                   countdown.expired "We are open. See you inside."
    fallback: paragraph large, center                                  countdown.fallback "Doors open at 09:00 on day one."
section inner wide, pad xl m                                           (about)
  columns [3,2] stack tablet
    column
      heading h2                                                       about.title "What to expect"
      paragraph x2                                                     about.text.<n>
    column
      list x4                                                          about.fact.<n> [two days of talks and workshops; 30 speakers; lunch included; talks in English]
section inner wide, pad xl m                                           (speakers)
  heading h2 center                                                    speakers.title "Speakers"
  group grid 3, gap m
    x6 group gap xs
      image art:avatar-<n>, aspect 1/1, rounded, size medium, decorative
      heading h3 medium                                                common.name.<n>
      paragraph small muted                                            speakers.<n>.topic [talk title]
section inner wide, pad xl m, bg surface                               (programme)
  heading h2                                                           programme.title "Day one at a glance"
  table headRow, striped, colAlign [start, start]
    head row                                                           programme.head.time "Time", programme.head.session "Session"
    x6 rows: "09:00", "09:30", "10:30", "12:00", "13:00", "15:00" |    programme.row.<n> [session]
  button outline -> page:schedule                                      programme.button "Full programme"
section inner wide, pad xl m                                           (venue)
  columns [1,1] center
    column
      image art:card-8, aspect 4/3, rounded
    column
      heading h2                                                       venue.title "The venue"
      paragraph                                                        venue.text [two sentences]
      button link -> page:venue                                        venue.button "Getting there"
section inner wide, pad xl m, bg surface                               (tickets)
  heading h2 center                                                    tickets.title "Tickets"
  extra-blocks/pricing plans x2, the second highlighted, buttonHref page:register
    keys                                                               tickets.plan.<n>.name ("Day pass" / "Full pass"), .price, .period,
                                                                       .description, .feature.<m> x3, .button "Buy ticket"
    badge on plan 2                                                    tickets.plan.2.badge "Best value"
    fallback: columns [1,1] with two plan columns as in pattern pricing-columns, same keys
section inner wide, pad l m                                            (sponsors)
  paragraph small center muted                                         sponsors.title "With support from"
  group row, justify center, gap l: x4 image art:logo-<n>, size medium, alt sponsors.alt "Sponsor logo"
```

### 6.14 `coming-soon`

Category `utility`, scope `page`, layout `landing`. Name "Coming soon"; description "A full-screen page for a site
that is not open yet, with an email signup." Links: none. The maintenance plugin can show a page made from it.

```
cover art:hero-6, overlay contrast, overlayOpacity 65, minHeight 100vh, contentPosition center
  site-logo width 80, fallbackToTitle
  heading h1 huge, center                                              title "Something new is on its way"
  paragraph large, center                                              text [one sentence: we open soon, leave your email]
  newsletter/signup layout inline
    fallback: button outline, center -> mailto:hello@example.com       fallback "Email us"
```

### 6.15 `resume`

Category `personal`, scope `page`, no layout. Name "Résumé"; description "Your experience, education, skills and
languages on one page." Links: `page:contact`.

```
columns [1,3] center                                                   (intro)
  column
    image art:avatar-1, aspect 1/1, rounded, size medium
  column
    paragraph large                                                    intro.lead [two sentences: role, years of experience, what you look for]
    button fill -> page:contact                                        intro.button "Get in touch"
heading h2                                                             experience.title "Experience"
x3 columns [1,3]
  column
    paragraph small muted                                              experience.<n>.when "2022 to now" / "2018 to 2022" / "2015 to 2018"
  column
    heading h3 medium                                                  experience.<n>.role [job title]
    paragraph small muted                                              experience.<n>.place [kind of employer, city]
    paragraph                                                          experience.<n>.text [two sentences]
heading h2                                                             education.title "Education"
x2 columns [1,3]: paragraph small muted, heading h3 medium, paragraph small muted
                                                                       education.<n>.when / .degree / .school
heading h2                                                             skills.title "Skills"
columns [1,1]
  column: list x4                                                      skills.left.<n>
  column: list x4                                                      skills.right.<n>
heading h2                                                             languages.title "Languages"
table headRow false, colAlign [start, start], x3 rows                  languages.<n>.name / languages.<n>.level ("Swedish" / "Native")
```

### 6.16 `nonprofit-donate`

Category `nonprofit`, scope `page`, layout `full-width`. Name "Donate"; description "A fundraising page with your
goal, what a gift does and the ways to give." Links: none outside the page.

```
cover art:hero-7, overlay contrast, overlayOpacity 65, minHeight 75vh, contentPosition center-start
  heading h1 huge                                                      hero.title "Help us plant 10,000 trees this year"
  paragraph large                                                      hero.text [one sentence]
  button fill -> #give                                                 hero.primary "Give now"
  button outline -> #impact                                            hero.secondary "See our impact"
section #impact inner wide, pad xl m
  heading h2 center                                                    impact.title "What your gift does"
  extra-blocks/counter items x3: value 6420 / 38 / 112, label          impact.item.<n>.label "trees planted" / "schools taking part" / "volunteers"
    fallback: the blocks of pattern numbers                            impact.item.<n>.value "6,420" / "38" / "112"
section inner wide, pad xl m, bg surface                               (story)
  columns [1,1] center
    column
      image art:card-9, aspect 4/3, rounded
    column
      heading h2                                                       story.title "Why trees"
      paragraph x2                                                     story.text.<n>
section #give inner wide, pad xl m
  heading h2 center                                                    give.title "Ways to give"
  columns [1,1,1] gap m, stack tablet
    x3 column pad m m, bg surface
      heading h3                                                       give.<n>.title "Give once" / "Give monthly" / "Volunteer"
      paragraph                                                        give.<n>.text [two sentences]
      button fill -> mailto:hello@example.com                          give.<n>.button "Give" / "Start monthly" / "Sign up"
section pad xl m                                                       (where)
  heading h2                                                           where.title "Where the money goes"
  table headRow, colAlign [start, end]
    head row                                                           where.head.use "Use", where.head.share "Share"
    x4 rows                                                            where.row.<n> [use] | "70%", "15%", "10%", "5%"
  paragraph small muted                                                where.note [one sentence: accounts are audited every year]
the blocks of pattern testimonial-single                               quote.text, quote.cite
```

### 6.17 `course`

Category `education`, scope `page`, layout `full-width`. Name "Course"; description "A course page with what
people learn, the plan week by week, the teacher and how to enrol." Links: `page:contact`.

```
section inner wide, pad xl m, bg surface                               (hero)
  columns [1,1] center, stack tablet
    column
      paragraph small muted, className eyebrow                         hero.eyebrow "Online course · 6 weeks"
      heading h1 xx-large                                              hero.title "Photography for beginners"
      paragraph large muted                                            hero.text [one sentence]
      button fill -> #enrol                                            hero.primary "Enrol"
      button link -> #syllabus                                         hero.secondary "See the plan"
    column
      image art:card-3, aspect 4/3, rounded
section pad xl m                                                       (learn)
  heading h2                                                           learn.title "What you will learn"
  extra-blocks/icon-list columns 2, items x6 icon check-circle, text   learn.item.<n>
    fallback: list x6                                                  learn.item.<n>
section #syllabus pad xl m, bg surface
  heading h2                                                           syllabus.title "Week by week"
  extra-blocks/accordion style boxes
    x6 extra-blocks/accordion-item title                               syllabus.week.<n>.title "Week 1: Light" ...
      paragraph                                                        syllabus.week.<n>.text [two sentences]
    fallback: x6 heading h3 medium, paragraph
section inner wide, pad xl m                                           (teacher)
  columns [1,3] center
    column
      image art:avatar-3, aspect 1/1, rounded, size medium, decorative
    column
      heading h2                                                       teacher.title "Your teacher"
      heading h3 medium                                                common.name.3
      paragraph                                                        teacher.text [two sentences]
section pad l m                                                        (details)
  heading h2                                                           details.title "Course details"
  table headCol, colAlign [start, start], x4 rows                      details.<n>.label "Length" / "Format" / "Level" / "Price", details.<n>.value
section #enrol: the blocks of pattern cta-banner                       enrol.title "Places are limited", enrol.text, enrol.button "Ask for a place" -> page:contact
```

### 6.18 `careers`

Category `business`, scope `page`, no layout. Name "Careers"; description "Why work with you, the open roles and
how hiring works." Links: none (applications go to `mailto:jobs@example.com`).

```
paragraph large                                                        intro.lead [two sentences]
section inner wide, pad l m, bg surface                                (why)
  heading h2                                                           why.title "Why work here"
  columns [1,1,1]
    x3 column: heading h3, paragraph                                   why.item.<n>.title, why.item.<n>.text
heading h2                                                             roles.title "Open roles"
x3 (with spacer s between)
  group gap xs, pad m m, bg surface
    heading h3                                                         roles.<n>.title [role]
    paragraph small muted                                              roles.<n>.meta "Full time · Remote or office"
    paragraph                                                          roles.<n>.text [two sentences]
    button outline -> mailto:jobs@example.com                          roles.<n>.button "Apply"
heading h2                                                             process.title "How hiring works"
list (ordered) x4                                                      process.step.<n>
paragraph                                                              open.text [one sentence: no role fits? send an open application]
button link -> mailto:jobs@example.com                                 open.button "Send an open application"
```

### 6.19 `testimonials`

Category `business`, scope `page`, no layout. Name "Testimonials"; description "Client quotes with ratings, a few
numbers and a call to action." Links: `page:contact`.

```
paragraph large                                                        intro.lead [one sentence]
extra-blocks/testimonials wide, layout grid, columns 2
  items x6: quote                                                      quotes.<n>.quote [one or two sentences]
            name                                                       common.name.<n>
            role                                                       quotes.<n>.role [role, kind of business]
            mediaId art:avatar-<n>, rating 5 (4 on the fifth)
  fallback: group grid 2, gap l, wide
    x6 quote: body quotes.<n>.quote, cite common.name.<n> ", " quotes.<n>.role
the blocks of pattern numbers                                          numbers.item.<n>.value, numbers.item.<n>.label
the blocks of pattern cta-split                                        cta.title, cta.text, cta.button "Talk to us" -> page:contact
```

### 6.20 `thank-you`

Category `utility`, scope `page`, layout `landing`. Name "Thank you"; description "A short page to send people to
after a form, with a way back." Links: `page:home`.

```
section minHeight 100vh, vAlign center, pad xl m
  heading h1 xx-large, center                                          title "Thank you"
  paragraph large, center                                              text "We have your message and will reply within two working days."
  button fill, center -> page:home                                     button "Back to the home page"
```

### 6.21 Thumbnails

`e2e/screenshots/templates.spec.ts` activates forms, extra-blocks and newsletter (so the thumbnails show the
plugin blocks, not their fallbacks), creates a page from each template in `base` with the demo site, opens it at
1280 x 800, takes the top of the page and writes `templates/pages/thumbnails/<slug>.jpg` at 640 px wide
(17.1). Scope `post` templates are shot as posts. That makes 21 thumbnails, `privacy-policy` included. The spec
never clicks an embed or a map, so a template that shows one shows its click-to-load placeholder (section 2.7),
never a map or a player, and the run makes no outside requests.

### 6.22 `privacy-policy`

Template 21. Category `utility`, scope `page`, no layout. Name "Privacy policy"; description "A plain privacy
policy to start from, with the parts to fill in marked in square brackets. Adapt it to your site before you
publish it." Links: none.

Its id is `core:privacy-policy`, like the pattern of section 5.12, which holds the same blocks; templates and
patterns are separate registries (10.2, 10.3). The starter sites build their privacy page from this template
(section 7), and Settings > Privacy inserts the pattern. Its content keys are `common.privacy.*` in the `common`
group, not `tpl.privacy-policy.*`, so one set of strings serves all three; the group `page-privacy-policy` holds
only `tpl.privacy-policy.name` and `.description`.

Square brackets inside quoted text below are part of the string: they mark what the owner fills in, and every
language keeps them as brackets around translated words. This is also the one text in this file that names real
companies, because a privacy policy has to name the services that receive data: DeepL (machine-translate) and
Anthropic (ai-assistant), next to bracketed fill-ins for the rest.

```
paragraph large                                                        common.privacy.lead "This is a starting point, not a finished policy. Check
                                                                       every section against what this site really collects and which outside
                                                                       services it uses, fill in the parts in square brackets, and delete this
                                                                       paragraph before you publish."
paragraph small muted                                                  common.privacy.updated "Last updated: [date]"
heading h2                                                             common.privacy.who.title "Who we are"
paragraph                                                              common.privacy.who.text "[Name of the person or company], [postal address],
                                                                       [email address]. We are responsible for the personal data this site handles."
heading h2                                                             common.privacy.collect.title "What we collect and why"
list (bullet) x4                                                       common.privacy.collect.item.<n> [one line each: messages sent through a form,
                                                                       to answer them; comments with the name and email given, to show and
                                                                       moderate them; newsletter addresses, to send what was asked for;
                                                                       accounts of the people who edit the site]
heading h2                                                             common.privacy.cookies.title "Cookies"
paragraph                                                              common.privacy.cookies.text [a login cookie for people who edit the site only;
                                                                       a cookie that remembers the visitor's cookie choice when the banner is on;
                                                                       statistics only with consent]
paragraph                                                              common.privacy.cookies.embeds "Videos, music and maps from other services stay
                                                                       switched off until you click them. When you do, that service receives your IP
                                                                       address and may set its own cookies."
heading h2                                                             common.privacy.services.title "Outside services"
paragraph                                                              common.privacy.services.text "We use these services to run the site, and each
                                                                       gets only what its task needs. [Delete the lines that do not apply.]"
list (bullet) x5                                                       common.privacy.services.item.<n>
                                                                       "Sending email: [provider], for replies and newsletters" /
                                                                       "Translation: DeepL, which receives the text we choose to translate" /
                                                                       "Writing help: Anthropic, which receives text and images an editor sends to
                                                                       the writing assistant" /
                                                                       "Newsletter: [provider], which keeps the addresses of subscribers" /
                                                                       "Statistics: [Plausible, Matomo or Google Analytics], only with your consent"
heading h2                                                             common.privacy.keep.title "How long we keep it"
paragraph                                                              common.privacy.keep.text [form messages for a bracketed number of months;
                                                                       newsletter addresses until the person unsubscribes; comments while they
                                                                       are published]
heading h2                                                             common.privacy.requests.title "Your data on request"
paragraph                                                              common.privacy.requests.text "Write to the address under Contact and say whether
                                                                       you want a copy of the data we hold about you or want it deleted. We email
                                                                       you a link to confirm the request, then send the copy or confirm the deletion
                                                                       within a month."
heading h2                                                             common.privacy.rights.title "Your rights"
paragraph                                                              common.privacy.rights.text [the right to see, correct and delete your data
                                                                       and to object to its use, and to complain to the data protection authority,
                                                                       named per language (section 9.3)]
heading h2                                                             common.privacy.contact.title "Contact"
paragraph                                                              common.privacy.contact.text "Questions about this policy or your data: [email
                                                                       address]."
```

The lead is the first block so nobody publishes the text without seeing that it needs work. The page title and
slug for this text, when a starter or Settings > Privacy creates the page, are `common.privacy.page` "Privacy
policy" and `common.privacy.slug` "privacy". The "Your data on request" topic describes the confirm-by-email flow of
Tools > Privacy (PLAN 13.12), and the cookies topic names the click-to-load embeds of section 2.7.

## 7. The six starter sites

Folders `templates/starters/<slug>/` with `starter.json` (`StarterFile`, 10.5) and `screenshot.jpg`. Keys are
relative to `starter.<slug>.` in the group `starter-<slug>`, except `common.*` and `tpl.*` keys, which come from
the templates a page uses. `name`, `description` and every page `title` and `slug` are markers; a translated slug
must already be in the form `slugify()` gives (11.5), which the i18n check enforces (section 9.3).

Shared by all six:

- A starter's front page has the key `home`, so `page:home` links resolve to it. `blog` has no front page (its
  home lists posts), so `page:home` there gives `/` (10.6).
- Menu items: a page key gives `{page: <key>}` (label: the page title); "home (`menu.home`)" gives `{home: true,
  label: {"$t": "menu.home"}}`, which works with or without a `home` page.
- Under `page.<key>.`, `title` and `slug` are the page's own title and slug, so content keys never use those two
  names directly under the page: the home heading is `page.home.hero.title`, not `page.home.title`.
- Page titles and slugs are the keys `page.<key>.title` and `page.<key>.slug`; the tables below give the English.
- A `privacy` page (`privacy: true`, title `common.privacy.page` "Privacy policy", slug `common.privacy.slug`
  "privacy") made from template `core:privacy-policy` (section 6.22). The import sets `privacy_page_group` to it
  when that option is empty (10.5). Every starter's `footer` menu links it.
- Social menu items are `{custom: "#", label: <service name key>}`, to be filled in by the owner.
- `options.comments_default_open` is false except in `blog`.
- Every image takes its alt from a key (`art.<name>`, or the key the outline names) or is `decorative`, by the
  rules of section 1.3; covers follow the overlay rule and pages the heading rule of section 6.
- Maps on the `contact` pages (from `core:contact`) and the event `venue` page are click-to-load placeholders
  (section 2.7); importing a starter loads nothing from OpenStreetMap.

The privacy text (keys in `common`) lives in template `privacy-policy`, section 6.22. Its topics are `who`,
`collect`, `cookies` (which names the click-to-load embeds), `services` (outside services such as mail sending,
DeepL, Anthropic, a newsletter service and statistics, each a line to keep or delete), `keep`, `requests` (how to
ask for a copy of your data or its deletion), `rights` and `contact`, after a lead that says the text is a starting
point to adapt.

### 7.1 `business` (theme `harbor`)

Name "Business"; description "A site for a local firm: services, team, news and a contact form." Recommended
plugins `forms`, `seo`. The sample firm is a small accounting office.

| Setting | Value |
|---|---|
| `themeSettings` | none (harbor's defaults) |
| `options` | `site_tagline` `tagline` "Bookkeeping and advice for small businesses", `posts_per_page` 9 |

Pages:

| Key | Title, slug | Source | Flags |
|---|---|---|---|
| `home` | `page.home.title` "Home", "home" | `core:business-home` | front |
| `services` | "Services", "services" | `core:services` | |
| `about` | "About us", "about" | `core:about` | |
| `team` | "Team", "team" | `core:team` | parent `about` |
| `careers` | "Careers", "careers" | `core:careers` | parent `about` |
| `contact` | "Contact", "contact" | `core:contact` | |
| `blog` | "News", "news" | `blocks: []` | postsPage |
| `privacy` | common | `core:privacy-policy` | privacy |

Demo posts (category `category.news` "News"):

| # | Title | Featured | Days ago | Tags | Body |
|---|---|---|---|---|---|
| 1 | "Five things to sort out before the year ends" | `art:post-1` | 3 | `tag.tax`, `tag.planning` | lead, h2, two paragraphs, a list of five, closing paragraph |
| 2 | "New opening hours from March" | `art:post-2` | 12 | `tag.office` | lead, paragraph, a `menu-table` of hours, paragraph |
| 3 | "Welcome to Sofia, our new adviser" | `art:avatar-3` | 30 | `tag.team` | lead, two paragraphs, a quote from Sofia |

Post keys are `post.<n>.title`, `.excerpt`, `.lead`, `.h2`, `.text.<m>`, `.list.<m>`, `.quote`, `.cite`.

Menus:

| Location | Items |
|---|---|
| `primary` | home (`menu.home` "Home"), `services`, `about` (children `team`, `careers`), `blog`, `contact` |
| `footer` | `privacy`, `contact` |
| `topbar` | custom `mailto:hello@example.com` (`menu.email` "hello@example.com"), custom `tel:+00123456789` ("+00 123 456 789") |
| `social` | `menu.linkedin` "LinkedIn", `menu.facebook` "Facebook" |

Parts: none (the theme's). Import creates 8 pages, 3 posts, 1 category, 4 tags, 4 menus and the art they use.

### 7.2 `agency` (theme `studio`)

Name "Agency"; description "A studio site with selected work, a case study, services and a contact form."
Recommended plugins `forms`, `seo`.

| Setting | Value |
|---|---|
| `themeSettings` | none (studio's defaults: split header, dark footer) |
| `options` | `site_tagline` `tagline` "Brand and web design for small teams" |

Pages:

| Key | Title, slug | Source | Flags |
|---|---|---|---|
| `home` | "Home", "home" | blocks below, layout `full-width` | front |
| `work` | "Work", "work" | `core:portfolio-grid` | |
| `case-study` | "Harbour bakery", "harbour-bakery" | `core:case-study` | parent `work` |
| `services` | "Services", "services" | `core:services` | |
| `contact` | "Contact", "contact" | `core:contact` | |
| `privacy` | common | `core:privacy-policy` | privacy |

Home blocks (keys `page.home.*`):

```
section pad 2xl m                                                      (statement)
  heading h1 huge                                                      page.home.hero.title "We design and build websites for small teams."
  paragraph large muted                                                page.home.hero.text [one sentence: a studio of five, brand and web]
  button fill -> page:work                                             page.home.hero.primary "See our work"
  button link -> page:contact                                          page.home.hero.secondary "Start a project"
section inner wide, pad l m                                            (work)
  group grid 2, gap l
    x4 group gap xs
      image art:project-<n>, aspect 4/3, linkTo custom -> page:case-study, alt page.home.project.<n>.title
      heading h2 medium: link -> page:case-study                       page.home.project.<n>.title
      paragraph small muted                                            page.home.project.<n>.tags
  button outline -> page:work                                          page.home.all "All projects"
section inner wide, pad xl m, bg surface                               (services)
  heading h2                                                           page.home.services.title "What we do"
  columns [1,1,1]
    x3 column: heading h3, paragraph                                   page.home.services.<n>.title "Brand" / "Websites" / "Content", .text
  button link -> page:services                                         page.home.services.button "Our services"
the blocks of pattern logo-row                                         page.home.logos.title, page.home.logos.item.<n>.alt
the blocks of pattern testimonial-single                               page.home.quote.text, page.home.quote.cite
section pad xl m, bg accent, text accent-contrast                      (cta)
  heading h2 huge, center                                              page.home.cta.title "Have a project in mind?"
  button outline, center -> page:contact                               page.home.cta.button "Tell us about it"
```

Menus: `primary` work, services, contact; `footer` privacy; `social` `menu.instagram` "Instagram", `menu.linkedin`
"LinkedIn".

Parts: `header`, the blocks of `studio`'s header (section 4.2) with the button `header.cta` "Start a project"
linking `page:contact`. Import creates 6 pages, 3 menus, a header part and the art.

### 7.3 `restaurant` (theme `base`)

Name "Restaurant"; description "A restaurant or café site with the menu, opening hours, the story and a booking
form." Recommended plugin `forms`.

| Setting | Value |
|---|---|
| `themeSettings` | `colorAccent` `#9a3b1f`, `colorAccent2` `#6b7d3a`, `colorSurface` `#f6f1ea`, `fontHeading` `var(--fo-font-old-style)`, `headerLayout` `centered`, `footerBackground` `contrast`, `radius` `4px` |
| `options` | `site_tagline` `tagline` "Seasonal food from nearby farms" |

`#9a3b1f` with white text reaches 6.9:1.

Pages:

| Key | Title, slug | Source | Flags |
|---|---|---|---|
| `home` | "Home", "home" | blocks below, layout `full-width` | front |
| `menu` | "Menu", "menu" | `core:restaurant-menu` | |
| `about` | "Our story", "our-story" | `core:about` | |
| `contact` | "Book and find us", "contact" | `core:contact` | |
| `privacy` | common | `core:privacy-policy` | privacy |

Home blocks:

```
cover art:hero-4, overlay contrast, overlayOpacity 65, minHeight 75vh, contentPosition center
  heading h1 huge, center                                              page.home.hero.title "Food from just down the road"
  paragraph large, center                                              page.home.hero.text [one sentence: small restaurant, five evenings a week]
  buttons center
    button fill -> page:contact                                        page.home.hero.primary "Book a table"
    button outline -> page:menu                                        page.home.hero.secondary "See the menu"
the blocks of pattern text-intro                                       page.home.intro.eyebrow, .title, .text
section inner wide, pad xl m, bg surface                               (dishes)
  heading h2 center                                                    page.home.dishes.title "On the menu now"
  columns [1,1,1]
    x3 column
      image art:dish-<n>, aspect 1/1, rounded
      heading h3                                                       page.home.dishes.<n>.title
      paragraph small muted                                            page.home.dishes.<n>.text
  button outline, center -> page:menu                                  page.home.dishes.button "Full menu"
section inner wide, pad xl m                                           (hours)
  columns [1,1] center
    column
      heading h2                                                       page.home.hours.title "Opening hours"
      table headRow false, colAlign [start, end], className menu-table
        x4 rows                                                        page.home.hours.<n>.day / page.home.hours.<n>.time
    column
      image art:card-6, aspect 4/3, rounded
the blocks of pattern testimonial-single                               page.home.quote.text, .cite
the blocks of pattern cta-banner                                       page.home.cta.title "Book a table", .text, .button -> page:contact
```

Menus: `primary` home (`menu.home`), menu, about, contact; `footer` privacy; `social` Instagram, Facebook. No
posts. Import creates 5 pages, 3 menus and the art.

### 7.4 `blog` (theme `journal`)

Name "Blog"; description "A personal blog with eight sample posts, an about page and a contact form." Recommended
plugins `seo`, `share`, `toc`. The front page lists posts: the starter has no `front` page, so "Set the home page"
sets `front_page = 'posts'` (10.5).

| Setting | Value |
|---|---|
| `themeSettings` | none (journal's defaults) |
| `options` | `site_tagline` `tagline` "Notes on walking, cooking and the North", `posts_per_page` 10, `comments_default_open` true |

Pages: `about` ("About", `core:about`), `contact` ("Contact", `core:contact`), `privacy` (`core:privacy-policy`).

Demo posts (categories `category.walks` "Walks", `category.kitchen` "Kitchen", `category.notes` "Notes"):

| # | Title | Category | Featured | Days ago | Tags | Body |
|---|---|---|---|---|---|---|
| 1 | "Three days on the coastal path" | Walks | `art:post-1` | 2 | `tag.coast`, `tag.autumn` | the outline of `blog-post-hero` (section 6.11) with keys `post.1.*` |
| 2 | "Rye bread that forgives mistakes" | Kitchen | `art:post-2` | 6 | `tag.baking` | lead, ingredients list, ordered list of steps, closing paragraph |
| 3 | "Why I stopped counting steps" | Notes | `art:post-3` | 11 | `tag.habits` | lead, two h2 sections of two paragraphs |
| 4 | "Packing for wet weather" | Walks | `art:post-4` | 17 | `tag.gear`, `tag.autumn` | lead, a list of ten, a quote, paragraph |
| 5 | "Soup for a cold week" | Kitchen | `art:post-5` | 25 | `tag.winter` | lead, ingredients list, ordered steps |
| 6 | "A year of morning walks" | Notes | `art:post-6` | 34 | `tag.habits` | lead, three short h2 sections |
| 7 | "Mushroom season, carefully" | Walks | `art:post-7` | 46 | `tag.autumn`, `tag.forest` | lead, an `extra-blocks/alert` (variant `warning`, no title, `body` one paragraph `post.7.alert` "Only eat what you are sure of.") with the fallback `paragraph bold: post.7.alert`, two paragraphs |
| 8 | "Books for long evenings" | Notes | `art:post-8` | 60 | `tag.reading`, `tag.winter` | lead, a list of six titles (invented, with invented authors), paragraph |

Menus: `primary` home (`menu.home` "Home"), about, contact; `footer` privacy; `social` `menu.mastodon`
"Mastodon", `menu.instagram` "Instagram". Parts: none. Import creates 3 pages, 8 posts, 3 categories, 8 tags,
3 menus and the art.

### 7.5 `portfolio` (theme `studio`)

Name "Portfolio"; description "A personal portfolio with projects, a case study, a résumé and a contact form."
Recommended plugin `forms`. The sample owner is an illustrator; the site title stays the one set in the wizard.

| Setting | Value |
|---|---|
| `themeSettings` | `colorAccent` `#c2410c`, `fontHeading` `var(--fo-font-geometric)`, `headingWeight` `700`, `footerBackground` `surface` |
| `options` | `site_tagline` `tagline` "Illustration and design" |

`#c2410c` with white text reaches 5.2:1.

Pages:

| Key | Title, slug | Source | Flags |
|---|---|---|---|
| `home` | "Home", "home" | blocks below, layout `full-width` | front |
| `work` | "Projects", "projects" | `core:portfolio-grid` | |
| `case-study` | "Harbour bakery", "harbour-bakery" | `core:case-study` | parent `work` |
| `about` | "About", "about" | `core:about` | |
| `resume` | "Résumé", "resume" | `core:resume` | |
| `contact` | "Contact", "contact" | `core:contact` | |
| `privacy` | common | `core:privacy-policy` | privacy |

Home blocks:

```
section inner wide, pad 2xl m                                          (intro)
  columns [2,1] center, stack tablet
    column
      paragraph small, className eyebrow                               page.home.hero.eyebrow "Illustrator and designer"
      heading h1 huge                                                  page.home.hero.title "I draw maps, book covers and the odd poster."
      paragraph large muted                                            page.home.hero.text [one sentence]
      button fill -> page:work                                         page.home.hero.primary "See projects"
      button link -> page:contact                                      page.home.hero.secondary "Get in touch"
    column
      image art:avatar-1, aspect 1/1, rounded
section inner wide, pad l m                                            (projects)
  the grid of portfolio-grid (section 6.9) with keys page.home.project.<n>.title (also the image alt) and .tags
the blocks of pattern testimonial-single                               page.home.quote.text, .cite
section pad xl m                                                       (cta)
  heading h2 center                                                    page.home.cta.title "Working on something?"
  button fill, center -> page:contact                                  page.home.cta.button "Write to me"
```

Menus: `primary` work, about, resume, contact; `footer` privacy; `social` Instagram, Mastodon. Parts: `header` as
in `agency` with `header.cta` "Get in touch". Import creates 7 pages, 3 menus, a header part and the art.

### 7.6 `event` (theme `fjord`)

Name "Event"; description "A conference or festival site with the programme, the venue, registration and a
thank-you page." Recommended plugins `forms`, `cookie-consent`.

| Setting | Value |
|---|---|
| `themeSettings` | none (fjord's defaults) |
| `options` | `site_tagline` `tagline` "Two days of talks and workshops by the water" |

Pages:

| Key | Title, slug | Source | Flags |
|---|---|---|---|
| `home` | "Home", "home" | `core:event` | front |
| `schedule` | "Programme", "programme" | blocks below | |
| `venue` | "Venue", "venue" | blocks below | |
| `register` | "Register", "register" | blocks below | |
| `thank-you` | "Thank you", "thank-you" | `core:thank-you` (layout `landing`) | |
| `privacy` | common | `core:privacy-policy` | privacy |

Programme blocks:

```
paragraph large                                                        page.schedule.lead [one sentence: talks in the main hall, workshops need a full pass]
x2 (day <n>)
  heading h2                                                           page.schedule.day.<n>.title "Day one" / "Day two"
  table headRow, striped, colAlign [start, start, start]
    caption                                                            page.schedule.day.<n>.caption
    head row                                                           page.schedule.head.time "Time", .session "Session", .room "Room"
    x7 rows: "09:00" to "16:30" |                                      page.schedule.day.<n>.row.<m>.session | .room
paragraph small muted                                                  page.schedule.note [the programme may still change]
button fill -> page:register                                           page.schedule.button "Register"
```

Venue blocks:

```
paragraph large                                                        page.venue.lead [one sentence: an old harbour warehouse by the water]
image art:card-8, wide, caption                                        page.venue.caption
heading h2                                                             page.venue.address.title "Address"
paragraph: page.venue.address.line_1, hardBreak, .line_2               "Harbour Hall, Example Quay 3" / "000 00 Hometown"
extra-blocks/map wide, height m, title                                 page.venue.map "Map to the venue"
  fallback: none
heading h2                                                             page.venue.travel.title "Getting there"
list x4                                                                page.venue.travel.<n> [train, bus, bike parking, car]
heading h2                                                             page.venue.stay.title "Where to stay"
paragraph                                                              page.venue.stay.text
heading h2                                                             page.venue.access.title "Accessibility"
paragraph                                                              page.venue.access.text [step-free entrance, hearing loop, a quiet room]
```

Register blocks:

```
paragraph large                                                        page.register.lead [one sentence: places are held for seven days until the invoice is paid]
forms/form name register, redirect page:thank-you, privacyLink on
  fields: name (text, required, half), email (email, required, half),
          org (text)                                                   page.register.field.org "Organisation"
          ticket (radio, required)                                     page.register.field.ticket "Ticket", options
                                                                       page.register.field.ticket.<n> "Day pass, day one" / "Day pass, day two" / "Full pass"
          diet (textarea, rows 3)                                      page.register.field.diet "Food allergies or needs"
          consent (consent, required)                                  page.register.field.consent "I agree that you keep my details to run the event."
  submitLabel                                                          page.register.submit "Register"
  fallback: paragraph                                                  page.register.fallback [one sentence: email us to register]
            button fill -> mailto:hello@example.com                    page.register.fallback_button "Email us"
paragraph small muted                                                  page.register.note [one sentence: details are used for this event only]
```

Menus: `primary` home (`menu.home`), schedule, venue, register; `footer` privacy; `social` Mastodon, LinkedIn. No
posts. Import creates 6 pages, 3 menus and the art. The countdown on the home page targets 09:00 ninety days after
the import (`$date`, 10.6).

### 7.7 Screenshots

`e2e/screenshots/starters.spec.ts` starts a fresh server per starter (no `FOLIO_DEMO`), runs the install wizard
with the site title "Birch & Brook", the starter and demo posts ticked, waits for the import job, sets the consent
cookie so the `cookie-consent` banner (activated by the `event` starter) does not cover the page, and shoots the
home page: `templates/starters/<slug>/screenshot.jpg` (1280 wide) and `docs/screenshots/starter-<slug>.jpg`. The
cookie holds a stored "Reject all" for policy version 1 (`folio_consent=0000000000000000.1.00`, the format in
`docs/plugins.md`), so the banner stays closed and no placeholder loads: any embed or map in a shot is its
click-to-load placeholder (section 2.7), and the run makes no outside requests.

## 8. Art

### 8.1 What it is

Every image that templates, patterns and starter sites bring is an abstract SVG in `templates/art/`, drawn by
`scripts/gen-art.mjs` from `templates/art/art.json` (10.6). No photographs, people, faces, hands, animals,
letters, numbers, logos or brands. Imported art is rasterized to JPEG at the SVG's width (at most 1920 px) and
tagged `media.meta.core.art`, so a second import reuses it. The import (W11, `server/src/templates/`) also sets
the media focal point (`focal_x`, `focal_y`, 13.6) from the piece's `focal` in `art.json`, and the centre when a
folder's art has no `art.json` entry, so covers and cropped images keep the subject in view (section 2.6).

### 8.2 Palettes

Five colours each, listed as background, then four from light to dark:

| Palette | Colours |
|---|---|
| `dawn` | `#fde8d7` `#f6b38e` `#e07a5f` `#8d5a97` `#3d405b` |
| `sea` | `#e0f2f1` `#80cbc4` `#26a69a` `#00695c` `#263238` |
| `forest` | `#e8efe3` `#a3b18a` `#588157` `#3a5a40` `#1f2d1c` |
| `ember` | `#fff3e0` `#ffb74d` `#f57c00` `#bf360c` `#3e2723` |
| `slate` | `#eceff1` `#b0bec5` `#78909c` `#455a64` `#1c262b` |
| `berry` | `#fce4ec` `#f48fb1` `#c2185b` `#6a1b4d` `#2b0f1f` |
| `sand` | `#f5efe6` `#e3d5b8` `#c9a96e` `#8a6d3b` `#3b2f1e` |
| `night` | `#1a1f36` `#2e3a6e` `#4f6db8` `#9fb4ff` `#f0e6c8` |

### 8.3 Motifs

| Motif | Drawing | Focal point (`focal`) |
|---|---|---|
| `waves` | a vertical background gradient, then 5 to 7 bands from top to bottom, each a closed path along a sum of two sines with random phase and amplitude, filled with the palette from light to dark | centre |
| `ridges` | a sky gradient, a circle for a low sun or moon, then 4 to 6 mountain silhouettes (paths through 12 to 20 random points, smoothed with quadratic curves), lighter as they recede | the centre of the sun or moon |
| `orbits` | a flat background, 6 to 10 circles and arcs around two or three centres, stroked or filled with low opacity | the mean of the two or three centres |
| `grid` | a 6 x 4 (or 4 x 4 for squares) grid of tiles, each a square, a circle, a half circle or a quarter circle in a palette colour, chosen by the seed | centre |
| `blobs` | 5 to 8 overlapping ellipses with radial gradients and 0.6 to 0.9 opacity, some rotated | the mean of the ellipse centres, weighted by area |
| `stripes` | 9 to 15 diagonal bands at one angle between 20 and 70 degrees, varied widths | centre |
| `dots` | a field of circles on a jittered grid whose radius grows along one diagonal | two thirds of the way along that diagonal, towards the largest dots |
| `plate` | a plate seen from above (two concentric circles with a soft shadow), with 3 to 6 organic shapes on it and a few small dots, on a table colour from the palette | centre (the plate's centre) |
| `portrait` | a placeholder for a person without a face: a background colour, an arch or circle for the head and a rounded shape for the shoulders, two palette colours, no features | the centre of the head |
| `mark` | an abstract logo: two or three of circle, square, triangle and quarter circle combined, in one or two colours, centred on a light background; no letters | centre |

### 8.4 The list

| Name | Size | Motif | Palette | Seed | English alt (`art.<name>`) | Used by |
|---|---|---|---|---|---|---|
| `hero-1` | 1920 x 1080 | ridges | sea | 101 | "Layered blue-green hills under a pale sky" | hero-cover, business-home |
| `hero-2` | 1600 x 1200 | blobs | dawn | 102 | "Soft overlapping shapes in peach and violet" | hero-split, landing-product |
| `hero-3` | 1920 x 1080 | waves | sand | 103 | "Sand-coloured waves in layers" | about |
| `hero-4` | 1920 x 1080 | blobs | ember | 104 | "Warm orange and brown shapes on cream" | restaurant-menu, restaurant |
| `hero-5` | 1920 x 1080 | orbits | night | 105 | "Blue circles and arcs on a dark background" | event |
| `hero-6` | 1920 x 1080 | waves | dawn | 106 | "Peach and violet waves at dusk" | coming-soon |
| `hero-7` | 1920 x 1080 | ridges | forest | 107 | "Green hills in layers" | nonprofit-donate |
| `card-1` to `card-3` | 1200 x 900 | grid, stripes, dots | sea, slate, berry | 201 to 203 | "A grid of teal shapes", "Grey-blue diagonal stripes", "Pink dots growing in size" | features-three, landing-product, services, business-home (`card-2`), course (`card-3`) |
| `card-4` | 1200 x 900 | grid | dawn | 204 | "A grid of warm shapes" | features-alternating, landing-product |
| `card-5` | 1200 x 900 | orbits | sea | 205 | "Teal circles" | features-alternating |
| `card-6` | 1200 x 900 | ridges | sand | 206 | "Sandy hills" | contact-details, restaurant |
| `card-7` | 1200 x 900 | blobs | slate | 207 | "Grey shapes overlapping" | case-study |
| `card-8` | 1200 x 900 | waves | night | 208 | "Dark blue water at night" | event, event starter |
| `card-9` | 1200 x 900 | ridges | forest | 209 | "Rows of green hills" | nonprofit-donate |
| `project-1` to `project-6` | 1600 x 1200 | grid, orbits, stripes, blobs, dots, waves | ember, berry, sea, forest, slate, ember | 301 to 306 | "Abstract artwork in <colours>" for each | gallery-grid, portfolio-grid, case-study, agency, portfolio, studio's project-grid |
| `avatar-1` to `avatar-6` | 600 x 600 | portrait | dawn, sea, forest, ember, berry, sand | 401 to 406 | "Placeholder portrait in <colour>" for each | team-grid, team, event, resume, course, testimonials, journal's about-author, business post 3 |
| `logo-1` to `logo-6` | 480 x 160 | mark | slate | 501 to 506 | "Placeholder logo" | logo-row, landing-product, event |
| `post-1` to `post-8` | 1600 x 900 | ridges, grid, dots, waves, orbits, ridges, blobs, stripes | sea, sand, slate, slate, ember, dawn, forest, night | 601 to 608 | one line each describing the shapes and colours | blog-post-hero, business and blog posts |
| `dish-1` to `dish-6` | 1200 x 1200 | plate | ember, forest, berry, sand, sea, dawn | 701 to 706 | "Abstract plate of food in <colour>" for each | restaurant-menu, restaurant |

48 pieces. The alt texts describe what the image shows (shapes and colours), not what it stands for.

The pieces whose subject is off centre carry a `focal` other than the centre, worked out from the motif (section
8.3): `hero-1`, `hero-2`, `hero-4`, `hero-5`, `hero-7`, `card-3`, `card-5`, `card-6`, `card-7`, `card-9`,
`project-2`, `project-4`, `project-5`, `avatar-1` to `avatar-6`, `post-1`, `post-3`, `post-5`, `post-6` and
`post-7`. The other 24 stay at `{x: 0.5, y: 0.5}`.

### 8.5 `scripts/gen-art.mjs`

- Plain Node 22 ESM, no dependencies. `node scripts/gen-art.mjs` writes every piece in `art.json`;
  `--only <name>` writes one. It exports `render(entry): string` for `check-templates.mjs` (10.6), and
  `focal(entry): {x: number, y: number}`, the subject's position by the rule of section 8.3 as a share of the
  width and height, rounded to two decimals. `--focal` writes those values into `art.json` (field `focal`, next to
  `name`, `width`, `height`, `motif`, `palette` and `seed`), and `check-templates.mjs` fails when a stored `focal`
  differs from `focal(entry)`.
- Randomness comes only from `mulberry32(seed)`; no `Math.random`, no dates, no environment. Numbers are rounded
  to one decimal and printed with a fixed formatter, so the output is byte-identical on every platform.
- Output is `<svg xmlns="http://www.w3.org/2000/svg" width height viewBox>` using only `defs`,
  `linearGradient`, `radialGradient`, `stop`, `g`, `rect`, `circle`, `ellipse` and `path`, with attributes in a
  fixed order. No `text`, `image`, `use`, `filter`, `style`, `script`, `foreignObject` or outside references.
  The file ends with a newline and stays under 60 KB.
- `check-templates.mjs` also checks that every `art:<name>` in a template, pattern, part or starter is in
  `art.json`, that every piece has an `art.<name>` key in the `common` group, and that every file in
  `templates/art/` is in `art.json`.

## 9. Text keys

### 9.1 Domains and files

| Domain (group) | File | Keys |
|---|---|---|
| `templates` (`common`) | `locales/templates/common/<lang>.json` | `common.name.1` to `.6`, `common.role.1` to `.6`, `common.privacy.*` (the privacy policy of section 6.22: `page`, `slug`, `lead`, `updated`, and `title`, `text` and the items of the topics `who`, `collect`, `cookies` (with `embeds`), `services`, `keep`, `requests`, `rights`, `contact`), `art.<name>` |
| `templates` (`patterns`) | `locales/templates/patterns/<lang>.json` | `pattern.<slug>.name` and `pattern.<slug>.<path>` for the core patterns of section 5 (`pattern.privacy-policy.name` only for 5.12) |
| `templates` (`page-<slug>`) | `locales/templates/page-<slug>/<lang>.json` | `tpl.<slug>.name`, `tpl.<slug>.description`, `tpl.<slug>.<path>`; 21 groups, of which `page-privacy-policy` holds only the name and description |
| `templates` (`starter-<slug>`) | `locales/templates/starter-<slug>/<lang>.json` | `starter.<slug>.name`, `.description`, `.tagline`, `.page.<key>.title`, `.page.<key>.slug`, `.page.<key>.<path>`, `.post.<n>.*`, `.category.<name>`, `.tag.<name>`, `.menu.<item>`, `.header.cta` |
| `theme.<id>` | `themes/<id>/i18n/<lang>.json` | `manifest.*`, `areas.*`, `layouts.*`, `menus.*`, `palette.*`, `fonts.*`, `sizes.*`, `sections.*`, `settings.*`, `part.<area>.*`, `pattern.<slug>.*` |
| `site` | `locales/site/<lang>.json` | the view strings of section 3.3 (`skip_to_content`, `notice.untranslated`, `post.*`, `pagination.*`, `archive.empty`, `search.*`, `not_found.*`, `comments.*`, `password.title`); the strings core blocks show visitors: `embed.*` (section 2.7), `nav.toggle` "Menu" and `languages.label` "Language" (section 2.5) |
| `plugin.<id>` | `plugins/<id>/i18n/<lang>.json` | patterns a plugin ships, `pattern.<slug>.*` (extra-blocks, `docs/plugins.md`) |

The groups split the `templates` domain into files so parallel work never edits the same file (10.6); at runtime
all groups merge into one `templates` catalog.

The `common` group is not only for templates and starters: core reads `common.privacy.*` when Settings > Privacy
creates the privacy page from pattern 5.12 (PLAN 10.3, 13.12), on a site that never imported a starter. Its five
language files ship complete in v1 for that reason.

### 9.2 Paths

- Lowercase, dot-separated segments of `[a-z0-9_-]`. Numbered items are 1-based (`item.1`).
- The segment after the prefix names the section of the outline (`hero`, `features`, `faq`), then the role:
  `title` (heading), `text` (paragraph), `lead` (opening paragraph), `eyebrow`, `primary` and `secondary`
  (buttons), `button`, `item.<n>` (list or repeated group), `q` and `a` (questions and answers), `alt`, `caption`,
  `label`, `value`.
- A pattern's own name is `pattern.<slug>.name` and a template's `tpl.<slug>.name`; content keys never use
  `name` or `description` at the top level. In starters, `page.<key>.title` and `page.<key>.slug` are the page's
  title and slug, so content keys never use `title` or `slug` directly under `page.<key>` (section 7).
- A key holds plain text. Bold, links and line breaks are separate text nodes in the file (a `$t` marker gives one
  text node, 10.6), so no key contains markup.

### 9.3 Writing the five languages

- English first, then sv, nb, da and fi, all written by hand in the same plain register; machine translation may
  draft but a person (or the agent) reads every string.
- First names (`common.name.*`) are the same in every language.
- Addresses: "Example Street 12" becomes "Exempelgatan 12" (sv), "Eksempelgata 12" (nb), "Eksempelvej 12" (da),
  "Esimerkkikatu 12" (fi); postcodes stay `000 00`.
- Prices use the local form: "€14" (en), "145 kr" (sv, nb, da), "14 €" (fi).
- Slugs (`*.slug`) are lowercase ASCII with dashes and must equal `slugify(value, lang)` (11.5): "tjanster" not
  "tjänster". `npm run i18n:check` fails a `.slug` key whose value `slugify` would change.
- Plurals only where a count is shown (none in templates; the view strings `search.count` and `comments.title`
  are plural objects, 11.1).
- The privacy policy (section 6.22) is written in each language as a privacy policy there reads, not word for
  word, and stays plain. Each version keeps the lead's message that it is a starting point, keeps every bracketed
  fill-in as brackets, and names the authority a visitor can complain to: "the data protection authority in your
  country" (en), Integritetsskyddsmyndigheten, IMY (sv), Datatilsynet (nb), Datatilsynet (da), and the
  tietosuojavaltuutetun toimisto (fi). The company names DeepL and Anthropic stay as they are.

## 10. Checks and tests

| Check | What it covers |
|---|---|
| `scripts/check-templates.mjs` (CI) | every file of section 5, 6 and 7 parses against its zod schema (`PageTemplateFile`, `PatternFile`, `StarterFile`); no literal text at translatable paths or in markers (10.6); every `$t` key exists in all five languages; every block type is a core block or carries a `$fallback` of core blocks; `$link` keys in starters name a page of that starter (or are `home`); no `$t` key in a starter page's blocks is that page's `title` or `slug` key; template `$link` keys are in the list of section 6; the art rules of section 8.5, `focal` included; the heading rule of section 6 on every template (by its layout), pattern (from its first level), part and starter page, counting plugin blocks at their documented level; every `core/image` and gallery item has a `$t` alt or is `decorative`, and no linked image is `decorative` (section 1.3); every cover with light text passes the overlay check of section 6 in all five palettes; no `muted` or `accent` text inside a block with an `accent` or `contrast` background; pattern `privacy-policy` and template `privacy-policy` hold the same blocks |
| `npm run i18n:check` | the key rules of 11.1 and the slug rule of 9.3 |
| `packages/server/test/site/themes.test.ts` (W6) | each theme's merged manifest has the required tokens and settings (8.6.2); the contrast table of section 2.3, for each theme and each starter's colours; every view of section 3.3 renders with an empty site, a post, a protected post, an archive, a search with and without results and a 404, and each has `<html lang>` set to the page language, one `main`, one `h1`, the skip link as the first link after the `site.body_open` output, and switcher links with `hreflang` and `lang`; no view uses `safe` or `autoescape false` (8.6.7); a static pass over each theme's CSS finds no `outline: none` or `outline: 0` except in a `:focus:not(:focus-visible)` rule, no `overflow: hidden` or fixed height on `.fo-embed-ph`, and no form field bordered with `--fo-color-border` |
| `packages/server/test/templates/*.test.ts` (W11) | each of the 21 templates inserts into a page in Swedish with new ids, renders in every theme without errors, and with extra-blocks, forms and newsletter off renders its fallbacks (10.8); in each rendered template every `<img>` has `width` and `height`, and `srcset` and `sizes` unless its media has a single size (the logos), the first image-like block is eager and every later one lazy, and no cover writes a focal point of its own; imported art carries the `focal` of `art.json`; pattern `privacy-policy` inserted in Swedish gives the Swedish `common.privacy.*` text; each starter's plan matches its import (its `privacy` page made from `core:privacy-policy`), and a second import creates new pages and reuses art |
| `e2e/a11y/themes.spec.ts` (W14, PLAN 16.3) | `@axe-core/playwright` with the tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` and `wcag22aa`, zero serious and zero critical violations, in all five themes: every view of section 3.3; every layout (`default`, `full-width`, `landing`, `sidebar`, `narrow`, journal's `reading`, studio's `canvas`) with the demo post; a page made from each of the 21 templates with the plugins on, and in `base` with them off so the fallbacks are checked too; a page holding every core pattern of section 5; and an embed placeholder for each provider. The same spec measures the 24 px targets of section 2.5; with `headerSticky` on, tabs through the demo home at 1280 x 800 and fails when a focused element is under the header or the header is taller than `--fo-header-height`; at 390 px opens the menu with Enter on its `summary` and checks that the `details` is open and its links take focus; checks that the skip link moves focus to `main`; and at 320 px wide finds no sideways scrolling |
| `e2e/screenshots/` | `theme-*.jpg` (sections 3.7 and 4.5), the 21 template thumbnails (section 6.21), `starter-*.jpg` with the consent cookie of section 7.7 |
