// Meta capabilities (PLAN 6.3, 14.4). mapMetaCap is pure: it turns a meta capability and the stored objects into
// the primitive capabilities needed. The server's can() then runs the caps.map_meta filter over that list.
import type { PostStatus } from '../schema/types.js';
import { capabilitySet, roleCapabilities, type Role } from './table.js';

/** Never granted: a meta capability that nobody may use on this object maps to it. */
export const DO_NOT_ALLOW = 'do_not_allow';

/** The acting user. `caps` is the resolved list (role, plugins, user.capabilities); without it the role's table row. */
export interface CapUser {
  id: number;
  role: Role;
  caps?: Iterable<string>;
}

/** A post as stored (14.4: object checks use the stored row, not the request body). */
export interface CapPost {
  type: string;
  status: PostStatus;
  authorId: number | null;
  /** For plugin post types: the registered capabilityType. */
  capabilityType?: 'post' | 'page';
  /** False for post types registered with public: false; default true. */
  publicType?: boolean;
}

export interface CapComment {
  post: CapPost;
  /** The change sets the comment's status (approve, spam, trash). */
  statusChange?: boolean;
}

export interface CapUserTarget {
  id: number;
  /** The change sets the user's role. */
  roleChange?: boolean;
  /** The target is the only active administrator. */
  lastAdministrator?: boolean;
}

export interface CapTerm {
  taxonomy: string;
  /** Creating a new term rather than assigning an existing one. */
  creating?: boolean;
  /** Plugin taxonomies: their own capabilities (TaxonomyDef.capability). */
  capability?: { manage: string; assign: string };
}

export interface CapMedia {
  authorId: number | null;
}

export interface MetaCapObjects {
  edit_post: CapPost;
  delete_post: CapPost;
  read_post: CapPost;
  publish_post: CapPost;
  edit_comment: CapComment;
  edit_user: CapUserTarget;
  delete_user: CapUserTarget;
  assign_term: CapTerm;
  edit_term: CapTerm;
  delete_term: CapTerm;
  edit_media: CapMedia;
  delete_media: CapMedia;
  edit_part: { area: string };
  use_plugin_page: { capability: string };
}

export type MetaCap = keyof MetaCapObjects;

export const META_CAPS: readonly MetaCap[] = [
  'edit_post',
  'delete_post',
  'read_post',
  'publish_post',
  'edit_comment',
  'edit_user',
  'delete_user',
  'assign_term',
  'edit_term',
  'delete_term',
  'edit_media',
  'delete_media',
  'edit_part',
  'use_plugin_page',
];

export function isMetaCap(cap: string): cap is MetaCap {
  return (META_CAPS as readonly string[]).includes(cap);
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function isPost(v: unknown): v is CapPost {
  return isObject(v) && typeof v['type'] === 'string' && typeof v['status'] === 'string' && 'authorId' in v;
}

function owns(user: CapUser | null, authorId: number | null): boolean {
  return user !== null && authorId !== null && user.id === authorId;
}

function editOrDelete(action: 'edit' | 'delete', user: CapUser | null, p: CapPost): string[] {
  const set = capabilitySet(p.type, p.capabilityType);
  const published = p.status === 'published';
  if (owns(user, p.authorId)) {
    if (published || p.status === 'scheduled') return [action === 'edit' ? set.editPublished : set.deletePublished];
    return [action === 'edit' ? set.edit : set.delete];
  }
  const caps = [action === 'edit' ? set.editOthers : set.deleteOthers];
  if (published) caps.push(action === 'edit' ? set.editPublished : set.deletePublished);
  if (p.status === 'private') caps.push(action === 'edit' ? set.editPrivate : set.deletePrivate);
  return [...new Set(caps)];
}

/**
 * The primitive capabilities a meta capability needs on an object (6.3). A capability that is not a meta capability
 * maps to itself. [] means anyone, visitors included (a published post of a public type); a meta capability
 * without its object, or one nobody may use here (deleting yourself, changing your own role, deleting the last
 * administrator), maps to [DO_NOT_ALLOW].
 */
export function mapMetaCap<C extends MetaCap>(cap: C, user: CapUser | null, object: MetaCapObjects[C]): string[];
export function mapMetaCap(cap: string, user: CapUser | null, object?: unknown): string[];
export function mapMetaCap(cap: string, user: CapUser | null, object?: unknown): string[] {
  if (!isMetaCap(cap)) return [cap];
  if (!isObject(object)) return [DO_NOT_ALLOW];
  switch (cap) {
    case 'edit_post':
    case 'delete_post': {
      if (!isPost(object)) return [DO_NOT_ALLOW];
      return editOrDelete(cap === 'edit_post' ? 'edit' : 'delete', user, object);
    }
    case 'read_post': {
      if (!isPost(object)) return [DO_NOT_ALLOW];
      const special = object.type === 'pattern' || object.type === 'part';
      if (object.status === 'published' && object.publicType !== false && !special) return [];
      if (object.status === 'private') {
        if (owns(user, object.authorId)) return ['read'];
        return [capabilitySet(object.type, object.capabilityType).readPrivate];
      }
      // Drafts, pending and scheduled posts, and published posts of types that are not public.
      return editOrDelete('edit', user, object);
    }
    case 'publish_post': {
      if (!isPost(object)) return [DO_NOT_ALLOW];
      return [capabilitySet(object.type, object.capabilityType).publish];
    }
    case 'edit_comment': {
      const post = object['post'];
      if (!isPost(post)) return [DO_NOT_ALLOW];
      const caps = editOrDelete('edit', user, post);
      if (object['statusChange'] === true) caps.push('moderate_comments');
      return caps;
    }
    case 'edit_user': {
      const id = object['id'];
      if (typeof id !== 'number') return [DO_NOT_ALLOW];
      const self = user !== null && user.id === id;
      if (object['roleChange'] === true) return self ? [DO_NOT_ALLOW] : ['edit_users', 'promote_users'];
      return self ? ['read'] : ['edit_users'];
    }
    case 'delete_user': {
      const id = object['id'];
      if (typeof id !== 'number') return [DO_NOT_ALLOW];
      if ((user !== null && user.id === id) || object['lastAdministrator'] === true) return [DO_NOT_ALLOW];
      return ['delete_users'];
    }
    case 'assign_term':
    case 'edit_term':
    case 'delete_term': {
      const taxonomy = object['taxonomy'];
      if (typeof taxonomy !== 'string') return [DO_NOT_ALLOW];
      const own = object['capability'];
      const custom =
        isObject(own) && typeof own['manage'] === 'string' && typeof own['assign'] === 'string'
          ? { manage: own['manage'], assign: own['assign'] }
          : null;
      const manage = custom?.manage ?? 'manage_categories';
      if (cap !== 'assign_term') return [manage];
      if (object['creating'] === true) return [taxonomy === 'tag' ? 'edit_posts' : manage];
      return [custom?.assign ?? 'edit_posts'];
    }
    case 'edit_media':
    case 'delete_media': {
      const authorId = object['authorId'];
      if (authorId !== null && typeof authorId !== 'number') return [DO_NOT_ALLOW];
      if (owns(user, authorId)) return ['upload_files'];
      return [cap === 'edit_media' ? 'edit_others_posts' : 'delete_others_posts'];
    }
    case 'edit_part':
      return ['edit_theme_options'];
    case 'use_plugin_page': {
      const needed = object['capability'];
      return typeof needed === 'string' && needed !== '' ? [needed] : [DO_NOT_ALLOW];
    }
  }
}

/**
 * True when the user has every primitive capability `cap` maps to on `object`. Visitors (null) pass only where
 * mapMetaCap needs nothing. The server wraps this with the caps.map_meta and user.capabilities filters (14.4).
 */
export function can(user: CapUser | null, cap: string, object?: unknown): boolean {
  const needed = mapMetaCap(cap, user, object);
  if (needed.length === 0) return true;
  if (user === null || needed.includes(DO_NOT_ALLOW)) return false;
  const has = user.caps !== undefined ? new Set(user.caps) : roleCapabilities(user.role);
  return needed.every((c) => has.has(c));
}
