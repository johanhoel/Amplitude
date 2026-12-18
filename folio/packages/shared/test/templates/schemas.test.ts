import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  PAGE_TEMPLATE_CATEGORIES, PATTERN_CATEGORIES, TEMPLATE_LIMITS, isDateMarker, isLinkMarker, isMediaMarker,
  isTextMarker, markerSchema, pageTemplateFileSchema, partFileSchema, patternFileSchema, starterFileSchema,
  templateBlocksSchema, templateFileSchema, type StarterFile, type TemplateBlock,
} from '@folio/shared/templates';

type Result = { success: true } | { success: false; error: z.ZodError };

/** The params.code (or zod code) and path of each issue, for compact assertions. */
function issues(result: Result): { code: string; path: string }[] {
  if (result.success) return [];
  return result.error.issues.map((i) => ({
    code: (i.code === 'custom' ? (i.params as { code?: string } | undefined)?.code : undefined) ?? i.code,
    path: i.path.map(String).join('.'),
  }));
}

const heading = (key: string, level = 2): TemplateBlock => ({
  type: 'core/heading', attrs: { level, text: [{ $t: key }] },
});

const pageTemplate = {
  format: 'folio-page-template',
  version: 1,
  slug: 'about',
  scope: 'page',
  name: { $t: 'tpl.about.name' },
  description: { $t: 'tpl.about.description' },
  category: 'about',
  layout: 'default',
  blocks: [
    {
      type: 'core/section',
      attrs: { width: 'full', spacing: { padding: ['xl', 'm', 'xl', 'm'] } },
      inner: [
        heading('tpl.about.hero.title', 1),
        { type: 'core/paragraph', attrs: { text: [{ type: 'text', text: { $t: 'tpl.about.hero.lead' }, marks: [{ type: 'bold' }] }] } },
        { type: 'core/image', attrs: { mediaId: { $media: 'art:team-1' }, alt: { $t: 'art.team-1' } } },
        {
          type: 'core/buttons',
          inner: [{ type: 'core/button', attrs: { text: [{ $t: 'tpl.about.hero.primary' }], href: { $link: 'page:contact' }, variant: 'fill' } }],
        },
        {
          type: 'extra-blocks/countdown',
          attrs: { target: { $date: { days: 90, time: '09:00' } } },
          $fallback: [{ type: 'core/paragraph', attrs: { text: [{ $t: 'tpl.about.countdown.fallback' }] } }],
        },
        { type: 'forms/form', attrs: { formId: 1 }, $fallback: [] },
      ],
    },
  ],
};

function nest(depth: number): TemplateBlock {
  let block: TemplateBlock = { type: 'core/paragraph' };
  for (let i = 1; i < depth; i += 1) block = { type: 'core/group', inner: [block] };
  return block;
}

describe('markers', () => {
  it('accepts $t markers and text without letters in a marker field', () => {
    expect(markerSchema.safeParse({ $t: 'tpl.about.name' }).success).toBe(true);
    expect(markerSchema.safeParse({ $t: 'common.privacy.updated', vars: { date: '2026-12-18', n: 2 } }).success).toBe(true);
    expect(markerSchema.safeParse('© ').success).toBe(true);
    expect(markerSchema.safeParse(' · ').success).toBe(true);
    expect(markerSchema.safeParse('09:00').success).toBe(true);
  });

  it('refuses literal text with letters, in any script', () => {
    expect(issues(markerSchema.safeParse('About us'))).toEqual([{ code: 'marker_required', path: '' }]);
    expect(markerSchema.safeParse('Över').success).toBe(false);
    expect(markerSchema.safeParse('日本').success).toBe(false);
  });

  it('refuses malformed $t markers', () => {
    expect(markerSchema.safeParse({ $t: 'Tpl.About' }).success).toBe(false);
    expect(markerSchema.safeParse({ $t: 'tpl..about' }).success).toBe(false);
    expect(markerSchema.safeParse({ $t: 'tpl.about', extra: 1 }).success).toBe(false);
    expect(markerSchema.safeParse({ $t: 'tpl.about', vars: { a: true } }).success).toBe(false);
  });

  it('has type guards for every marker', () => {
    expect(isTextMarker({ $t: 'art.hero-1' })).toBe(true);
    expect(isTextMarker('art.hero-1')).toBe(false);
    expect(isMediaMarker({ $media: 'art:hero-1' })).toBe(true);
    expect(isMediaMarker({ $media: 'img:hero-1' })).toBe(false);
    expect(isLinkMarker({ $link: 'page:home' })).toBe(true);
    expect(isLinkMarker({ $link: 'post:1' })).toBe(false);
    expect(isDateMarker({ $date: { days: 90, time: '09:00' } })).toBe(true);
    expect(isDateMarker({ $date: { days: 1.5, time: '09:00' } })).toBe(false);
    expect(isDateMarker({ $date: { days: 1, time: '24:00' } })).toBe(false);
  });
});

describe('pageTemplateFileSchema', () => {
  it('accepts a page template with markers in attributes, inline values and text nodes', () => {
    expect(issues(pageTemplateFileSchema.safeParse(pageTemplate))).toEqual([]);
  });

  it('refuses literal text in name and description', () => {
    const result = pageTemplateFileSchema.safeParse({ ...pageTemplate, name: 'About', description: 'A page' });
    expect(issues(result)).toEqual([
      { code: 'marker_required', path: 'name' },
      { code: 'marker_required', path: 'description' },
    ]);
  });

  it('refuses block ids, bad types and unknown keys', () => {
    expect(pageTemplateFileSchema.safeParse({ ...pageTemplate, blocks: [{ id: 'b_0123456789', type: 'core/paragraph' }] }).success).toBe(false);
    expect(pageTemplateFileSchema.safeParse({ ...pageTemplate, blocks: [{ type: 'paragraph' }] }).success).toBe(false);
    expect(pageTemplateFileSchema.safeParse({ ...pageTemplate, blocks: [{ type: 'Core/Paragraph' }] }).success).toBe(false);
    expect(pageTemplateFileSchema.safeParse({ ...pageTemplate, author: 'Anna' }).success).toBe(false);
  });

  it('refuses unknown and malformed markers inside attributes, at their path', () => {
    const blocks = [
      { type: 'core/image', attrs: { mediaId: { $media: 'photo.jpg' } } },
      { type: 'core/button', attrs: { href: { $link: 'page:contact', $t: 'x' } } },
      { type: 'core/paragraph', attrs: { text: [{ $html: '<b>' }] } },
      { type: 'extra-blocks/countdown', attrs: { target: { $date: { days: 3, time: '9:00' } } } },
    ];
    expect(issues(pageTemplateFileSchema.safeParse({ ...pageTemplate, blocks }))).toEqual([
      { code: 'invalid_marker', path: 'blocks.0.attrs.mediaId.$media' },
      { code: 'invalid_marker', path: 'blocks.1.attrs.href' },
      { code: 'invalid_marker', path: 'blocks.2.attrs.text.0' },
      { code: 'invalid_marker', path: 'blocks.3.attrs.target.$date.time' },
    ]);
  });

  it('refuses a category, scope, slug or format outside the plan', () => {
    expect(pageTemplateFileSchema.safeParse({ ...pageTemplate, category: 'shop' }).success).toBe(false);
    expect(pageTemplateFileSchema.safeParse({ ...pageTemplate, scope: 'pattern' }).success).toBe(false);
    expect(pageTemplateFileSchema.safeParse({ ...pageTemplate, slug: 'About Us' }).success).toBe(false);
    expect(pageTemplateFileSchema.safeParse({ ...pageTemplate, format: 'folio-pattern' }).success).toBe(false);
    expect(pageTemplateFileSchema.safeParse({ ...pageTemplate, version: 2 }).success).toBe(false);
  });

  it('lists the twelve categories of 10.2 and the twelve pattern categories of 10.3', () => {
    expect(PAGE_TEMPLATE_CATEGORIES).toHaveLength(12);
    expect(PATTERN_CATEGORIES).toHaveLength(12);
  });
});

describe('tree limits', () => {
  it('allows eight levels and refuses nine', () => {
    expect(templateBlocksSchema.safeParse([nest(8)]).success).toBe(true);
    const deep = issues(templateBlocksSchema.safeParse([nest(9)]));
    expect(deep).toHaveLength(1);
    expect(deep[0]?.code).toBe('too_deep');
  });

  it('counts $fallback blocks at the level of the block they replace', () => {
    const withFallback: TemplateBlock = { type: 'forms/form', $fallback: [nest(8)] };
    expect(templateBlocksSchema.safeParse([withFallback]).success).toBe(true);
    const deeper: TemplateBlock = { type: 'core/group', inner: [{ type: 'forms/form', $fallback: [nest(8)] }] };
    expect(issues(templateBlocksSchema.safeParse([deeper]))[0]?.path).toBe('0.inner.0.$fallback.0.inner.0.inner.0.inner.0.inner.0.inner.0.inner.0.inner.0');
  });

  it('refuses more than 2000 blocks', () => {
    const many = Array.from({ length: 2001 }, () => ({ type: 'core/spacer' }));
    expect(issues(templateBlocksSchema.safeParse(many))).toEqual([{ code: 'too_many_blocks', path: '' }]);
  });
});

describe('patternFileSchema and partFileSchema', () => {
  it('accepts a pattern', () => {
    const pattern = {
      format: 'folio-pattern', version: 1, slug: 'hero-split', title: { $t: 'pattern.hero-split.name' },
      category: 'hero', keywords: ['hero', 'banner'], blocks: [heading('pattern.hero-split.title', 1)],
    };
    expect(issues(patternFileSchema.safeParse(pattern))).toEqual([]);
    expect(patternFileSchema.safeParse({ ...pattern, title: 'Hero' }).success).toBe(false);
    expect(patternFileSchema.safeParse({ ...pattern, category: 'landing' }).success).toBe(false);
  });

  it('accepts a part file and refuses another version', () => {
    const part = { v: 1, blocks: [{ type: 'core/site-title' }, { type: 'core/navigation', attrs: { location: 'primary' } }] };
    expect(partFileSchema.safeParse(part).success).toBe(true);
    expect(partFileSchema.safeParse({ ...part, v: 2 }).success).toBe(false);
    expect(partFileSchema.safeParse({ blocks: [] }).success).toBe(false);
  });
});

describe('starterFileSchema', () => {
  const starter: StarterFile = {
    format: 'folio-starter',
    version: 1,
    slug: 'business',
    name: { $t: 'starter.business.name' },
    description: { $t: 'starter.business.description' },
    theme: 'harbor',
    options: { site_tagline: { $t: 'starter.business.tagline' }, posts_per_page: 9, comments_default_open: false },
    recommendedPlugins: ['forms', 'seo'],
    screenshot: 'screenshot.jpg',
    pages: [
      { key: 'home', title: { $t: 'starter.business.page.home.title' }, slug: { $t: 'starter.business.page.home.slug' }, template: 'core:business-home', front: true },
      { key: 'about', title: { $t: 'starter.business.page.about.title' }, slug: { $t: 'starter.business.page.about.slug' }, template: 'core:about' },
      { key: 'team', title: { $t: 'starter.business.page.team.title' }, slug: { $t: 'starter.business.page.team.slug' }, template: 'core:team', parent: 'about' },
      { key: 'blog', title: { $t: 'starter.business.page.blog.title' }, slug: { $t: 'starter.business.page.blog.slug' }, blocks: [], postsPage: true },
      { key: 'privacy', title: { $t: 'common.privacy.page' }, slug: { $t: 'common.privacy.slug' }, template: 'core:privacy-policy', privacy: true },
    ],
    posts: [
      {
        title: { $t: 'starter.business.post.1.title' }, category: { $t: 'starter.business.category.news' },
        tags: [{ $t: 'starter.business.tag.tax' }], featuredMedia: { $media: 'art:post-1' }, daysAgo: 3,
        blocks: [{ type: 'core/paragraph', attrs: { text: [{ $t: 'starter.business.post.1.lead' }] } }],
      },
    ],
    menus: {
      primary: [{ home: true, label: { $t: 'starter.business.menu.home' } }, { page: 'about', children: [{ page: 'team' }] }, { page: 'blog' }],
      footer: [{ page: 'privacy' }],
      topbar: [{ custom: 'mailto:hello@example.com', label: { $t: 'starter.business.menu.email' } }],
    },
    parts: {
      header: [{ type: 'core/button', attrs: { text: [{ $t: 'starter.business.header.cta' }], href: { $link: 'page:about' } } }],
    },
  };

  it('accepts a starter', () => {
    expect(issues(starterFileSchema.safeParse(starter))).toEqual([]);
  });

  it('wants a template or blocks on every page, one of the two', () => {
    const both = { ...starter, pages: [{ ...starter.pages[0], blocks: [] }, ...starter.pages.slice(1)] };
    expect(issues(starterFileSchema.safeParse(both))).toEqual([{ code: 'template_or_blocks', path: 'pages.0.template' }]);
    const { template: _t, ...neither } = starter.pages[0]!;
    expect(issues(starterFileSchema.safeParse({ ...starter, pages: [neither, ...starter.pages.slice(1)] }))).toEqual([
      { code: 'template_or_blocks', path: 'pages.0.template' },
    ]);
  });

  it('refuses a user template id in a file', () => {
    const page = { ...starter.pages[1]!, template: 'user:3f1c2a9e-6a51-4c1e-9b7a-0c9e8d7f6a5b' };
    const pages = starter.pages.map((p, i) => (i === 1 ? page : p));
    expect(issues(starterFileSchema.safeParse({ ...starter, pages }))).toEqual([
      { code: 'invalid_template_id', path: 'pages.1.template' },
    ]);
  });

  it('refuses duplicate keys, unknown parents and two pages with the same flag', () => {
    const pages = [
      ...starter.pages,
      { key: 'about', title: { $t: 'a.b' }, slug: { $t: 'a.c' }, template: 'core:about', parent: 'careers', front: true as const },
    ];
    expect(issues(starterFileSchema.safeParse({ ...starter, pages }))).toEqual([
      { code: 'duplicate_value', path: 'pages.5.key' },
      { code: 'unknown_page', path: 'pages.5.parent' },
      { code: 'duplicate_value', path: 'pages' },
    ]);
  });

  it('refuses links and menu items to pages the starter does not have, but allows page:home', () => {
    const parts = { header: [{ type: 'core/button', attrs: { href: { $link: 'page:careers' } } }] };
    const menus = { primary: [{ page: 'about', children: [{ page: 'careers' }] }] };
    expect(issues(starterFileSchema.safeParse({ ...starter, parts, menus }))).toEqual([
      { code: 'unknown_page', path: 'parts.header.0.attrs.href' },
      { code: 'unknown_page', path: 'menus.primary.0.children.0.page' },
    ]);
    const noHome = { ...starter, pages: starter.pages.slice(1), menus: undefined, parts: { header: [{ type: 'core/button', attrs: { href: { $link: 'page:home' } } }] } };
    expect(issues(starterFileSchema.safeParse(noHome))).toEqual([]);
  });

  it('checks the options a starter may set', () => {
    expect(starterFileSchema.safeParse({ ...starter, options: { date_style: 'fancy' } }).success).toBe(false);
    expect(starterFileSchema.safeParse({ ...starter, options: { site_tagline: 'Bookkeeping' } }).success).toBe(false);
    expect(starterFileSchema.safeParse({ ...starter, options: { admin_email: 'a@example.com' } }).success).toBe(false);
  });

  it('refuses a screenshot that is not a jpg in the folder, and a starter without pages', () => {
    expect(starterFileSchema.safeParse({ ...starter, screenshot: '../shot.jpg' }).success).toBe(false);
    expect(starterFileSchema.safeParse({ ...starter, screenshot: 'shot.png' }).success).toBe(false);
    expect(starterFileSchema.safeParse({ ...starter, pages: [] }).success).toBe(false);
  });

  it('refuses literal text in menu labels and demo posts', () => {
    const menus = { primary: [{ custom: '#', label: 'LinkedIn' }] };
    expect(issues(starterFileSchema.safeParse({ ...starter, menus }))).toEqual([
      { code: 'marker_required', path: 'menus.primary.0.label' },
    ]);
    const posts = [{ ...starter.posts![0]!, tags: ['tax'] }];
    expect(issues(starterFileSchema.safeParse({ ...starter, posts }))).toEqual([{ code: 'marker_required', path: 'posts.0.tags.0' }]);
  });
});

describe('templateFileSchema', () => {
  const uuid = '3f1c2a9e-6a51-4c1e-9b7a-0c9e8d7f6a5b';
  const entry = {
    uuid, scope: 'page', name: 'Landing for spring', description: 'Our spring offer page', category: 'landing',
    layout: 'landing', lang: 'sv',
    doc: { v: 1, blocks: [{ id: 'b_a1b2c3d4e5', type: 'core/paragraph', attrs: { text: [{ type: 'text', text: 'Hej' }] } }] },
  };
  const file = { format: 'folio-template', version: 1, folio: '1.0.0', exportedAt: '2026-12-18T10:00:00.000Z', templates: [entry] };

  it('accepts an export file', () => {
    expect(issues(templateFileSchema.safeParse(file))).toEqual([]);
  });

  it('refuses more than 200 templates', () => {
    const templates = Array.from({ length: TEMPLATE_LIMITS.templatesPerFile + 1 }, () => entry);
    expect(templateFileSchema.safeParse({ ...file, templates }).success).toBe(false);
    expect(templateFileSchema.safeParse({ ...file, templates: templates.slice(1) }).success).toBe(true);
  });

  it('checks each doc with parseDocument', () => {
    const noId = { ...entry, doc: { v: 1, blocks: [{ type: 'core/paragraph', attrs: {} }] } };
    expect(templateFileSchema.safeParse({ ...file, templates: [noId] }).success).toBe(false);
    expect(templateFileSchema.safeParse({ ...file, templates: [{ ...entry, doc: { v: 2, blocks: [] } }] }).success).toBe(false);
  });

  it('takes a JPEG data URL of at most 200 KB as the thumbnail', () => {
    const b64 = (bytes: number): string => 'A'.repeat(Math.ceil(bytes / 3) * 4);
    const ok = { ...entry, thumbnail: `data:image/jpeg;base64,${b64(3000)}` };
    expect(templateFileSchema.safeParse({ ...file, templates: [ok] }).success).toBe(true);
    const big = { ...entry, thumbnail: `data:image/jpeg;base64,${b64(TEMPLATE_LIMITS.thumbnailBytes + 3)}` };
    expect(issues(templateFileSchema.safeParse({ ...file, templates: [big] }))).toEqual([
      { code: 'thumbnail_too_big', path: 'templates.0.thumbnail' },
    ]);
    const png = { ...entry, thumbnail: `data:image/png;base64,${b64(30)}` };
    expect(issues(templateFileSchema.safeParse({ ...file, templates: [png] }))).toEqual([
      { code: 'invalid_thumbnail', path: 'templates.0.thumbnail' },
    ]);
  });

  it('refuses a bad uuid, language, date or format', () => {
    expect(templateFileSchema.safeParse({ ...file, templates: [{ ...entry, uuid: 'not-a-uuid' }] }).success).toBe(false);
    expect(templateFileSchema.safeParse({ ...file, templates: [{ ...entry, lang: 'Swedish' }] }).success).toBe(false);
    expect(templateFileSchema.safeParse({ ...file, exportedAt: 'yesterday' }).success).toBe(false);
    expect(templateFileSchema.safeParse({ ...file, format: 'folio-export' }).success).toBe(false);
  });

  it('has the limits of 10.7', () => {
    expect(TEMPLATE_LIMITS.fileBytes).toBe(5 * 1024 * 1024);
    expect(TEMPLATE_LIMITS.templatesPerFile).toBe(200);
    expect(TEMPLATE_LIMITS.thumbnailBytes).toBe(200 * 1024);
  });
});
