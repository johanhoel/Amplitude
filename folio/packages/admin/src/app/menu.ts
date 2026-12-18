// The core admin menu (PLAN 13.1). Each entry links to a screen of routes.tsx, and the screen's
// `handle.capability` decides whether the user sees it (6). The result has the AdminMenuItem shape of
// GET /api/v1/admin/menu (9.6), so the side menu draws the server's list the same way once W10 serves it (P3)
// with plugin pages and badges.
import type { AdminMenuItem } from '@folio/shared/hooks';
import type { IconKey } from '@folio/shared/icons';
import { matchRoutes, type RouteObject } from 'react-router';
import type { Translate } from './i18n';
import { ADMIN_BASENAME, routes, type ScreenHandle } from './routes';

/** One entry of the core menu. `href` is a path inside the admin, without /admin. */
export interface CoreMenuEntry {
  id: string;
  /** i18n key. */
  label: string;
  /** i18n key of one sentence on what the screen is for, shown in the side menu's help bubble. */
  description?: string;
  href: string;
  /** The group's icon in the side menu. */
  icon?: IconKey;
  /** Overrides the capability of the route `href` leads to (a new page needs edit_pages, not edit_posts). */
  capability?: ScreenHandle['capability'];
  /** Shown only when another entry of the same group is shown (the Tools index lists the tools you can open). */
  needsSibling?: boolean;
  children?: CoreMenuEntry[];
}

// i18n-keys: shell.menu.dashboard shell.menu.posts shell.menu.posts_all shell.menu.posts_new shell.menu.categories
// i18n-keys: shell.menu.tags shell.menu.media shell.menu.pages shell.menu.pages_all shell.menu.pages_new
// i18n-keys: shell.menu.comments shell.menu.appearance shell.menu.themes shell.menu.customize shell.menu.menus
// i18n-keys: shell.menu.site_editor shell.menu.templates shell.menu.starters shell.menu.plugins shell.menu.users
// i18n-keys: shell.menu.tools shell.menu.settings shell.menu.translations
// i18n-keys: users.menu.all users.menu.new users.menu.profile
// i18n-keys: tools.menu.index tools.menu.site_health tools.menu.privacy tools.menu.webhooks tools.menu.import
// i18n-keys: tools.menu.export
// i18n-keys: settings.section.general settings.section.writing settings.section.reading settings.section.discussion
// i18n-keys: settings.section.media settings.section.permalinks settings.section.privacy settings.section.languages
// i18n-keys: settings.section.updates
// i18n-keys: shell.menu_help.dashboard shell.menu_help.posts shell.menu_help.posts_all shell.menu_help.posts_new
// i18n-keys: shell.menu_help.posts_categories shell.menu_help.posts_tags shell.menu_help.media shell.menu_help.pages
// i18n-keys: shell.menu_help.pages_all shell.menu_help.pages_new shell.menu_help.comments shell.menu_help.appearance
// i18n-keys: shell.menu_help.appearance_themes shell.menu_help.appearance_customize shell.menu_help.appearance_menus
// i18n-keys: shell.menu_help.appearance_site_editor shell.menu_help.appearance_templates
// i18n-keys: shell.menu_help.appearance_starters shell.menu_help.plugins shell.menu_help.users
// i18n-keys: shell.menu_help.users_all shell.menu_help.users_new shell.menu_help.users_profile shell.menu_help.tools
// i18n-keys: shell.menu_help.tools_index shell.menu_help.tools_site_health shell.menu_help.tools_privacy
// i18n-keys: shell.menu_help.tools_webhooks shell.menu_help.tools_import shell.menu_help.tools_export
// i18n-keys: shell.menu_help.settings shell.menu_help.settings_general shell.menu_help.settings_writing
// i18n-keys: shell.menu_help.settings_reading shell.menu_help.settings_discussion shell.menu_help.settings_media
// i18n-keys: shell.menu_help.settings_permalinks shell.menu_help.settings_privacy shell.menu_help.settings_languages
// i18n-keys: shell.menu_help.settings_updates shell.menu_help.translations

/** The core menu in WordPress order. Plugins add their pages through the server menu (9.8). */
export const CORE_MENU: readonly CoreMenuEntry[] = [
  {
    id: 'dashboard',
    label: 'shell.menu.dashboard',
    description: 'shell.menu_help.dashboard',
    href: '/',
    icon: 'layout-dashboard',
  },
  {
    id: 'posts',
    label: 'shell.menu.posts',
    description: 'shell.menu_help.posts',
    href: '/posts',
    icon: 'pin',
    children: [
      { id: 'posts-all', label: 'shell.menu.posts_all', description: 'shell.menu_help.posts_all', href: '/posts' },
      { id: 'posts-new', label: 'shell.menu.posts_new', description: 'shell.menu_help.posts_new', href: '/posts/new' },
      {
        id: 'posts-categories',
        label: 'shell.menu.categories',
        description: 'shell.menu_help.posts_categories',
        href: '/terms/category',
      },
      { id: 'posts-tags', label: 'shell.menu.tags', description: 'shell.menu_help.posts_tags', href: '/terms/tag' },
    ],
  },
  { id: 'media', label: 'shell.menu.media', description: 'shell.menu_help.media', href: '/media', icon: 'image' },
  {
    id: 'pages',
    label: 'shell.menu.pages',
    description: 'shell.menu_help.pages',
    href: '/pages',
    icon: 'file-text',
    children: [
      { id: 'pages-all', label: 'shell.menu.pages_all', description: 'shell.menu_help.pages_all', href: '/pages' },
      {
        id: 'pages-new',
        label: 'shell.menu.pages_new',
        description: 'shell.menu_help.pages_new',
        href: '/posts/new?type=page',
        capability: 'edit_pages',
      },
    ],
  },
  {
    id: 'comments',
    label: 'shell.menu.comments',
    description: 'shell.menu_help.comments',
    href: '/comments',
    icon: 'message-square',
  },
  {
    id: 'appearance',
    label: 'shell.menu.appearance',
    description: 'shell.menu_help.appearance',
    href: '/appearance/themes',
    icon: 'palette',
    children: [
      {
        id: 'appearance-themes',
        label: 'shell.menu.themes',
        description: 'shell.menu_help.appearance_themes',
        href: '/appearance/themes',
      },
      {
        id: 'appearance-customize',
        label: 'shell.menu.customize',
        description: 'shell.menu_help.appearance_customize',
        href: '/appearance/customize',
      },
      {
        id: 'appearance-menus',
        label: 'shell.menu.menus',
        description: 'shell.menu_help.appearance_menus',
        href: '/appearance/menus',
      },
      {
        id: 'appearance-site-editor',
        label: 'shell.menu.site_editor',
        description: 'shell.menu_help.appearance_site_editor',
        href: '/appearance/site-editor',
      },
      {
        id: 'appearance-templates',
        label: 'shell.menu.templates',
        description: 'shell.menu_help.appearance_templates',
        href: '/appearance/templates',
      },
      {
        id: 'appearance-starters',
        label: 'shell.menu.starters',
        description: 'shell.menu_help.appearance_starters',
        href: '/starters',
      },
    ],
  },
  {
    id: 'plugins',
    label: 'shell.menu.plugins',
    description: 'shell.menu_help.plugins',
    href: '/plugins',
    icon: 'plug',
  },
  {
    id: 'users',
    label: 'shell.menu.users',
    description: 'shell.menu_help.users',
    href: '/users',
    icon: 'users',
    children: [
      { id: 'users-all', label: 'users.menu.all', description: 'shell.menu_help.users_all', href: '/users' },
      { id: 'users-new', label: 'users.menu.new', description: 'shell.menu_help.users_new', href: '/users/new' },
      {
        id: 'users-profile',
        label: 'users.menu.profile',
        description: 'shell.menu_help.users_profile',
        href: '/profile',
      },
    ],
  },
  {
    id: 'tools',
    label: 'shell.menu.tools',
    description: 'shell.menu_help.tools',
    href: '/tools',
    icon: 'wrench',
    children: [
      {
        id: 'tools-index',
        label: 'tools.menu.index',
        description: 'shell.menu_help.tools_index',
        href: '/tools',
        needsSibling: true,
      },
      {
        id: 'tools-site-health',
        label: 'tools.menu.site_health',
        description: 'shell.menu_help.tools_site_health',
        href: '/tools/site-health',
      },
      {
        id: 'tools-privacy',
        label: 'tools.menu.privacy',
        description: 'shell.menu_help.tools_privacy',
        href: '/tools/privacy',
      },
      {
        id: 'tools-webhooks',
        label: 'tools.menu.webhooks',
        description: 'shell.menu_help.tools_webhooks',
        href: '/tools/webhooks',
      },
      {
        id: 'tools-import',
        label: 'tools.menu.import',
        description: 'shell.menu_help.tools_import',
        href: '/tools/import',
      },
      {
        id: 'tools-export',
        label: 'tools.menu.export',
        description: 'shell.menu_help.tools_export',
        href: '/tools/export',
      },
    ],
  },
  {
    id: 'settings',
    label: 'shell.menu.settings',
    description: 'shell.menu_help.settings',
    href: '/settings/general',
    icon: 'settings',
    children: [
      {
        id: 'settings-general',
        label: 'settings.section.general',
        description: 'shell.menu_help.settings_general',
        href: '/settings/general',
      },
      {
        id: 'settings-writing',
        label: 'settings.section.writing',
        description: 'shell.menu_help.settings_writing',
        href: '/settings/writing',
      },
      {
        id: 'settings-reading',
        label: 'settings.section.reading',
        description: 'shell.menu_help.settings_reading',
        href: '/settings/reading',
      },
      {
        id: 'settings-discussion',
        label: 'settings.section.discussion',
        description: 'shell.menu_help.settings_discussion',
        href: '/settings/discussion',
      },
      {
        id: 'settings-media',
        label: 'settings.section.media',
        description: 'shell.menu_help.settings_media',
        href: '/settings/media',
      },
      {
        id: 'settings-permalinks',
        label: 'settings.section.permalinks',
        description: 'shell.menu_help.settings_permalinks',
        href: '/settings/permalinks',
      },
      {
        id: 'settings-privacy',
        label: 'settings.section.privacy',
        description: 'shell.menu_help.settings_privacy',
        href: '/settings/privacy',
      },
      {
        id: 'settings-languages',
        label: 'settings.section.languages',
        description: 'shell.menu_help.settings_languages',
        href: '/settings/languages',
      },
      {
        id: 'settings-updates',
        label: 'settings.section.updates',
        description: 'shell.menu_help.settings_updates',
        href: '/settings/updates',
      },
    ],
  },
  {
    id: 'translations',
    label: 'shell.menu.translations',
    description: 'shell.menu_help.translations',
    href: '/translations',
    icon: 'languages',
  },
];

/** The admin path with /admin in front, as AdminMenuItem.href carries it. */
export function adminHref(path: string): string {
  return path === '/' ? ADMIN_BASENAME : `${ADMIN_BASENAME}${path}`;
}

/** The path inside the router for an AdminMenuItem.href ('/admin/posts' -> '/posts'). */
export function routerPath(href: string): string {
  if (href === ADMIN_BASENAME) return '/';
  return href.startsWith(`${ADMIN_BASENAME}/`) ? href.slice(ADMIN_BASENAME.length) : href;
}

/** The capability of the screen a path opens, from the route's handle; undefined when no route matches. */
export function capabilityOf(path: string, list: RouteObject[] = routes): ScreenHandle['capability'] | undefined {
  const pathname = path.split('?')[0] ?? path;
  const matches = matchRoutes(list, pathname);
  const handle = matches?.[matches.length - 1]?.route.handle as ScreenHandle | undefined;
  return handle?.capability;
}

/**
 * The core menu for one user: entries whose screen the user may open (`allowed`), labels translated. A group
 * with no visible entry is left out; a group with one visible entry shows that entry in its place (a subscriber
 * sees Profile, not Users), with the entry's own description; a group links to its first visible entry.
 */
export function buildCoreMenu(
  t: Translate,
  allowed: (capability: ScreenHandle['capability']) => boolean,
  entries: readonly CoreMenuEntry[] = CORE_MENU,
): AdminMenuItem[] {
  const visible = (entry: CoreMenuEntry): boolean => {
    const capability = entry.capability !== undefined ? entry.capability : capabilityOf(entry.href);
    return capability !== undefined && allowed(capability);
  };
  const item = (entry: CoreMenuEntry, position: number): AdminMenuItem => ({
    id: entry.id,
    label: t(entry.label),
    href: adminHref(entry.href),
    ...(entry.icon ? { icon: entry.icon } : {}),
    ...(entry.description ? { description: t(entry.description) } : {}),
    position,
    children: [],
  });

  const menu: AdminMenuItem[] = [];
  entries.forEach((entry, index) => {
    const position = (index + 1) * 10;
    if (!entry.children) {
      if (visible(entry)) menu.push(item(entry, position));
      return;
    }
    const shown = entry.children.filter(visible);
    const children = shown.filter((child) => !child.needsSibling || shown.some((other) => !other.needsSibling));
    const first = children[0];
    if (!first) return;
    if (children.length === 1) {
      menu.push({ ...item(first, position), id: entry.id, ...(entry.icon ? { icon: entry.icon } : {}) });
      return;
    }
    menu.push({
      ...item(entry, position),
      href: adminHref(first.href),
      children: children.map((child, i) => item(child, (i + 1) * 10)),
    });
  });
  return menu;
}
