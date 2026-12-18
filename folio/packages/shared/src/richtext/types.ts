// Rich text (PLAN 4.2): ProseMirror JSON in TipTap 3's node and mark names, limited to these shapes.

export type MarkType = 'bold' | 'italic' | 'underline' | 'strike' | 'code' | 'subscript' | 'superscript' | 'link';
export const MARK_TYPES = [
  'bold',
  'italic',
  'underline',
  'strike',
  'code',
  'subscript',
  'superscript',
  'link',
] as const satisfies readonly MarkType[];

export type LinkRel = 'nofollow' | 'sponsored' | 'ugc';
export const LINK_RELS = ['nofollow', 'sponsored', 'ugc'] as const satisfies readonly LinkRel[];

export interface LinkAttrs {
  href: string;
  target?: '_blank' | null;
  rel?: LinkRel[];
}

export type LinkMark = { type: 'link'; attrs: LinkAttrs };
export type Mark = { type: Exclude<MarkType, 'link'> } | LinkMark;

/** `text` is non-empty and at most LIMITS.textNode characters. */
export type TextNode = { type: 'text'; text: string; marks?: Mark[] };
export type HardBreakNode = { type: 'hardBreak' };
/** An inline dynamic value: 'core/year', 'core/date' (args `style`), 'core/site-title', plugin tokens. */
export type TokenNode = { type: 'token'; attrs: { name: string; args?: Record<string, string> } };

export type InlineNode = TextNode | HardBreakNode | TokenNode;

/** Field kind "inline". */
export type Inline = InlineNode[];
export type Paragraph = { type: 'paragraph'; content?: Inline };
/** Field kind "paragraphs". */
export type Paragraphs = Paragraph[];

export interface ListItem {
  type: 'listItem';
  content: [Paragraph, ...ListJSON[]];
}
/** Field kind "list". Lists nest at most 4 deep. */
export interface ListJSON {
  type: 'bulletList' | 'orderedList';
  attrs?: { start?: number };
  content: ListItem[];
}

export type RichTextKind = 'inline' | 'paragraphs' | 'list';
export type RichTextValue = Inline | Paragraphs | ListJSON;

/** Lists nest at most this deep: a top-level list is depth 1. */
export const MAX_LIST_DEPTH = 4;
