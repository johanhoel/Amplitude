// zod schemas for rich text (PLAN 4.2). Block attribute schemas and fieldsToZod build on these.
import { z } from 'zod';
import { BLOCK_TYPE_RE, LIMITS } from '../schema/types.js';
import { isAllowedUrl } from '../util/url.js';
import {
  LINK_RELS,
  MARK_TYPES,
  MAX_LIST_DEPTH,
  type Inline,
  type ListJSON,
  type Mark,
  type MarkType,
  type Paragraphs,
  type RichTextKind,
  type RichTextValue,
} from './types.js';

export interface RichTextSchemaOptions {
  /** Marks the field allows; default all of them. */
  marks?: readonly MarkType[];
}

/** Token names use the block type format: 'core/year', 'forms/count'. */
export const TOKEN_NAME_RE = BLOCK_TYPE_RE;

const linkAttrsSchema = z.strictObject({
  href: z
    .string()
    .max(2048)
    .refine(isAllowedUrl, { params: { code: 'link_not_allowed' } }),
  target: z.literal('_blank').nullable().optional(),
  rel: z
    .array(z.enum(LINK_RELS))
    .max(LINK_RELS.length)
    .refine((a) => new Set(a).size === a.length, { params: { code: 'duplicate_value' } })
    .optional(),
});

export const markSchema: z.ZodType<Mark> = z.union([
  z.strictObject({ type: z.enum(MARK_TYPES).exclude(['link']) }),
  z.strictObject({ type: z.literal('link'), attrs: linkAttrsSchema }),
]);

const tokenSchema = z.strictObject({
  type: z.literal('token'),
  attrs: z.strictObject({
    name: z.string().regex(TOKEN_NAME_RE),
    args: z.record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,31}$/), z.string().max(200)).optional(),
  }),
});

const hardBreakSchema = z.strictObject({ type: z.literal('hardBreak') });

function marksSchema(allowed: readonly MarkType[]) {
  return z
    .array(markSchema)
    .max(MARK_TYPES.length)
    .superRefine((marks, ctx) => {
      const seen = new Set<string>();
      marks.forEach((m, i) => {
        if (seen.has(m.type)) {
          ctx.addIssue({ code: 'custom', path: [i, 'type'], message: 'duplicate mark', params: { code: 'duplicate_value' } });
        }
        seen.add(m.type);
        if (!allowed.includes(m.type)) {
          ctx.addIssue({
            code: 'custom',
            path: [i, 'type'],
            message: 'mark not allowed',
            params: { code: 'mark_not_allowed', mark: m.type },
          });
        }
      });
    });
}

/** Schema of field kind "inline": text nodes (non-empty, at most LIMITS.textNode characters), hard breaks, tokens. */
export function inlineSchema(opts: RichTextSchemaOptions = {}): z.ZodType<Inline> {
  const allowed = opts.marks ?? MARK_TYPES;
  const textSchema = z.strictObject({
    type: z.literal('text'),
    text: z.string().min(1).max(LIMITS.textNode),
    marks: marksSchema(allowed).optional(),
  });
  return z.array(z.discriminatedUnion('type', [textSchema, hardBreakSchema, tokenSchema]));
}

function paragraphSchema(inline: z.ZodType<Inline>) {
  return z.strictObject({ type: z.literal('paragraph'), content: inline.optional() });
}

/** Schema of field kind "paragraphs". */
export function paragraphsSchema(opts: RichTextSchemaOptions = {}): z.ZodType<Paragraphs> {
  return z.array(paragraphSchema(inlineSchema(opts)));
}

/** Schema of field kind "list": bullet or ordered lists, nested at most MAX_LIST_DEPTH deep. */
export function listSchema(opts: RichTextSchemaOptions = {}): z.ZodType<ListJSON> {
  const paragraph = paragraphSchema(inlineSchema(opts));
  const build = (depth: number): z.ZodType<ListJSON> => {
    const nested = depth < MAX_LIST_DEPTH ? [build(depth + 1)] : [];
    const itemContent =
      nested.length > 0 && nested[0] !== undefined
        ? z.tuple([paragraph], nested[0])
        : z.tuple([paragraph]);
    return z.strictObject({
      type: z.enum(['bulletList', 'orderedList']),
      attrs: z.strictObject({ start: z.number().int().min(0).max(1_000_000).optional() }).optional(),
      content: z.array(z.strictObject({ type: z.literal('listItem'), content: itemContent })).min(1),
    }) as z.ZodType<ListJSON>;
  };
  return build(1);
}

/** The schema of one rich text field kind. */
export function richTextSchema(kind: RichTextKind, opts: RichTextSchemaOptions = {}): z.ZodType<RichTextValue> {
  switch (kind) {
    case 'inline':
      return inlineSchema(opts);
    case 'paragraphs':
      return paragraphsSchema(opts);
    case 'list':
      return listSchema(opts);
  }
}

/** True when the value is a valid Inline with the given marks. */
export function isInline(value: unknown, opts: RichTextSchemaOptions = {}): value is Inline {
  return inlineSchema(opts).safeParse(value).success;
}
