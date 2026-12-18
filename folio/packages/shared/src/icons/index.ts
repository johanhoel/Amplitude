// @folio/shared/icons (PLAN 4.4, 4.5, D52). W2 adds the public SVG strings in P1 and grows ICON_KEYS with
// the keys the bundled plugins list in docs/plugins.md.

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
