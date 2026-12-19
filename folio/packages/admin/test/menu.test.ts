import type { AdminMenuItem } from '@folio/shared/hooks';
import { describe, expect, it } from 'vitest';
import { createEnglishTranslate } from '../src/app/i18n';
import { buildCoreMenu, capabilityOf, routerPath } from '../src/app/menu';
import { loginPathFor, safeNextPath } from '../src/app/navigation';
import { canOpen, userCan } from '../src/app/session';
import { isCurrent } from '../src/app/SideMenu';
import { demoUser } from './helpers';
import type { Role } from '@folio/shared/caps';

const t = createEnglishTranslate();

function menuFor(role: Role): AdminMenuItem[] {
  const me = demoUser(role);
  return buildCoreMenu(t, (capability) => canOpen(me, capability));
}

function labels(items: AdminMenuItem[]): string[] {
  return items.map((item) => item.label);
}

describe('capabilities in the admin', () => {
  it('checks the user caps, and refuses a visitor', () => {
    const editor = demoUser('editor');
    expect(userCan(editor, 'edit_others_posts')).toBe(true);
    expect(userCan(editor, 'manage_options')).toBe(false);
    expect(userCan(null, 'read')).toBe(false);
    expect(canOpen(null, null)).toBe(true);
  });

  it('opens a screen with a list of capabilities when the user has any one', () => {
    const admin = demoUser('administrator');
    const onlyExport = demoUser('editor', { caps: ['read', 'export_others_personal_data'] });
    const list = ['export_others_personal_data', 'erase_others_personal_data'] as const;
    expect(canOpen(admin, list)).toBe(true);
    expect(canOpen(onlyExport, list)).toBe(true);
    expect(canOpen(demoUser('editor'), list)).toBe(false);
  });

  it('reads each screen capability from routes.tsx', () => {
    expect(capabilityOf('/')).toBe('read');
    expect(capabilityOf('/settings/general')).toBe('manage_options');
    expect(capabilityOf('/settings/updates')).toBe('update_core');
    expect(capabilityOf('/terms/category')).toBe('manage_categories');
    expect(capabilityOf('/no/such/screen')).toBeUndefined();
  });
});

describe('core menu', () => {
  it('shows a subscriber the dashboard and the profile only', () => {
    const menu = menuFor('subscriber');
    expect(labels(menu)).toEqual(['Dashboard', 'Profile']);
    expect(menu[1]?.href).toBe('/admin/profile');
    expect(menu[1]?.children).toEqual([]);
  });

  it('shows a contributor posts without categories, and no tools', () => {
    const menu = menuFor('contributor');
    expect(labels(menu)).toEqual(['Dashboard', 'Posts', 'Comments', 'Profile']);
    expect(labels(menu[1]?.children ?? [])).toEqual(['All posts', 'Add new post']);
  });

  it('shows an editor content, comments, templates and translations', () => {
    const menu = menuFor('editor');
    expect(labels(menu)).toEqual(['Dashboard', 'Posts', 'Media', 'Pages', 'Comments', 'Templates', 'Profile', 'Translations']);
    expect(labels(menu.find((item) => item.id === 'posts')?.children ?? [])).toEqual([
      'All posts',
      'Add new post',
      'Categories',
      'Tags',
    ]);
    expect(menu.find((item) => item.id === 'pages')?.children[1]?.href).toBe('/admin/posts/new?type=page');
  });

  it('shows an administrator every group, settings with all sections', () => {
    const menu = menuFor('administrator');
    expect(labels(menu)).toEqual([
      'Dashboard',
      'Posts',
      'Media',
      'Pages',
      'Comments',
      'Appearance',
      'Plugins',
      'Users',
      'Tools',
      'Settings',
      'Translations',
    ]);
    const settings = menu.find((item) => item.id === 'settings');
    expect(settings?.href).toBe('/admin/settings/general');
    expect(labels(settings?.children ?? [])).toEqual([
      'General',
      'Writing',
      'Reading',
      'Discussion',
      'Media',
      'Permalinks',
      'Privacy',
      'Languages',
      'Updates',
    ]);
    expect(labels(menu.find((item) => item.id === 'tools')?.children ?? [])[0]).toBe('Available tools');
  });

  it('gives each group its icon key, also when one entry stands in for the group', () => {
    expect(menuFor('administrator').map((item) => item.icon)).toEqual([
      'layout-dashboard',
      'pin',
      'image',
      'file-text',
      'message-square',
      'palette',
      'plug',
      'users',
      'wrench',
      'settings',
      'languages',
    ]);
    expect(menuFor('subscriber')[1]?.icon).toBe('users');
  });

  it('marks the entry for the page the user is on, query included', () => {
    expect(isCurrent('/admin/posts/new', { pathname: '/posts/new', search: '' })).toBe(true);
    expect(isCurrent('/admin/posts/new', { pathname: '/posts/new', search: '?type=page' })).toBe(false);
    expect(isCurrent('/admin/posts/new?type=page', { pathname: '/posts/new', search: '?type=page' })).toBe(true);
    expect(isCurrent('/admin', { pathname: '/', search: '' })).toBe(true);
    expect(routerPath('/admin/settings/general')).toBe('/settings/general');
  });
});

describe('return path after login', () => {
  it('keeps admin paths and drops anything else', () => {
    expect(safeNextPath('/posts?status=draft')).toBe('/posts?status=draft');
    expect(safeNextPath('/admin/media')).toBe('/media');
    expect(safeNextPath('/admin')).toBe('/');
    expect(safeNextPath(null)).toBe('/');
    expect(safeNextPath('//evil.example.com/')).toBe('/');
    expect(safeNextPath('https://example.com/')).toBe('/');
    expect(safeNextPath('/\\evil.example.com')).toBe('/');
    expect(safeNextPath('/login')).toBe('/');
    expect(loginPathFor('/')).toBe('/login');
    expect(loginPathFor('/posts?status=draft')).toBe('/login?next=%2Fposts%3Fstatus%3Ddraft');
  });
});
