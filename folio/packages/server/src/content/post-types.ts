// The post type registry (PLAN 3.5, 6.2): core's `post` and `page`, and the types plugins register with
// api.content.registerPostType. Synced patterns (`pattern`) and template parts (`part`) arrive with the templates
// work (W11), which registers them here with the owner `core`.
import type { PostTypeDef } from '@folio/plugin-api';

export type RegisteredPostType = PostTypeDef & { owner: string };

const NAME_RE = /^[a-z][a-z0-9_]{0,19}$/;
/** Names plugins may not take: core's types and the ones core keeps for itself. */
const RESERVED_NAMES = new Set(['post', 'page', 'pattern', 'part', 'attachment', 'revision', 'template', 'media', 'menu']);

const CORE_TYPES: readonly PostTypeDef[] = [
  {
    name: 'post',
    labels: { singular: 'content.types.post.singular', plural: 'content.types.post.plural', addNew: 'content.types.post.add_new' },
    public: true,
    hierarchical: false,
    hasArchive: false,
    rewrite: { slug: '' },
    supports: ['title', 'editor', 'excerpt', 'featured_image', 'comments', 'revisions', 'author'],
    capabilityType: 'post',
    taxonomies: ['category', 'tag'],
    menu: { show: true, icon: 'file-text', position: 5 },
    translatable: true,
    searchable: true,
    inFeeds: true,
    inSitemap: true,
  },
  {
    name: 'page',
    labels: { singular: 'content.types.page.singular', plural: 'content.types.page.plural', addNew: 'content.types.page.add_new' },
    public: true,
    hierarchical: true,
    hasArchive: false,
    rewrite: { slug: '' },
    supports: ['title', 'editor', 'excerpt', 'featured_image', 'comments', 'revisions', 'author', 'page_attributes', 'templates'],
    capabilityType: 'page',
    taxonomies: [],
    menu: { show: true, icon: 'file', position: 20 },
    translatable: true,
    searchable: true,
    inFeeds: false,
    inSitemap: true,
  },
];

const types = new Map<string, RegisteredPostType>(CORE_TYPES.map((def) => [def.name, { ...def, owner: 'core' }]));

/** Thrown for a malformed name or a name that is taken. */
export class PostTypeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PostTypeError';
  }
}

/** Registers a post type; the owner defaults to `core`. */
export function registerPostType(def: PostTypeDef, owner = 'core'): void {
  if (typeof def.name !== 'string' || !NAME_RE.test(def.name)) {
    throw new PostTypeError(`Post type name "${String(def.name)}" must match ${NAME_RE.source}`);
  }
  const coreOnly = RESERVED_NAMES.has(def.name) && owner !== 'core';
  if (coreOnly || types.has(def.name)) throw new PostTypeError(`Post type "${def.name}" is already registered or reserved`);
  if (def.capabilityType !== 'post' && def.capabilityType !== 'page') {
    throw new PostTypeError(`Post type "${def.name}": capabilityType must be 'post' or 'page'`);
  }
  types.set(def.name, { ...def, owner });
}

export function getPostType(name: string): RegisteredPostType | undefined {
  return types.get(name);
}

/** Every registered post type, core first. */
export function allPostTypes(): RegisteredPostType[] {
  const all = [...types.values()];
  return [...all.filter((t) => t.owner === 'core'), ...all.filter((t) => t.owner !== 'core')];
}

/** Removes the types a plugin registered (deactivation, 9.4). Their posts stay in the database. */
export function unregisterPostTypes(owner: string): void {
  if (owner === 'core') return;
  for (const [name, def] of types) if (def.owner === owner) types.delete(name);
}

/** True when the type supports a feature (`revisions`, `comments`, `page_attributes`, ...). */
export function supports(type: RegisteredPostType | undefined, feature: PostTypeDef['supports'][number]): boolean {
  return type?.supports.includes(feature) ?? false;
}

/** Types whose posts the public search finds (13.8): `searchable`, which defaults to `public`. */
export function searchableTypes(): string[] {
  return allPostTypes()
    .filter((t) => t.searchable ?? t.public)
    .map((t) => t.name);
}
