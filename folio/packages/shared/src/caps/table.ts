// Roles and primitive capabilities (PLAN 6.1, 6.2, D9, D10, D23). Roles are fixed in v1; each role has everything
// of the role before it in ROLES.

export const ROLES = ['subscriber', 'contributor', 'author', 'editor', 'administrator'] as const;
export type Role = (typeof ROLES)[number];

export function isRole(s: unknown): s is Role {
  return typeof s === 'string' && (ROLES as readonly string[]).includes(s);
}

/** True when `role` is `min` or a role after it. */
export function roleAtLeast(role: Role, min: Role): boolean {
  return ROLES.indexOf(role) >= ROLES.indexOf(min);
}

/** The table of 6.1: each row's capabilities belong to `minRole` and every role after it. */
export const CAPABILITY_TABLE: readonly { minRole: Role; caps: readonly string[] }[] = [
  { minRole: 'subscriber', caps: ['read'] },
  { minRole: 'contributor', caps: ['edit_posts', 'delete_posts'] },
  { minRole: 'author', caps: ['upload_files', 'publish_posts', 'edit_published_posts', 'delete_published_posts'] },
  {
    minRole: 'editor',
    caps: ['edit_others_posts', 'delete_others_posts', 'read_private_posts', 'edit_private_posts', 'delete_private_posts'],
  },
  {
    minRole: 'editor',
    caps: [
      'edit_pages',
      'edit_others_pages',
      'edit_published_pages',
      'publish_pages',
      'delete_pages',
      'delete_others_pages',
      'delete_published_pages',
      'read_private_pages',
      'edit_private_pages',
      'delete_private_pages',
    ],
  },
  { minRole: 'editor', caps: ['manage_categories', 'moderate_comments', 'edit_templates', 'manage_translations'] },
  { minRole: 'administrator', caps: ['unfiltered_html'] },
  { minRole: 'administrator', caps: ['edit_theme_options', 'switch_themes', 'install_themes', 'delete_themes'] },
  { minRole: 'administrator', caps: ['activate_plugins', 'install_plugins', 'delete_plugins'] },
  { minRole: 'administrator', caps: ['list_users', 'create_users', 'edit_users', 'delete_users', 'promote_users'] },
  { minRole: 'administrator', caps: ['manage_options', 'import', 'export'] },
  { minRole: 'administrator', caps: ['export_others_personal_data', 'erase_others_personal_data'] },
  { minRole: 'administrator', caps: ['update_core'] },
];

/** Every core primitive capability, in table order. */
export const CORE_CAPABILITIES: readonly string[] = CAPABILITY_TABLE.flatMap((row) => row.caps);

/** Removed from everyone by FOLIO_DISALLOW_UNFILTERED_HTML=1. */
export const UNFILTERED_HTML = 'unfiltered_html';

/** Need FOLIO_ALLOW_FILE_MODS=1 as well as the role (D23). Activation does not. */
export const FILE_MOD_CAPS: readonly string[] = ['install_plugins', 'install_themes', 'delete_plugins', 'delete_themes'];

/** Administrator only; the user.capabilities filter can never grant them to a lower role (6.1). */
export const ADMIN_ONLY_CAPS: readonly string[] = [
  'export_others_personal_data',
  'erase_others_personal_data',
  'update_core',
];

/** The capabilities of each role from the table alone, before environment switches and plugins. */
export const ROLE_CAPABILITIES: Readonly<Record<Role, readonly string[]>> = {
  subscriber: capsFor('subscriber'),
  contributor: capsFor('contributor'),
  author: capsFor('author'),
  editor: capsFor('editor'),
  administrator: capsFor('administrator'),
};

function capsFor(role: Role): readonly string[] {
  return CAPABILITY_TABLE.filter((row) => roleAtLeast(role, row.minRole)).flatMap((row) => row.caps);
}

export interface RoleCapabilityOptions {
  /** FOLIO_DISALLOW_UNFILTERED_HTML=1. */
  disallowUnfilteredHtml?: boolean;
  /** FOLIO_ALLOW_FILE_MODS=1; without it FILE_MOD_CAPS are removed. */
  allowFileMods?: boolean;
  /** Capabilities of active plugins from their manifests: capability -> roles that get it. */
  pluginCapabilities?: Readonly<Record<string, readonly Role[]>>;
}

/** The capabilities a role has, with the environment switches and active plugins' capabilities applied. */
export function roleCapabilities(role: Role, opts: RoleCapabilityOptions = {}): Set<string> {
  const caps = new Set(ROLE_CAPABILITIES[role]);
  if (opts.disallowUnfilteredHtml) caps.delete(UNFILTERED_HTML);
  if (!opts.allowFileMods) for (const c of FILE_MOD_CAPS) caps.delete(c);
  for (const [cap, roles] of Object.entries(opts.pluginCapabilities ?? {})) {
    if (roles.includes(role) && !CORE_CAPABILITIES.includes(cap)) caps.add(cap);
  }
  return caps;
}

/**
 * Applies the rules that hold after the user.capabilities filter (6.1): administrator-only capabilities are
 * removed from anyone below administrator, and unfiltered_html stays off when the environment turns it off.
 */
export function clampFilteredCapabilities(role: Role, caps: Iterable<string>, opts: RoleCapabilityOptions = {}): Set<string> {
  const out = new Set(caps);
  if (role !== 'administrator') for (const c of ADMIN_ONLY_CAPS) out.delete(c);
  if (opts.disallowUnfilteredHtml) out.delete(UNFILTERED_HTML);
  if (!opts.allowFileMods) for (const c of FILE_MOD_CAPS) out.delete(c);
  return out;
}

/**
 * True when a plugin capability name carries the plugin id with hyphens as underscores, either as a prefix and an
 * underscore (`forms_view_submissions`) or after `use_` (`use_ai_assistant`), and is not a core capability.
 */
export function isPluginCapabilityName(pluginId: string, cap: string): boolean {
  const id = pluginId.replace(/-/g, '_');
  if (CORE_CAPABILITIES.includes(cap) || !/^[a-z][a-z0-9_]{0,63}$/.test(cap)) return false;
  return cap === `use_${id}` || (cap.startsWith(`${id}_`) && cap.length > id.length + 1);
}

/** The actions a post type's capability set names (6.2). */
export interface CapabilitySet {
  edit: string;
  editOthers: string;
  editPublished: string;
  editPrivate: string;
  publish: string;
  delete: string;
  deleteOthers: string;
  deletePublished: string;
  deletePrivate: string;
  readPrivate: string;
}

function setOf(suffix: 'posts' | 'pages'): CapabilitySet {
  return {
    edit: `edit_${suffix}`,
    editOthers: `edit_others_${suffix}`,
    editPublished: `edit_published_${suffix}`,
    editPrivate: `edit_private_${suffix}`,
    publish: `publish_${suffix}`,
    delete: `delete_${suffix}`,
    deleteOthers: `delete_others_${suffix}`,
    deletePublished: `delete_published_${suffix}`,
    deletePrivate: `delete_private_${suffix}`,
    readPrivate: `read_private_${suffix}`,
  };
}

function single(cap: string): CapabilitySet {
  return {
    edit: cap,
    editOthers: cap,
    editPublished: cap,
    editPrivate: cap,
    publish: cap,
    delete: cap,
    deleteOthers: cap,
    deletePublished: cap,
    deletePrivate: cap,
    readPrivate: cap,
  };
}

/**
 * The capability set of a post type (6.2): `post` and plugin types with capabilityType 'post' use `*_posts`, `page`
 * and capabilityType 'page' `*_pages`, `pattern` uses edit_templates and `part` edit_theme_options for every action.
 */
export function capabilitySet(postType: string, capabilityType?: 'post' | 'page'): CapabilitySet {
  if (postType === 'pattern') return single('edit_templates');
  if (postType === 'part') return single('edit_theme_options');
  if (postType === 'page') return setOf('pages');
  if (postType === 'post') return setOf('posts');
  return setOf(capabilityType === 'page' ? 'pages' : 'posts');
}
