// Plain text of rich text (PLAN 4.2 `textOf`): search, excerpts, the content hash and analysis use it.
import type { Inline, InlineNode, ListJSON, Paragraphs, RichTextValue } from './types.js';

function inlineText(inline: readonly InlineNode[]): string {
  let out = '';
  for (const node of inline) {
    if (node.type === 'text') out += node.text;
    else if (node.type === 'hardBreak') out += '\n';
  }
  return out;
}

function listLines(list: ListJSON, out: string[]): void {
  for (const item of list.content) {
    const [first, ...nested] = item.content;
    out.push(inlineText(first.content ?? []));
    for (const sub of nested) listLines(sub, out);
  }
}

/** True when the value is a list (field kind "list"). */
export function isListValue(value: RichTextValue): value is ListJSON {
  return !Array.isArray(value);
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
    listLines(value, lines);
    return lines.join('\n');
  }
  if (isParagraphsValue(value)) return value.map((p) => inlineText(p.content ?? [])).join('\n');
  return inlineText(value as Inline);
}
