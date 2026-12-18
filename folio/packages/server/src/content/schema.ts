// zod schemas of the content shapes (PLAN 7.3, 7.5): PostInput for the save pipeline and the posts routes, and the
// autosave and preview bodies. Unknown keys are a 422. The document itself is checked by checkDocument (4.9).
import { z } from 'zod';
import { POST_STATUSES, type FolioDoc } from '@folio/shared/schema';

/** Line breaks and other control characters become spaces in one-line text; the ends are trimmed. */
export function oneLine(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
}

/** Control characters other than line breaks and tabs go; line breaks become \n. */
export function multiLine(value: string): string {
  return value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
}

export const TITLE_MAX = 1000;
export const EXCERPT_MAX = 10_000;
export const LAYOUT_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const TAXONOMY_RE = /^[a-z][a-z0-9_]{0,31}$/;

const id = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
/** Unix ms between 1970 and the year 9999. */
const time = z.number().int().min(0).max(253_402_300_799_999);
/** Checked by checkDocument; zod only names the type. */
const doc = z.custom<FolioDoc>(() => true);

export const postInputShape = {
  title: z.string().max(TITLE_MAX).transform(oneLine),
  slug: z.string().max(400),
  status: z.enum(POST_STATUSES),
  publishedAt: time.nullable(),
  excerpt: z.string().max(EXCERPT_MAX).transform(multiLine),
  doc,
  authorId: id,
  parentId: id.nullable(),
  menuOrder: z.number().int().min(-1_000_000).max(1_000_000),
  featuredMediaId: id.nullable(),
  layout: z.string().regex(LAYOUT_RE),
  commentStatus: z.enum(['open', 'closed']),
  sticky: z.boolean(),
  password: z.string().min(1).max(200).nullable(),
  terms: z.record(z.string().regex(TAXONOMY_RE), z.array(id).max(200)),
  meta: z.record(z.string().max(130), z.unknown()),
  saveReason: z.literal('restore'),
};

/** PostInput (7.3): every field optional, as PATCH sends any subset. */
export const postInputSchema = z.strictObject(postInputShape).partial();

/** What runSavePipeline takes: PostInput and the post's id, type and language. */
export const saveInputSchema = z
  .strictObject({
    ...postInputShape,
    id,
    type: z.string().regex(/^[a-z][a-z0-9_]{0,19}$/),
    lang: z.string().regex(/^[a-z]{2,3}(-[a-z0-9]{2,8})?$/),
  })
  .partial()
  .required({ type: true, lang: true });

/** `PUT /api/v1/posts/:id/autosave` (7.4). */
export const autosaveSchema = z.strictObject({
  baseVersion: z.number().int().min(1),
  title: z.string().max(TITLE_MAX),
  excerpt: z.string().max(EXCERPT_MAX),
  doc,
  meta: z.record(z.string().max(130), z.unknown()),
});

/** `POST /api/v1/posts/:id/preview` (7.4): the unsaved state. */
export const previewSchema = z.strictObject({
  title: z.string().max(TITLE_MAX).transform(oneLine),
  excerpt: z.string().max(EXCERPT_MAX).transform(multiLine),
  doc,
  meta: z.record(z.string().max(130), z.unknown()),
  layout: z.string().regex(LAYOUT_RE),
});
