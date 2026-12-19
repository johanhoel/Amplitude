import { describe, expect, it } from 'vitest';
import {
  ADMIN_ONLY_CAPS,
  CORE_CAPABILITIES,
  DO_NOT_ALLOW,
  META_CAPS,
  ROLES,
  ROLE_CAPABILITIES,
  can,
  capabilitySet,
  clampFilteredCapabilities,
  isMetaCap,
  isPluginCapabilityName,
  isRole,
  mapMetaCap,
  roleAtLeast,
  roleCapabilities,
  type CapPost,
  type CapUser,
} from '@folio/shared/caps';

const author: CapUser = { id: 3, role: 'author' };
const otherAuthor: CapUser = { id: 4, role: 'author' };
const editor: CapUser = { id: 2, role: 'editor' };
const admin: CapUser = { id: 1, role: 'administrator' };
const contributor: CapUser = { id: 5, role: 'contributor' };
const subscriber: CapUser = { id: 6, role: 'subscriber' };

function post(status: CapPost['status'], extra: Partial<CapPost> = {}): CapPost {
  return { type: 'post', status, authorId: 3, ...extra };
}

describe('roles and the capability table', () => {
  it('lists roles from lowest to highest', () => {
    expect(ROLES).toEqual(['subscriber', 'contributor', 'author', 'editor', 'administrator']);
    expect(isRole('editor')).toBe(true);
    expect(isRole('owner')).toBe(false);
    expect(roleAtLeast('editor', 'author')).toBe(true);
    expect(roleAtLeast('author', 'editor')).toBe(false);
  });

  it('gives each role everything of the role before it', () => {
    for (let i = 1; i < ROLES.length; i++) {
      const lower = ROLE_CAPABILITIES[ROLES[i - 1]!];
      const higher = new Set(ROLE_CAPABILITIES[ROLES[i]!]);
      for (const cap of lower) expect(higher.has(cap)).toBe(true);
      expect(higher.size).toBeGreaterThan(lower.length);
    }
    expect(ROLE_CAPABILITIES.subscriber).toEqual(['read']);
    expect(ROLE_CAPABILITIES.contributor).toEqual(['read', 'edit_posts', 'delete_posts']);
    expect(ROLE_CAPABILITIES.author).toContain('upload_files');
    expect(ROLE_CAPABILITIES.author).not.toContain('edit_others_posts');
    expect(ROLE_CAPABILITIES.editor).toContain('manage_translations');
    expect(ROLE_CAPABILITIES.editor).toContain('delete_private_pages');
    expect(ROLE_CAPABILITIES.editor).not.toContain('unfiltered_html');
    expect(ROLE_CAPABILITIES.administrator).toEqual([...CORE_CAPABILITIES]);
    expect(new Set(CORE_CAPABILITIES).size).toBe(CORE_CAPABILITIES.length);
    expect(CORE_CAPABILITIES).toHaveLength(45);
  });

  it('applies the environment switches', () => {
    const plain = roleCapabilities('administrator');
    expect(plain.has('unfiltered_html')).toBe(true);
    expect(plain.has('activate_plugins')).toBe(true);
    expect(plain.has('install_plugins')).toBe(false);
    expect(plain.has('delete_themes')).toBe(false);
    const mods = roleCapabilities('administrator', { allowFileMods: true });
    expect(mods.has('install_plugins')).toBe(true);
    expect(mods.has('install_themes')).toBe(true);
    expect(roleCapabilities('administrator', { disallowUnfilteredHtml: true }).has('unfiltered_html')).toBe(false);
  });

  it('adds plugin capabilities to the roles that get them, never core names', () => {
    const pluginCapabilities = {
      forms_view_submissions: ['administrator', 'editor'] as const,
      update_core: ['editor'] as const,
    };
    expect(roleCapabilities('editor', { pluginCapabilities }).has('forms_view_submissions')).toBe(true);
    expect(roleCapabilities('author', { pluginCapabilities }).has('forms_view_submissions')).toBe(false);
    expect(roleCapabilities('editor', { pluginCapabilities }).has('update_core')).toBe(false);
  });

  it('clamps filtered capabilities', () => {
    const extra = [...ROLE_CAPABILITIES.editor, ...ADMIN_ONLY_CAPS, 'unfiltered_html', 'install_plugins', 'use_ai_assistant'];
    const clamped = clampFilteredCapabilities('editor', extra, { disallowUnfilteredHtml: true });
    for (const cap of ADMIN_ONLY_CAPS) expect(clamped.has(cap)).toBe(false);
    expect(clamped.has('unfiltered_html')).toBe(false);
    expect(clamped.has('install_plugins')).toBe(false);
    expect(clamped.has('use_ai_assistant')).toBe(true);
    expect(clampFilteredCapabilities('administrator', ADMIN_ONLY_CAPS).size).toBe(ADMIN_ONLY_CAPS.length);
  });

  it('checks plugin capability names', () => {
    expect(isPluginCapabilityName('forms', 'forms_view_submissions')).toBe(true);
    expect(isPluginCapabilityName('ai-assistant', 'use_ai_assistant')).toBe(true);
    expect(isPluginCapabilityName('ai-assistant', 'ai_assistant_settings')).toBe(true);
    expect(isPluginCapabilityName('forms', 'forms_')).toBe(false);
    expect(isPluginCapabilityName('forms', 'view_forms')).toBe(false);
    expect(isPluginCapabilityName('forms', 'Forms_view')).toBe(false);
    expect(isPluginCapabilityName('import', 'import')).toBe(false);
  });

  it('maps post types to capability sets', () => {
    expect(capabilitySet('post').edit).toBe('edit_posts');
    expect(capabilitySet('page').deleteOthers).toBe('delete_others_pages');
    expect(capabilitySet('event').publish).toBe('publish_posts');
    expect(capabilitySet('doc', 'page').readPrivate).toBe('read_private_pages');
    expect(new Set(Object.values(capabilitySet('pattern')))).toEqual(new Set(['edit_templates']));
    expect(new Set(Object.values(capabilitySet('part')))).toEqual(new Set(['edit_theme_options']));
  });
});

describe('mapMetaCap (6.3)', () => {
  it('passes primitive capabilities through and refuses a missing object', () => {
    expect(mapMetaCap('manage_options', admin)).toEqual(['manage_options']);
    expect(mapMetaCap('edit_post', admin)).toEqual([DO_NOT_ALLOW]);
    expect(mapMetaCap('edit_post', admin, { type: 'post' })).toEqual([DO_NOT_ALLOW]);
    expect(META_CAPS.every(isMetaCap)).toBe(true);
    expect(isMetaCap('read')).toBe(false);
  });

  it('edit_post and delete_post', () => {
    expect(mapMetaCap('edit_post', author, post('draft'))).toEqual(['edit_posts']);
    expect(mapMetaCap('edit_post', author, post('pending'))).toEqual(['edit_posts']);
    expect(mapMetaCap('edit_post', author, post('published'))).toEqual(['edit_published_posts']);
    expect(mapMetaCap('edit_post', author, post('scheduled'))).toEqual(['edit_published_posts']);
    expect(mapMetaCap('edit_post', author, post('private'))).toEqual(['edit_posts']);
    expect(mapMetaCap('edit_post', editor, post('draft'))).toEqual(['edit_others_posts']);
    expect(mapMetaCap('edit_post', editor, post('published'))).toEqual(['edit_others_posts', 'edit_published_posts']);
    expect(mapMetaCap('edit_post', editor, post('private'))).toEqual(['edit_others_posts', 'edit_private_posts']);
    expect(mapMetaCap('delete_post', author, post('published'))).toEqual(['delete_published_posts']);
    expect(mapMetaCap('delete_post', editor, post('private', { type: 'page' }))).toEqual([
      'delete_others_pages',
      'delete_private_pages',
    ]);
    expect(mapMetaCap('edit_post', editor, post('draft', { authorId: null }))).toEqual(['edit_others_posts']);
    expect(mapMetaCap('edit_post', editor, post('draft', { type: 'pattern' }))).toEqual(['edit_templates']);
    expect(mapMetaCap('edit_post', editor, post('published', { type: 'event', capabilityType: 'page' }))).toEqual([
      'edit_others_pages',
      'edit_published_pages',
    ]);
  });

  it('read_post', () => {
    expect(mapMetaCap('read_post', null, post('published'))).toEqual([]);
    expect(mapMetaCap('read_post', null, post('published', { publicType: false }))).toEqual([
      'edit_others_posts',
      'edit_published_posts',
    ]);
    expect(mapMetaCap('read_post', null, post('published', { type: 'part' }))).toEqual(['edit_theme_options']);
    expect(mapMetaCap('read_post', author, post('private'))).toEqual(['read']);
    expect(mapMetaCap('read_post', editor, post('private'))).toEqual(['read_private_posts']);
    expect(mapMetaCap('read_post', editor, post('private', { type: 'page' }))).toEqual(['read_private_pages']);
    expect(mapMetaCap('read_post', author, post('draft'))).toEqual(['edit_posts']);
    expect(mapMetaCap('read_post', otherAuthor, post('draft'))).toEqual(['edit_others_posts']);
  });

  it('publish_post and edit_comment', () => {
    expect(mapMetaCap('publish_post', author, post('draft'))).toEqual(['publish_posts']);
    expect(mapMetaCap('publish_post', author, post('draft', { type: 'page' }))).toEqual(['publish_pages']);
    expect(mapMetaCap('edit_comment', author, { post: post('published') })).toEqual(['edit_published_posts']);
    expect(mapMetaCap('edit_comment', editor, { post: post('draft'), statusChange: true })).toEqual([
      'edit_others_posts',
      'moderate_comments',
    ]);
    expect(mapMetaCap('edit_comment', editor, { post: {} as CapPost })).toEqual([DO_NOT_ALLOW]);
  });

  it('edit_user and delete_user', () => {
    expect(mapMetaCap('edit_user', author, { id: 3 })).toEqual(['read']);
    expect(mapMetaCap('edit_user', author, { id: 4 })).toEqual(['edit_users']);
    expect(mapMetaCap('edit_user', admin, { id: 4, roleChange: true })).toEqual(['edit_users', 'promote_users']);
    expect(mapMetaCap('edit_user', admin, { id: 1, roleChange: true })).toEqual([DO_NOT_ALLOW]);
    expect(mapMetaCap('delete_user', admin, { id: 4 })).toEqual(['delete_users']);
    expect(mapMetaCap('delete_user', admin, { id: 1 })).toEqual([DO_NOT_ALLOW]);
    expect(mapMetaCap('delete_user', admin, { id: 7, lastAdministrator: true })).toEqual([DO_NOT_ALLOW]);
  });

  it('terms', () => {
    expect(mapMetaCap('assign_term', contributor, { taxonomy: 'category' })).toEqual(['edit_posts']);
    expect(mapMetaCap('assign_term', contributor, { taxonomy: 'tag', creating: true })).toEqual(['edit_posts']);
    expect(mapMetaCap('assign_term', contributor, { taxonomy: 'category', creating: true })).toEqual([
      'manage_categories',
    ]);
    expect(mapMetaCap('edit_term', editor, { taxonomy: 'tag' })).toEqual(['manage_categories']);
    expect(mapMetaCap('delete_term', editor, { taxonomy: 'category' })).toEqual(['manage_categories']);
    const capability = { manage: 'events_manage_venues', assign: 'events_edit' };
    expect(mapMetaCap('edit_term', editor, { taxonomy: 'venue', capability })).toEqual(['events_manage_venues']);
    expect(mapMetaCap('assign_term', editor, { taxonomy: 'venue', capability })).toEqual(['events_edit']);
    expect(mapMetaCap('assign_term', editor, { taxonomy: 'venue', capability, creating: true })).toEqual([
      'events_manage_venues',
    ]);
  });

  it('media, parts and plugin pages', () => {
    expect(mapMetaCap('edit_media', author, { authorId: 3 })).toEqual(['upload_files']);
    expect(mapMetaCap('edit_media', author, { authorId: 4 })).toEqual(['edit_others_posts']);
    expect(mapMetaCap('delete_media', author, { authorId: null })).toEqual(['delete_others_posts']);
    expect(mapMetaCap('edit_part', editor, { area: 'header' })).toEqual(['edit_theme_options']);
    expect(mapMetaCap('use_plugin_page', editor, { capability: 'forms_view_submissions' })).toEqual([
      'forms_view_submissions',
    ]);
    expect(mapMetaCap('use_plugin_page', editor, { capability: '' })).toEqual([DO_NOT_ALLOW]);
  });
});

describe('can', () => {
  it('checks the role table through mapMetaCap', () => {
    expect(can(null, 'read_post', post('published'))).toBe(true);
    expect(can(null, 'read_post', post('draft'))).toBe(false);
    expect(can(null, 'read')).toBe(false);
    expect(can(subscriber, 'read')).toBe(true);
    expect(can(contributor, 'edit_post', post('draft', { authorId: 5 }))).toBe(true);
    expect(can(contributor, 'edit_post', post('published', { authorId: 5 }))).toBe(false);
    expect(can(contributor, 'publish_post', post('draft', { authorId: 5 }))).toBe(false);
    expect(can(author, 'edit_post', post('published'))).toBe(true);
    expect(can(otherAuthor, 'edit_post', post('draft'))).toBe(false);
    expect(can(editor, 'edit_post', post('private'))).toBe(true);
    expect(can(editor, 'edit_post', post('draft', { type: 'part' }))).toBe(false);
    expect(can(admin, 'edit_post', post('draft', { type: 'part' }))).toBe(true);
    expect(can(admin, 'delete_user', { id: 1 })).toBe(false);
    expect(can(admin, 'manage_options')).toBe(true);
    expect(can(editor, 'manage_options')).toBe(false);
  });

  it('uses resolved caps when given', () => {
    const withPlugin: CapUser = { id: 9, role: 'author', caps: [...ROLE_CAPABILITIES.author, 'use_ai_assistant'] };
    expect(can(withPlugin, 'use_ai_assistant')).toBe(true);
    expect(can(author, 'use_ai_assistant')).toBe(false);
    expect(can(withPlugin, 'use_plugin_page', { capability: 'use_ai_assistant' })).toBe(true);
  });
});
