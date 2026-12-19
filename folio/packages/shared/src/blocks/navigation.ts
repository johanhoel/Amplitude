// `core/navigation` (PLAN 4.5, templates.md 2.5): a menu from ctx.data.menu in a `<nav>` named after its menu
// location. With `collapse` the list sits in `<details class="fo-nav-toggle">` whose summary ("Menu") opens it
// without a script; for `collapse: 'mobile'` a second copy of the list shows on wider containers and blocks.css
// hides the copy that does not apply (display: none, so assistive technology meets one list). Dropdown submenus
// are nested `<details>` opened from a summary button, never on hover, since hover content would need a script to
// close with Escape (WCAG 1.4.13).
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { attrs, EMPTY, html, type SafeHtml } from '../render/html.js';
import { blockAttrs } from '../render/style.js';
import type { MenuItemView, RenderContext } from '../render/types.js';
import { safeUrl } from '../render/url.js';
import { cleanClasses, enumAttr, modifier, pickStyle, supportsOf } from './common.js';

/** The block type name. */
export const blockType = 'core/navigation';

const STYLE = ['color', 'fontSize', 'className'] as const;

const MAX_DEPTH = 3;
const REL_TOKENS = new Set(['noopener', 'noreferrer', 'nofollow', 'sponsored', 'ugc']);

export const navigationAttrs = z.strictObject({
  location: z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/).default('primary'),
  menuGroup: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).nullable().default(null),
  orientation: enumAttr(['horizontal', 'vertical'], 'horizontal'),
  collapse: enumAttr(['never', 'mobile', 'always'], 'mobile'),
  submenus: enumAttr(['dropdown', 'expanded'], 'dropdown'),
  justify: enumAttr(['start', 'center', 'end'], 'start'),
  ...pickStyle(STYLE),
});

export type NavigationAttrs = z.infer<typeof navigationAttrs>;

/** The `<a>` of a menu item: checked URL, `target="_blank"` only, known rel tokens, `aria-current="page"`. */
function itemLink(item: MenuItemView, ctx: RenderContext, className?: string): SafeHtml {
  const blank = item.target === '_blank';
  const rel = new Set(item.rel.split(/\s+/).filter((r) => REL_TOKENS.has(r)));
  if (blank) rel.add('noopener');
  return html`<a${attrs({
    class: className ?? null,
    href: safeUrl(item.url, ctx),
    target: blank ? '_blank' : null,
    rel: rel.size > 0 ? [...rel].join(' ') : null,
    'aria-current': item.current ? 'page' : null,
  })}>${item.label}</a>`;
}

function renderItems(items: readonly MenuItemView[], a: NavigationAttrs, ctx: RenderContext, depth: number): SafeHtml {
  return html`${items.map((item) => {
    const cls = ['fo-nav-item', ...cleanClasses(item.classes)];
    if (item.current) cls.push('fo-current');
    if (item.currentAncestor) cls.push('fo-current-ancestor');
    const children = depth < MAX_DEPTH ? item.children : [];
    if (children.length === 0) return html`<li class="${cls.join(' ')}">${itemLink(item, ctx)}</li>`;
    cls.push('fo-nav-has-sub');
    const sub = renderItems(children, a, ctx, depth + 1);
    if (a.submenus === 'expanded') {
      return html`<li class="${cls.join(' ')}">${itemLink(item, ctx)}<ul class="fo-nav-sublist">${sub}</ul></li>`;
    }
    // The parent's own page stays reachable as the first entry of its submenu.
    const self = item.url === '' || item.url === '#' ? EMPTY : html`<li class="fo-nav-item fo-nav-parent">${itemLink(item, ctx)}</li>`;
    return html`<li class="${cls.join(' ')}"><details class="fo-nav-sub"${attrs({ open: item.currentAncestor && a.orientation === 'vertical' })}><summary>${item.label}</summary><ul class="fo-nav-sublist">${self}${sub}</ul></details></li>`;
  })}`;
}

/** The accessible name of the menu: the theme's label of its location (`menus.<location>`), else "Menu". */
function menuLabel(a: NavigationAttrs, ctx: RenderContext): string {
  const key = `menus.${a.location}`;
  const label = ctx.t(key);
  return label === '' || label === key ? ctx.t('nav.toggle') : label;
}

/** The block definition. */
export const definition: BlockDef<NavigationAttrs> = {
  type: blockType,
  title: 'blocks.navigation.title',
  description: 'blocks.navigation.description',
  category: 'site',
  icon: 'menu',
  keywords: ['navigation', 'menu', 'links', 'nav'],
  version: 1,
  attrs: navigationAttrs,
  defaults: () => navigationAttrs.parse({}),
  supports: supportsOf(STYLE),
  translatable: [],
  dynamic: true,
  render(block, ctx) {
    const a = block.attrs;
    const items = ctx.data.menu(a.menuGroup !== null ? { group: a.menuGroup } : { location: a.location });
    if (items.length === 0) return EMPTY;
    const cls = [
      modifier('nav', a.orientation, 'horizontal'),
      `fo-collapse-${a.collapse}`,
      modifier('justify', a.justify, 'start'),
    ].filter((c): c is string => c !== null);
    const list = html`<ul class="fo-nav-list">${renderItems(items, a, ctx, 1)}</ul>`;
    let body: SafeHtml = list;
    if (a.collapse !== 'never') {
      const toggle = html`<details class="fo-nav-toggle"><summary>${ctx.t('nav.toggle')}</summary>${list}</details>`;
      body = a.collapse === 'mobile' ? html`${toggle}<div class="fo-nav-wide">${list}</div>` : toggle;
    }
    return html`<nav${blockAttrs(definition, a, { class: cls })} aria-label="${menuLabel(a, ctx)}">${body}</nav>`;
  },
};
