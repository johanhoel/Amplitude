// @folio/shared/richtext (PLAN 4.2): Mark, Inline, Paragraphs, ListJSON and their zod schemas, renderInline,
// textOf, inlineToHtml for machine translation, and the TipTap conversions of 12.4.
export { LINK_RELS, MARK_TYPES, MAX_LIST_DEPTH } from './types.js';
export type {
  HardBreakNode,
  Inline,
  InlineNode,
  LinkAttrs,
  LinkMark,
  LinkRel,
  ListItem,
  ListJSON,
  Mark,
  MarkType,
  Paragraph,
  Paragraphs,
  RichTextKind,
  RichTextValue,
  TextNode,
  TokenNode,
} from './types.js';
export {
  TOKEN_NAME_RE,
  inlineSchema,
  isInline,
  listSchema,
  markSchema,
  paragraphsSchema,
  richTextSchema,
} from './schema.js';
export type { RichTextSchemaOptions } from './schema.js';
export { isListValue, isParagraphsValue, textOf } from './text.js';
export { renderInline, renderList, renderParagraphs, renderRichText } from './render.js';
export type { InlineRenderContext } from './render.js';
export { inlineToHtml } from './mt.js';
export type { InlineKept } from './mt.js';
export { fromProseMirror, toProseMirror } from './prosemirror.js';
export type { PmNode } from './prosemirror.js';
