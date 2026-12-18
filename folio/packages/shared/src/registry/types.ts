// Block definitions (PLAN 4.4).
import type { z } from 'zod';
import type { FieldSchema } from '../fields/types.js';
import type { IconKey } from '../icons/index.js';
import type { SafeHtml } from '../render/html.js';
import type { RenderContext } from '../render/types.js';
import type { MarkType } from '../richtext/types.js';
import type { Supports } from '../schema/style.js';
import type { Block, BlockType } from '../schema/types.js';

export const BLOCK_CATEGORIES = ['text', 'media', 'layout', 'site', 'embed', 'widgets', 'advanced'] as const;
export type BlockCategory = (typeof BLOCK_CATEGORIES)[number];

export type Orientation = 'vertical' | 'horizontal';

export interface RichTextField {
  kind: 'inline' | 'paragraphs' | 'list';
  marks?: MarkType[];
  /** i18n key. */
  placeholder: string;
}

// Declared through a method so the parameter is checked both ways, and a BlockDef<ParagraphAttrs> stays assignable
// to BlockDef (the registry stores every definition as BlockDef).
type OrientationFn<A> = { orientation(attrs: A): Orientation }['orientation'];

export interface ContainerDef<A extends Record<string, unknown> = Record<string, unknown>> {
  orientation: Orientation | OrientationFn<A>;
  /** If set, only these. */
  allowedChildren?: BlockType[];
  deniedChildren?: BlockType[];
  minChildren?: number;
  maxChildren?: number;
  defaultInner?(): Block[];
  /** How the editor lays out children of plugin containers. */
  editor?: 'flow' | 'tabs' | 'stack-labelled';
  /** Attribute of each child shown as its tab or label bar ('label', 'title'). */
  childLabel?: string;
}

export interface BlockDef<A extends Record<string, unknown> = Record<string, unknown>> {
  type: BlockType;
  /** i18n key ('blocks.paragraph.title' in admin; plugin domain for plugins). */
  title: string;
  /** i18n key. */
  description?: string;
  category: BlockCategory;
  icon: IconKey;
  /** English; translated ones come from '<title>.keywords'. */
  keywords: string[];
  /** Current attribute version. */
  version: number;
  /** Core: hand-written zod; plugins: fieldsToZod(fields). */
  attrs: z.ZodType<A>;
  /** Plugin blocks: inspector and schema come from here. */
  fields?: Record<string, FieldSchema>;
  defaults(): A;
  supports?: Supports;
  richText?: Record<string, RichTextField>;
  /** Attr paths holding human text: 'text', 'items.*.alt', 'rows.*.*'. */
  translatable: string[];
  container?: ContainerDef<A>;
  allowedParents?: (BlockType | 'root')[];
  /** Reads ctx.data; the editor shows a server preview. */
  dynamic?: boolean;
  /** false: not in the library (core/pattern-ref). */
  inserter?: boolean;
  transforms?: { to: BlockType; convert(b: Block<A>): Block[] }[];
  /** Each moves `from` to `from + 1`. */
  migrations?: { from: number; migrate(attrs: unknown): unknown }[];
  /** Handles enqueued when the block is on the page. */
  assets?: { style?: string[]; script?: string[] };
  render(block: Block<A>, ctx: RenderContext, inner: SafeHtml): SafeHtml | Promise<SafeHtml>;
}
