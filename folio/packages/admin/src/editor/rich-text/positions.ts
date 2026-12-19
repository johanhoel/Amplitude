// Text offsets in a live field (PLAN 12.3, 12.4): one per character, hard break and token, counted across the
// field's text blocks in order. The store's splitText and the caret requests use the same measure, so a caret
// survives an undo that replaces the field's content.
import type { Node as PmNode } from '@tiptap/pm/model';

interface Textblock {
  /** Position of the text block's content start. */
  start: number;
  size: number;
}

export function textblocksOf(doc: PmNode): Textblock[] {
  const out: Textblock[] = [];
  doc.descendants((node, pos) => {
    if (node.isTextblock) {
      out.push({ start: pos + 1, size: node.content.size });
      return false;
    }
    return true;
  });
  return out;
}

/** The text offset of a document position. */
export function offsetAt(doc: PmNode, pos: number): number {
  let offset = 0;
  for (const tb of textblocksOf(doc)) {
    if (pos <= tb.start + tb.size) return offset + Math.max(0, pos - tb.start);
    offset += tb.size;
  }
  return offset;
}

/** All text offsets of the field: the offset of its end. */
export function totalOffset(doc: PmNode): number {
  return textblocksOf(doc).reduce((n, tb) => n + tb.size, 0);
}

/**
 * The document position of a text offset, clamped to the field. An offset between two text blocks belongs to
 * both (and to any empty ones between them): 'before' takes the first of them, 'after' the last, so 'end' and
 * `fromEnd` targets land in the last paragraph rather than at the end of the one before it.
 */
export function posAtOffset(doc: PmNode, offset: number, bias: 'before' | 'after' = 'before'): number {
  const blocks = textblocksOf(doc);
  const target = Math.max(0, offset);
  let start = 0;
  let found: number | null = null;
  for (const tb of blocks) {
    if (target >= start && target <= start + tb.size) {
      found = tb.start + (target - start);
      if (bias === 'before') return found;
    }
    start += tb.size;
  }
  if (found !== null) return found;
  const last = blocks[blocks.length - 1];
  return last === undefined ? 0 : last.start + last.size;
}

/** Where a position is: the index of its text block and the offset inside it. */
export interface TextPlace {
  index: number;
  offset: number;
}

export function placeAt(doc: PmNode, pos: number): TextPlace {
  const blocks = textblocksOf(doc);
  for (let index = 0; index < blocks.length; index++) {
    const tb = blocks[index] as Textblock;
    if (pos <= tb.start + tb.size) return { index, offset: Math.max(0, pos - tb.start) };
  }
  const last = blocks.length - 1;
  return { index: Math.max(0, last), offset: blocks[last]?.size ?? 0 };
}

/** The position of a place, clamped to the text blocks there are. */
export function posAtPlace(doc: PmNode, place: TextPlace): number {
  const blocks = textblocksOf(doc);
  const tb = blocks[Math.min(place.index, blocks.length - 1)];
  return tb === undefined ? 0 : tb.start + Math.min(place.offset, tb.size);
}

/** True when the position is in the field's first (or last) text block. */
export function inFirstTextblock(doc: PmNode, pos: number): boolean {
  const first = textblocksOf(doc)[0];
  return first !== undefined && pos >= first.start && pos <= first.start + first.size;
}

export function inLastTextblock(doc: PmNode, pos: number): boolean {
  const blocks = textblocksOf(doc);
  const last = blocks[blocks.length - 1];
  return last !== undefined && pos >= last.start && pos <= last.start + last.size;
}
