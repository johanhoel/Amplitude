// Shared style attributes (PLAN 4.3). A block definition's `supports` adds these optional top-level attributes.
// Every value is an enum member, a slug or a hex colour, so no free CSS ever reaches a page.
import { z } from 'zod';

/** A palette slug or a hex colour. */
export type ColorRef = string;
export type SpaceRef = '0' | 'xs' | 's' | 'm' | 'l' | 'xl' | '2xl';
export const SPACE_REFS = ['0', 'xs', 's', 'm', 'l', 'xl', '2xl'] as const satisfies readonly SpaceRef[];

export const PALETTE_SLUG_RE = /^[a-z][a-z0-9-]{0,31}$/;
export const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
export const FONT_SIZE_SLUG_RE = /^[a-z][a-z0-9-]{0,31}$/;
export const ANCHOR_RE = /^[a-z][a-z0-9-]{0,63}$/;
export const CLASS_NAME_RE = /^[a-z][a-z0-9-]{0,40}$/;
export const MAX_CLASS_NAMES = 5;

export interface Supports {
  color?: true;
  spacing?: true;
  fontSize?: true;
  width?: true;
  textAlign?: true;
  anchor?: true;
  className?: true;
  hideOn?: true;
}

export type BlockWidth = 'content' | 'wide' | 'full';
export type TextAlign = 'start' | 'center' | 'end';
export type Device = 'mobile' | 'tablet' | 'desktop';

export interface StyleAttrs {
  color?: { text?: ColorRef; background?: ColorRef };
  /** padding: top, right, bottom, left; margin: top, bottom. */
  spacing?: { padding?: [SpaceRef, SpaceRef, SpaceRef, SpaceRef]; margin?: [SpaceRef, SpaceRef] };
  /** A slug from the theme's fontSizes. */
  fontSize?: string;
  width?: BlockWidth;
  textAlign?: TextAlign;
  /** Becomes id="". */
  anchor?: string;
  /** Up to 5 classes separated by spaces. */
  className?: string;
  hideOn?: Device[];
}

/** The attribute names `supports` adds; block-specific attributes never use them. */
export const STYLE_ATTR_KEYS = [
  'color',
  'spacing',
  'fontSize',
  'width',
  'textAlign',
  'anchor',
  'className',
  'hideOn',
] as const satisfies readonly (keyof StyleAttrs & keyof Supports)[];

export function isColorRef(s: string): boolean {
  return PALETTE_SLUG_RE.test(s) || HEX_COLOR_RE.test(s);
}

/** True for 1 to 5 class names separated by single spaces. */
export function isClassList(s: string): boolean {
  const parts = s.split(' ');
  return parts.length <= MAX_CLASS_NAMES && parts.every((p) => CLASS_NAME_RE.test(p));
}

export const colorRefSchema = z.string().refine(isColorRef, { params: { code: 'invalid_color' } });
export const spaceRefSchema = z.enum(SPACE_REFS);

/** One zod schema per style attribute, so the registry can add only the supported ones (PLAN 4.4). */
export const styleAttrShapes = {
  color: z.strictObject({ text: colorRefSchema.optional(), background: colorRefSchema.optional() }).optional(),
  spacing: z
    .strictObject({
      padding: z.tuple([spaceRefSchema, spaceRefSchema, spaceRefSchema, spaceRefSchema]).optional(),
      margin: z.tuple([spaceRefSchema, spaceRefSchema]).optional(),
    })
    .optional(),
  fontSize: z.string().regex(FONT_SIZE_SLUG_RE).optional(),
  width: z.enum(['content', 'wide', 'full']).optional(),
  textAlign: z.enum(['start', 'center', 'end']).optional(),
  anchor: z.string().regex(ANCHOR_RE).optional(),
  className: z.string().refine(isClassList, { params: { code: 'invalid_class_name' } }).optional(),
  hideOn: z
    .array(z.enum(['mobile', 'tablet', 'desktop']))
    .max(3)
    .refine((a) => new Set(a).size === a.length, { params: { code: 'duplicate_value' } })
    .optional(),
};

/** Every style attribute, all optional; unknown keys fail. */
export const styleAttrsSchema: z.ZodType<StyleAttrs> = z.strictObject(styleAttrShapes);
