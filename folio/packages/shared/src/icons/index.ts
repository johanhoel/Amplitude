// @folio/shared/icons (PLAN 4.4, 4.5, D52): the admin icon keys, the public icon-list set and the social services,
// with the SVG markup of the public and social icons for the site (iconSvg).
import { html, trustedHtml, type SafeHtml } from '../render/html.js';
import { PUBLIC_ICON_SHAPES, SOCIAL_FILL_PATHS, SOCIAL_STROKE_SHAPES } from './svg.js';

/**
 * Admin icons: Lucide names in kebab-case. The admin maps each key to its Lucide component
 * (admin/src/ui/icons.ts), so plugins name an icon without shipping a client build.
 */
export const ICON_KEYS = [
  // named in PLAN 4.4
  'file-text',
  'list-ordered',
  'shield-check',
  // the core blocks of PLAN 4.5
  'pilcrow',
  'heading',
  'list',
  'quote',
  'code',
  'table',
  'code-xml',
  'square',
  'group',
  'columns-2',
  'rectangle-vertical',
  'image-up',
  'rectangle-horizontal',
  'mouse-pointer-click',
  'move-vertical',
  'minus',
  'image',
  'images',
  'video',
  'audio-lines',
  'file',
  'square-play',
  'newspaper',
  'type',
  'text',
  'badge',
  'menu',
  'languages',
  'search',
  'share-2',
  'layout-template',
  // the core admin menu (PLAN 13.1)
  'layout-dashboard',
  'pin',
  'message-square',
  'palette',
  'plug',
  'users',
  'wrench',
  'settings',
  // named by the bundled plugins (docs/plugins.md, Icon keys used by the plugins)
  'activity',
  'archive',
  'badge-dollar-sign',
  'boxes',
  'chart-line',
  'chevrons-right',
  'clipboard-list',
  'construction',
  'cookie',
  'gauge',
  'hash',
  'image-down',
  'inbox',
  'key-round',
  'layout-grid',
  'layout-list',
  'list-checks',
  'list-collapse',
  'list-tree',
  'mail',
  'mail-plus',
  'map',
  'panel-top',
  'pencil-line',
  'repeat',
  'rows-3',
  'scissors',
  'send',
  'shield-alert',
  'signpost',
  'smile',
  'sparkles',
  'spell-check',
  'square-dashed',
  'text-cursor-input',
  'timer',
  'triangle-alert',
  'user-round',
  'info',
  // the menu icons of content types (docs/plugins.md, content-types)
  'book',
  'book-open',
  'briefcase',
  'calendar',
  'camera',
  'car',
  'clipboard',
  'coffee',
  'folder',
  'gift',
  'globe',
  'graduation-cap',
  'heart',
  'house',
  'landmark',
  'map-pin',
  'megaphone',
  'music',
  'package',
  'shopping-bag',
  'star',
  'tag',
  'ticket',
  'trophy',
  'utensils',
] as const;

export type IconKey = (typeof ICON_KEYS)[number];

/** Services of `core/social-links` (PLAN 4.5). */
export const SOCIAL_SERVICES = [
  'email',
  'rss',
  'facebook',
  'instagram',
  'linkedin',
  'x',
  'bluesky',
  'mastodon',
  'threads',
  'youtube',
  'tiktok',
  'github',
  'pinterest',
  'whatsapp',
  'telegram',
  'discord',
  'twitch',
  'spotify',
  'soundcloud',
  'vimeo',
  'link',
] as const;

export type SocialService = (typeof SOCIAL_SERVICES)[number];

/** The icon-list set (PLAN 4.5), listed by the `icons` option source of PLAN 9.5. */
export const PUBLIC_ICONS = [
  'check',
  'check-circle',
  'x',
  'x-circle',
  'plus',
  'minus',
  'star',
  'heart',
  'arrow-right',
  'chevron-right',
  'circle-dot',
  'info',
  'alert-triangle',
  'phone',
  'mail',
  'map-pin',
  'clock',
  'calendar',
  'user',
  'users',
  'shield-check',
  'zap',
  'leaf',
  'coffee',
  'utensils',
  'music',
  'camera',
  'globe',
  'home',
  'briefcase',
  'award',
  'gift',
  'truck',
  'lock',
  'smile',
  'thumbs-up',
  'sparkles',
  'wifi',
  'sun',
  'moon',
  'share',
  'copy',
] as const;

export type PublicIcon = (typeof PUBLIC_ICONS)[number];

/** The menu icons a content type may pick (docs/plugins.md, content-types), all of them IconKey values. */
export const MENU_ICONS = [
  'file-text',
  'book',
  'book-open',
  'boxes',
  'briefcase',
  'calendar',
  'camera',
  'car',
  'clipboard',
  'coffee',
  'folder',
  'gift',
  'globe',
  'graduation-cap',
  'heart',
  'house',
  'image',
  'landmark',
  'map-pin',
  'megaphone',
  'music',
  'newspaper',
  'package',
  'palette',
  'shopping-bag',
  'star',
  'tag',
  'ticket',
  'trophy',
  'users',
  'utensils',
  'video',
  'wrench',
] as const satisfies readonly IconKey[];

/** The display names of the social services, the same in every language (email, rss and link come from t()). */
export const SOCIAL_SERVICE_NAMES: Readonly<Record<Exclude<SocialService, 'email' | 'rss' | 'link'>, string>> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
  linkedin: 'LinkedIn',
  x: 'X',
  bluesky: 'Bluesky',
  mastodon: 'Mastodon',
  threads: 'Threads',
  youtube: 'YouTube',
  tiktok: 'TikTok',
  github: 'GitHub',
  pinterest: 'Pinterest',
  whatsapp: 'WhatsApp',
  telegram: 'Telegram',
  discord: 'Discord',
  twitch: 'Twitch',
  spotify: 'Spotify',
  soundcloud: 'SoundCloud',
  vimeo: 'Vimeo',
};

export function isPublicIcon(s: unknown): s is PublicIcon {
  return typeof s === 'string' && (PUBLIC_ICONS as readonly string[]).includes(s);
}

export function isSocialService(s: unknown): s is SocialService {
  return typeof s === 'string' && (SOCIAL_SERVICES as readonly string[]).includes(s);
}

export interface IconSvgOptions {
  /** CSS pixels for `width` and `height`; default 24. Rounded and kept between 8 and 512. */
  size?: number;
  /** An accessible name: the icon gets `role="img"` and `aria-label`. Without one it is `aria-hidden`. */
  label?: string;
  /** Which set a name is looked up in first; `x` is both the public close icon and the X service. Default public. */
  set?: 'public' | 'social';
}

/**
 * The inline SVG of a public icon or a social service (24 by 24 viewBox, `currentColor`), with class
 * `fo-icon fo-icon-<name>`. Decorative unless `label` is given. EMPTY for an unknown name.
 */
export function iconSvg(name: string, o: IconSvgOptions = {}): SafeHtml {
  const size = Math.min(512, Math.max(8, Math.round(Number.isFinite(o.size) ? (o.size as number) : 24)));
  const a11y =
    o.label !== undefined && o.label.trim() !== ''
      ? html` role="img" aria-label="${o.label.trim()}"`
      : html` aria-hidden="true" focusable="false"`;
  const social = isSocialService(name) && (o.set === 'social' || !isPublicIcon(name));
  let paint: SafeHtml;
  let shapes: string | undefined;
  if (social) {
    const fill = SOCIAL_FILL_PATHS[name];
    if (fill !== undefined) {
      paint = html` fill="currentColor"`;
      shapes = `<path d="${fill}"/>`;
    } else {
      paint = html` fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`;
      shapes = SOCIAL_STROKE_SHAPES[name];
    }
  } else if (isPublicIcon(name)) {
    paint = html` fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`;
    shapes = PUBLIC_ICON_SHAPES[name];
  } else {
    return html``;
  }
  if (shapes === undefined) return html``;
  // The shapes are constants of this package (svg.ts), never user input.
  const body = trustedHtml(shapes, 'core-template');
  return html`<svg class="fo-icon fo-icon-${name}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}"${paint}${a11y}>${body}</svg>`;
}
