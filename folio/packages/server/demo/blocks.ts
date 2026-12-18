// Small builders for the demo documents: blocks with fresh ids, and rich text written as a list of strings and
// marked pieces. Attributes left out take the block's defaults in the save pipeline.
import type { Inline, InlineNode, ListJSON, Mark, Paragraphs } from '@folio/shared/richtext';
import { newBlockId, type Block, type FolioDoc } from '@folio/shared/schema';

type Piece = string | InlineNode;

/** Rich text from strings (plain text) and the pieces b(), i() and a() make. Empty strings are dropped. */
export function text(...pieces: Piece[]): Inline {
  const out: Inline = [];
  for (const piece of pieces) {
    if (typeof piece !== 'string') out.push(piece);
    else if (piece !== '') out.push({ type: 'text', text: piece });
  }
  return out;
}

function marked(value: string, marks: Mark[]): InlineNode {
  return { type: 'text', text: value, marks };
}

export const b = (value: string): InlineNode => marked(value, [{ type: 'bold' }]);
export const i = (value: string): InlineNode => marked(value, [{ type: 'italic' }]);
/** A link: an internal `folio:` link, a path, `mailto:` or an https URL (4.6). */
export const a = (value: string, href: string): InlineNode => marked(value, [{ type: 'link', attrs: { href } }]);

export function block(type: string, attrs: Record<string, unknown> = {}, inner?: Block[]): Block {
  return inner === undefined ? { id: newBlockId(), type, attrs } : { id: newBlockId(), type, attrs, inner };
}

export function doc(...blocks: Block[]): FolioDoc {
  return { v: 1, blocks };
}

export const p = (...pieces: Piece[]): Block => block('core/paragraph', { text: text(...pieces) });

export const h = (level: 1 | 2 | 3 | 4, ...pieces: Piece[]): Block => block('core/heading', { level, text: text(...pieces) });

/** A heading or paragraph with its text centered (the textAlign style attribute, 4.3). */
export const centered = (b: Block): Block => ({ ...b, attrs: { ...b.attrs, textAlign: 'center' } });

export function list(kind: 'bulletList' | 'orderedList', items: Inline[]): Block {
  const value: ListJSON = {
    type: kind,
    content: items.map((content) => ({ type: 'listItem' as const, content: [{ type: 'paragraph' as const, content }] })),
  };
  return block('core/list', { items: value });
}

export function quote(lines: Inline[], cite: Inline, variant: 'default' | 'pull' = 'default'): Block {
  const body: Paragraphs = lines.map((content) => ({ type: 'paragraph', content }));
  return block('core/quote', { body, cite, variant });
}

export function columns(ratios: number[], cols: Block[][], attrs: Record<string, unknown> = {}): Block {
  return block(
    'core/columns',
    { ratios, ...attrs },
    cols.map((inner) => block('core/column', {}, inner)),
  );
}

export interface ButtonSpec {
  label: string;
  href: string;
  variant?: 'fill' | 'outline' | 'link';
}

export function buttons(specs: ButtonSpec[], attrs: Record<string, unknown> = {}): Block {
  return block(
    'core/buttons',
    attrs,
    specs.map((s) => block('core/button', { label: text(s.label), href: s.href, variant: s.variant ?? 'fill' })),
  );
}

export function table(rows: string[][], caption: Inline = []): Block {
  return block('core/table', { rows: rows.map((row) => row.map((cell) => text(cell))), headRow: true, caption });
}
