// The document panel's rules (PLAN 12.9) without rendering: visibility, field errors, the publish date, the
// permalink with an edited slug, the post as the editor loads it, and the post type's features and layouts.
import type { Post } from '@folio/shared/hooks';
import { describe, expect, it } from 'vitest';
import { fieldError, isFuture, visibilityOf, visibilityPatch } from '../../../src/editor/document/fields';
import { capabilityTypeOf, layoutsFor, supportsFeature, type PostTypeInfo } from '../../../src/editor/document/info';
import { postFields, postLoad } from '../../../src/editor/document/post';
import { permalinkPreview } from '../../../src/editor/document/slug';
import type { ServerError } from '../../../src/editor/store/doc-store';

describe('visibilityOf', () => {
  it('reads private from the status', () => {
    expect(visibilityOf({ status: 'private', password: null }, true)).toBe('private');
  });

  it('reads a typed password, and an empty one as public', () => {
    expect(visibilityOf({ status: 'draft', password: 'secret' }, false)).toBe('password');
    expect(visibilityOf({ status: 'draft', password: '' }, true)).toBe('public');
  });

  it('falls back to whether the stored post has a password', () => {
    expect(visibilityOf({ status: 'published', password: null }, true)).toBe('password');
    expect(visibilityOf({ status: 'published', password: null }, false)).toBe('public');
  });
});

describe('visibilityPatch', () => {
  it('makes a post private and removes its password', () => {
    expect(visibilityPatch('private', { status: 'published' }, 'published')).toEqual({ status: 'private', password: '' });
  });

  it('goes back to the server status when leaving private', () => {
    expect(visibilityPatch('public', { status: 'private' }, 'draft')).toEqual({ status: 'draft', password: '' });
  });

  it('publishes when the post is private on the server too', () => {
    expect(visibilityPatch('public', { status: 'private' }, 'private')).toEqual({ status: 'published', password: '' });
  });

  it('keeps the stored password when password protection is chosen', () => {
    expect(visibilityPatch('password', { status: 'published' }, 'published')).toEqual({ status: 'published', password: null });
  });
});

describe('fieldError', () => {
  const errors: ServerError[] = [
    { path: 'blocks.0.attrs.alt', code: 'invalid', message: 'Alt text missing', blockId: 'b_aaaaaaaaaa' },
    { path: 'slug', code: 'taken', message: 'That slug is taken' },
    { path: 'publishedAt.value', code: 'invalid', message: 'Not a date' },
  ];

  it('finds the message of a post field', () => {
    expect(fieldError(errors, 'slug')).toBe('That slug is taken');
    expect(fieldError(errors, 'publishedAt')).toBe('Not a date');
  });

  it('leaves block errors to the canvas', () => {
    expect(fieldError(errors, 'blocks')).toBeNull();
    expect(fieldError(errors, 'title')).toBeNull();
  });
});

describe('isFuture', () => {
  it('is true only for a date ahead of now', () => {
    expect(isFuture(2_000, 1_000)).toBe(true);
    expect(isFuture(1_000, 1_000)).toBe(false);
    expect(isFuture(null, 1_000)).toBe(false);
  });
});

describe('permalinkPreview', () => {
  it('puts the edited slug in place of the saved one', () => {
    expect(permalinkPreview('/about/', 'about', 'about-us')).toBe('/about-us/');
    expect(permalinkPreview('/2026/12/hello', 'hello', 'hello-world')).toBe('/2026/12/hello-world');
    expect(permalinkPreview('https://site.invalid/team/', 'team', 'people')).toBe('https://site.invalid/people/');
  });

  it('keeps a link that does not end in the saved slug', () => {
    expect(permalinkPreview('/?p=12', 'draft-slug', 'other')).toBe('/?p=12');
    expect(permalinkPreview('/about/', '', 'other')).toBe('/about/');
    expect(permalinkPreview('/about/', 'about', '')).toBe('/about/');
  });
});

function post(over: Partial<Post> = {}): Post {
  return {
    id: 12,
    type: 'page',
    status: 'draft',
    lang: 'en',
    translationOf: null,
    title: 'About',
    slug: 'about',
    excerpt: '',
    doc: { v: 1, blocks: [] },
    authorId: 3,
    authorName: 'Editor',
    parentId: null,
    menuOrder: 0,
    featuredMediaId: null,
    layout: '',
    commentStatus: 'closed',
    sticky: false,
    hasPassword: true,
    publishedAt: null,
    createdAt: 1_000,
    updatedAt: 2_000,
    version: 5,
    link: '/?p=12',
    terms: {},
    meta: {},
    ...over,
  } as Post;
}

describe('postFields and postLoad', () => {
  it('leaves the stored password alone', () => {
    expect(postFields(post()).password).toBeNull();
  });

  it('loads the post with its version and the time it was saved', () => {
    const load = postLoad(post());
    expect(load).toMatchObject({ postId: 12, postType: 'page', mode: 'post', lang: 'en', version: 5, savedAt: 2_000 });
    expect(load.fields?.title).toBe('About');
    expect(load.fields?.authorId).toBe(3);
  });

  it('turns a post without an author into author 0', () => {
    expect(postFields(post({ authorId: null })).authorId).toBe(0);
  });
});

describe('post type features', () => {
  const event: PostTypeInfo = {
    name: 'event',
    labels: { singular: 'Event', plural: 'Events', addNew: 'Add event' },
    public: true,
    hierarchical: false,
    supports: ['title', 'editor'],
    capabilityType: 'post',
    taxonomies: [],
  };

  it('uses the registry entry when it has loaded', () => {
    expect(supportsFeature({ postType: event }, 'event', 'excerpt')).toBe(false);
    expect(supportsFeature({ postType: event }, 'event', 'title')).toBe(true);
  });

  it("falls back to core's supports for posts and pages", () => {
    expect(supportsFeature({ postType: null }, 'page', 'templates')).toBe(true);
    expect(supportsFeature({ postType: null }, 'post', 'templates')).toBe(false);
    expect(supportsFeature({ postType: null }, 'post', 'revisions')).toBe(true);
  });

  it('picks the capability set', () => {
    expect(capabilityTypeOf({ postType: null }, 'page')).toBe('page');
    expect(capabilityTypeOf({ postType: null }, 'post')).toBe('post');
    expect(capabilityTypeOf({ postType: event }, 'event')).toBe('post');
  });

  it('lists the layouts a post type may use', () => {
    const layouts = [
      { key: 'default', label: 'Default' },
      { key: 'wide', label: 'Wide', postTypes: [] },
      { key: 'landing', label: 'Landing', postTypes: ['page'] },
    ];
    expect(layoutsFor(layouts, 'page').map((l) => l.key)).toEqual(['default', 'wide', 'landing']);
    expect(layoutsFor(layouts, 'post').map((l) => l.key)).toEqual(['default', 'wide']);
  });
});
