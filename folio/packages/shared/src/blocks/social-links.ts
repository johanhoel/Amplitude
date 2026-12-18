// `core/social-links` (PLAN 4.5): a list of links to profiles, each with the service's icon and its name, shown or
// visually hidden. Brand names are the same in every language; email, RSS and plain links use `site` strings.
import { z } from 'zod';
import { iconSvg, SOCIAL_SERVICE_NAMES, SOCIAL_SERVICES, type SocialService } from '../icons/index.js';
import type { BlockDef } from '../registry/types.js';
import { attrs, EMPTY, html } from '../render/html.js';
import { blockAttrs } from '../render/style.js';
import type { RenderContext } from '../render/types.js';
import { safeUrl } from '../render/url.js';
import { boolAttr, enumAttr, modifier, pickStyle, supportsOf, textAttr } from './common.js';

/** The block type name. */
export const blockType = 'core/social-links';

const STYLE = ['color', 'spacing', 'className'] as const;

export const SOCIAL_LINKS_MAX = 20;

export const socialLink = z.strictObject({
  service: z.enum(SOCIAL_SERVICES),
  url: z
    .string()
    .max(2048)
    .refine((v) => v === '' || safeUrl(v) !== '#', { params: { code: 'link_not_allowed' } })
    .default(''),
  label: textAttr(100),
});

export const socialLinksAttrs = z.strictObject({
  links: z.array(socialLink).max(SOCIAL_LINKS_MAX).default(() => []),
  size: enumAttr(['s', 'm', 'l'], 'm'),
  style: enumAttr(['icon', 'icon-label', 'pill'], 'icon'),
  newTab: boolAttr(true),
  ...pickStyle(STYLE),
});

export type SocialLinksAttrs = z.infer<typeof socialLinksAttrs>;

/** The visible or hidden name of a service. */
export function serviceName(service: SocialService, ctx: Pick<RenderContext, 't'>): string {
  if (service === 'email' || service === 'rss' || service === 'link') return ctx.t(`social.${service}`);
  return SOCIAL_SERVICE_NAMES[service];
}

const ICON_PX = { s: 16, m: 24, l: 32 } as const;

/** The block definition. */
export const definition: BlockDef<SocialLinksAttrs> = {
  type: blockType,
  title: 'blocks.social-links.title',
  description: 'blocks.social-links.description',
  category: 'site',
  icon: 'share-2',
  keywords: ['social', 'links', 'profiles', 'icons', 'follow'],
  version: 1,
  attrs: socialLinksAttrs,
  defaults: () => socialLinksAttrs.parse({}),
  supports: supportsOf(STYLE),
  translatable: ['links.*.label'],
  render(block, ctx) {
    const a = block.attrs;
    const items = a.links
      .filter((l) => l.url !== '')
      .map((l) => {
        const href = safeUrl(l.url, ctx);
        const external = /^https?:\/\//i.test(href);
        const name = l.label.trim() !== '' ? l.label.trim() : serviceName(l.service, ctx);
        const link = attrs({
          href,
          target: a.newTab && external ? '_blank' : null,
          rel: a.newTab && external ? 'noopener' : null,
        });
        const label = html`<span class="${a.style === 'icon' ? 'fo-sr' : 'fo-social-label'}">${name}</span>`;
        return html`<li class="fo-social-link fo-social-${l.service}"><a${link}>${iconSvg(l.service, { set: 'social', size: ICON_PX[a.size] })}${label}</a></li>`;
      });
    if (items.length === 0) return EMPTY;
    const cls = [modifier('social', a.size, 'm'), modifier('style', a.style, 'icon')].filter((c): c is string => c !== null);
    return html`<ul${blockAttrs(definition, a, { class: cls })}>${items}</ul>`;
  },
};
