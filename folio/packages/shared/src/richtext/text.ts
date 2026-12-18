// Plain text of rich text (PLAN 4.2 `textOf`): search, excerpts, the content hash and analysis use it.
import { MAX_LIST_DEPTH, type Inline, type InlineNode, type ListJSON, type Paragraph, type Paragraphs, type RichTextValue } from './types.js';

// Values reach textOf from stored documents and plugins, so malformed parts give no text instead of throwing.
function inlineText(inline: readonly InlineNode[] | undefined): string {
  if (!Array.isArray(inline)) return '';
  let out = '';
  for (const node of inline as readonly unknown[]) {
    if (typeof node !== 'object' || node === null) continue;
    const n = node as Partial<InlineNode> & { text?: unknown };
    if (n.type === 'text' && typeof n.text === 'string') out += n.text;
    else if (n.type === 'hardBreak') out += '\n';
  }
  return out;
}

function listLines(list: ListJSON, out: string[], depth: number): void {
  if (depth > MAX_LIST_DEPTH || !Array.isArray(list.content)) return;
  for (const item of list.content) {
    const parts: unknown[] = Array.isArray(item?.content) ? item.content : [];
    const [first, ...nested] = parts;
    out.push(inlineText((first as Paragraph | undefined)?.content));
    for (const sub of nested) {
      if (typeof sub === 'object' && sub !== null) listLines(sub as ListJSON, out, depth + 1);
    }
  }
}

/** True when the value is a list (field kind "list"). */
export function isListValue(value: RichTextValue): value is ListJSON {
  return !Array.isArray(value) && typeof value === 'object' && value !== null;
}

/** True when the value is an array of paragraphs (field kind "paragraphs") rather than inline nodes. */
export function isParagraphsValue(value: RichTextValue): value is Paragraphs {
  return Array.isArray(value) && value.length > 0 && value[0]?.type === 'paragraph';
}

/**
 * Plain text of any rich text value. Hard breaks become a line break; paragraphs and list items are joined with
 * one line break each. Tokens give no text, because their value depends on when and where the page renders.
 */
export function textOf(value: RichTextValue): string {
  if (isListValue(value)) {
    const lines: string[] = [];
    listLines(value, lines, 1);
    return lines.join('\n');
  }
  if (isParagraphsValue(value)) return value.map((p) => inlineText(p?.content)).join('\n');
  return inlineText(value as Inline);
}
