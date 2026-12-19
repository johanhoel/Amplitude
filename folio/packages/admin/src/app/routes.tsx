// Every admin screen of PLAN 13.1. Phase 0 writes the full list with a stub per screen, so a later pull request
// only edits its own screen folder (PLAN 3.2). Screens load on demand, so the editor is not in the first bundle.
// router.tsx puts the public screens (capability null) outside the shell and the others inside it, where the
// shell checks `capability` and the side menu (menu.ts) reads it for each entry.
import type { ComponentType } from 'react';
import type { RouteObject } from 'react-router';

// The shell shows t(handle.title) in document.title:
// i18n-keys: shell.screen.comments shell.screen.customize shell.screen.dashboard shell.screen.editor
// i18n-keys: shell.screen.export shell.screen.import shell.screen.invite shell.screen.languages shell.screen.login
// i18n-keys: shell.screen.media shell.screen.menus shell.screen.pages shell.screen.plugin_page
// i18n-keys: shell.screen.plugin_settings shell.screen.plugins shell.screen.posts shell.screen.privacy
// i18n-keys: shell.screen.profile shell.screen.reset_password shell.screen.revisions shell.screen.settings
// i18n-keys: shell.screen.site_editor shell.screen.site_health shell.screen.starters shell.screen.templates
// i18n-keys: shell.screen.terms shell.screen.themes shell.screen.tools shell.screen.translations shell.screen.updates
// i18n-keys: shell.screen.users shell.screen.webhooks

export const ADMIN_BASENAME = '/admin';

/**
 * `handle` of every screen route. `capability` is what the screen needs (PLAN 13.1): one capability, a list of
 * which any one is enough, or null for a public screen. Meta capabilities (edit_post on /edit/:id) and the
 * capabilities of post types and plugin pages are checked by the screen itself.
 */
export interface ScreenHandle {
  capability: string | readonly string[] | null;
  /**
   * The i18n key of the screen's title, for document.title ("Pages ‹ Site title", 13.1). A screen whose title
   * depends on its data (a post type's label) sets its own with useDocumentTitle.
   */
  title: string;
  /** The screen fills the shell's main area edge to edge (the editor): main drops its padding. */
  fullBleed?: boolean;
}

/** Shown while the first screen's code loads; empty, so the page does not flash. */
function Loading() {
  return null;
}

function screen(
  path: string,
  capability: ScreenHandle['capability'],
  title: string,
  load: () => Promise<ComponentType>,
  opts: { fullBleed?: boolean } = {},
): RouteObject {
  const handle: ScreenHandle = opts.fullBleed === true ? { capability, title, fullBleed: true } : { capability, title };
  return { path, handle, HydrateFallback: Loading, lazy: async () => ({ Component: await load() }) };
}

export const routes: RouteObject[] = [
  screen('/login', null, 'shell.screen.login', async () => (await import('../screens/Login')).LoginScreen),
  screen('/login/reset', null, 'shell.screen.reset_password', async () => (await import('../screens/Login')).ResetPasswordScreen),
  screen('/login/invite', null, 'shell.screen.invite', async () => (await import('../screens/Login')).InviteScreen),
  screen('/', 'read', 'shell.screen.dashboard', async () => (await import('../screens/Dashboard')).DashboardScreen),
  screen('/posts', 'edit_posts', 'shell.screen.posts', async () => (await import('../screens/Posts')).PostsScreen),
  screen('/pages', 'edit_pages', 'shell.screen.pages', async () => (await import('../screens/Posts')).PostsScreen),
  screen('/types/:type', 'edit_posts', 'shell.screen.posts', async () => (await import('../screens/Posts')).PostsScreen),
  screen('/posts/new', 'edit_posts', 'shell.screen.editor', async () => (await import('../editor/EditorScreen')).EditorScreen, { fullBleed: true }),
  screen('/edit/:id', 'edit_posts', 'shell.screen.editor', async () => (await import('../editor/EditorScreen')).EditorScreen, { fullBleed: true }),
  screen('/edit/:id/revisions', 'edit_posts', 'shell.screen.revisions', async () => (await import('../editor/history/RevisionsScreen')).RevisionsScreen),
  screen('/terms/:taxonomy', 'manage_categories', 'shell.screen.terms', async () => (await import('../screens/Terms')).TermsScreen),
  screen('/media', 'upload_files', 'shell.screen.media', async () => (await import('../screens/Media')).MediaScreen),
  screen('/comments', 'edit_posts', 'shell.screen.comments', async () => (await import('../screens/Comments')).CommentsScreen),
  screen('/appearance/themes', 'switch_themes', 'shell.screen.themes', async () => (await import('../screens/Themes')).ThemesScreen),
  screen('/appearance/customize', 'edit_theme_options', 'shell.screen.customize', async () => (await import('../screens/Customize')).CustomizeScreen),
  screen('/appearance/menus', 'edit_theme_options', 'shell.screen.menus', async () => (await import('../screens/Menus')).MenusScreen),
  screen('/appearance/site-editor', 'edit_theme_options', 'shell.screen.site_editor', async () => (await import('../screens/SiteEditor')).SiteEditorScreen),
  screen('/appearance/templates', 'edit_templates', 'shell.screen.templates', async () => (await import('../screens/Templates')).TemplatesScreen),
  screen('/starters', 'manage_options', 'shell.screen.starters', async () => (await import('../screens/Starters')).StartersScreen),
  screen('/plugins', 'activate_plugins', 'shell.screen.plugins', async () => (await import('../screens/Plugins')).PluginsScreen),
  screen('/plugins/:id/settings', 'read', 'shell.screen.plugin_settings', async () => (await import('../screens/Plugins')).PluginSettingsScreen),
  screen('/ext/:plugin/:page', 'read', 'shell.screen.plugin_page', async () => (await import('../ext/PluginPageScreen')).PluginPageScreen),
  screen('/users', 'list_users', 'shell.screen.users', async () => (await import('../screens/Users')).UsersScreen),
  screen('/users/new', 'create_users', 'shell.screen.users', async () => (await import('../screens/Users')).UsersScreen),
  screen('/users/:id', 'edit_users', 'shell.screen.users', async () => (await import('../screens/Users')).UsersScreen),
  screen('/profile', 'read', 'shell.screen.profile', async () => (await import('../screens/Profile')).ProfileScreen),
  screen('/tools', 'read', 'shell.screen.tools', async () => (await import('../screens/Tools')).ToolsScreen),
  screen('/tools/site-health', 'manage_options', 'shell.screen.site_health', async () => (await import('../screens/Tools')).SiteHealthScreen),
  screen(
    '/tools/privacy',
    ['export_others_personal_data', 'erase_others_personal_data'],
    'shell.screen.privacy',
    async () => (await import('../screens/Tools')).PrivacyScreen,
  ),
  screen('/tools/webhooks', 'manage_options', 'shell.screen.webhooks', async () => (await import('../screens/Tools')).WebhooksScreen),
  screen('/tools/import', 'import', 'shell.screen.import', async () => (await import('../screens/Tools')).ImportScreen),
  screen('/tools/export', 'export', 'shell.screen.export', async () => (await import('../screens/Tools')).ExportScreen),
  screen('/settings/updates', 'update_core', 'shell.screen.updates', async () => (await import('../screens/Settings')).UpdatesScreen),
  screen('/settings/languages', 'manage_options', 'shell.screen.languages', async () => (await import('../screens/Languages')).LanguagesScreen),
  screen('/settings/:section', 'manage_options', 'shell.screen.settings', async () => (await import('../screens/Settings')).SettingsScreen),
  screen('/translations', 'manage_translations', 'shell.screen.translations', async () => (await import('../screens/Translations')).TranslationsScreen),
];
