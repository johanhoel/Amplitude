// `core/language-switcher` (PLAN 4.5, 11.9, templates.md 2.5): links to the current page in the other languages,
// each with `hreflang` and `lang` so it is read in its own language, and no flags. Code labels ("SV") carry the
// language's own name as visually hidden text. The dropdown is a `<details>` whose summary reads "Language" (hidden)
// before the current language.
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { attrs, EMPTY, html, type SafeHtml } from '../render/html.js';
import { blockAttrs } from '../render/style.js';
import type { LanguageLinkView, RenderContext } from '../render/types.js';
import { safeUrl } from '../render/url.js';
import { enumAttr, modifier, pickStyle, supportsOf } from './common.js';

/** The block type name. */
export const blockType = 'core/language-switcher';

const STYLE = ['color', 'fontSize', 'className'] as const;

const LANG_RE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

export const languageSwitcherAttrs = z.strictObject({
  style: enumAttr(['list', 'dropdown'], 'list'),
  label: enumAttr(['name', 'code'], 'name'),
  missing: enumAttr(['home', 'hide'], 'home'),
  ...pickStyle(STYLE),
});

export type LanguageSwitcherAttrs = z.infer<typeof languageSwitcherAttrs>;

function labelOf(l: LanguageLinkView, a: LanguageSwitcherAttrs): SafeHtml {
  if (a.label === 'name') return html`${l.name}`;
  return html`<span aria-hidden="true">${l.code.toUpperCase()}</span><span class="fo-sr">${l.name}</span>`;
}

function link(l: LanguageLinkView, a: LanguageSwitcherAttrs, ctx: RenderContext): SafeHtml {
  const lang = LANG_RE.test(l.code) ? l.code : null;
  const hreflang = LANG_RE.test(l.hreflang) ? l.hreflang : lang;
  return html`<li${attrs({ class: l.current ? 'fo-lang-item fo-current' : 'fo-lang-item' })}><a${attrs({
    href: safeUrl(l.url, ctx),
    hreflang,
    lang,
    'aria-current': l.current ? 'page' : null,
  })}>${labelOf(l, a)}</a></li>`;
}

/** The block definition. */
export const definition: BlockDef<LanguageSwitcherAttrs> = {
  type: blockType,
  title: 'blocks.language-switcher.title',
  description: 'blocks.language-switcher.description',
  category: 'site',
  icon: 'languages',
  keywords: ['language', 'translation', 'switcher', 'multilingual'],
  version: 1,
  attrs: languageSwitcherAttrs,
  defaults: () => languageSwitcherAttrs.parse({}),
  supports: supportsOf(STYLE),
  translatable: [],
  dynamic: true,
  render(block, ctx) {
    const a = block.attrs;
    const links = ctx.data.languageLinks().filter((l) => l.current || l.available || a.missing === 'home');
    if (links.length <= 1) return EMPTY;
    const label = ctx.t('languages.label');
    const list = html`<ul class="fo-lang-list">${links.map((l) => link(l, a, ctx))}</ul>`;
    const cls = [modifier('style', a.style, 'list')].filter((c): c is string => c !== null);
    if (a.style === 'list') {
      return html`<nav${blockAttrs(definition, a, { class: cls })} aria-label="${label}">${list}</nav>`;
    }
    const current = links.find((l) => l.current) ?? links[0];
    const currentText = current === undefined ? '' : a.label === 'code' ? current.code.toUpperCase() : current.name;
    return html`<nav${blockAttrs(definition, a, { class: cls })} aria-label="${label}"><details class="fo-lang-dropdown"><summary><span class="fo-sr">${label}</span> <span class="fo-lang-current">${currentText}</span></summary>${list}</details></nav>`;
  },
};
