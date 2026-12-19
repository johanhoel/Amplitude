// Plain text to blocks for Assist's "Insert below" (PLAN 12.15). Blank lines separate paragraphs, lines starting
// with `#` become headings, `- ` and `1. ` lines become lists. Nothing else is parsed: `**` and links stay text.
import type { BlockRegistry } from '../registry/registry.js';
import type { Inline, InlineNode, ListJSON } from '../richtext/types.js';
import { newBlockId } from './ids.js';
import { LIMITS, type Block } from './types.js';

function toInline(lines: readonly string[]): Inline {
  const out: InlineNode[] = [];
  lines.forEach((line, i) => {
    if (i > 0) out.push({ type: 'hardBreak' });
    for (let start = 0; start < line.length; start += LIMITS.textNode) {
      out.push({ type: 'text', text: line.slice(start, start + LIMITS.textNode) });
    }
  });
  return out;
}

const HEADING = /^(#{1,6})\s+(.*)$/;
const BULLET = /^-\s+(.*)$/;
const ORDERED = /^(\d{1,6})\.\s+(.*)$/;

/**
 * Turns text into `core/paragraph`, `core/heading` and `core/list` blocks with new ids. `#` and `##` give level 2
 * (the page title is the h1), `###` to `######` their own level. With a registry, each block starts from its
 * definition's defaults.
 */
export function textToBlocks(text: string, registry?: Pick<BlockRegistry, 'get'>): Block[] {
  const blocks: Block[] = [];
  const make = (type: string, attrs: Record<string, unknown>): Block => {
    const defaults = registry?.get(type)?.defaults() ?? {};
    return { id: newBlockId(), type, attrs: { ...defaults, ...attrs } };
  };
  let para: string[] = [];
  let list = null as { ordered: boolean; start: number; items: string[] } | null;

  const flushPara = (): void => {
    if (para.length > 0) blocks.push(make('core/paragraph', { text: toInline(para), dropCap: false }));
    para = [];
  };
  const flushList = (): void => {
    if (list === null) return;
    const items: ListJSON = {
      type: list.ordered ? 'orderedList' : 'bulletList',
      content: list.items.map((item) => ({
        type: 'listItem',
        content: [item === '' ? { type: 'paragraph' } : { type: 'paragraph', content: toInline([item]) }],
      })),
    };
    if (list.ordered && list.start !== 1) items.attrs = { start: list.start };
    blocks.push(make('core/list', { items }));
    list = null;
  };

  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (line === '') {
      flushPara();
      flushList();
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading !== null) {
      flushPara();
      flushList();
      const level = Math.max(2, heading[1]?.length ?? 2);
      blocks.push(make('core/heading', { text: toInline([heading[2] ?? '']), level }));
      continue;
    }
    const bullet = BULLET.exec(line);
    const ordered = bullet === null ? ORDERED.exec(line) : null;
    if (bullet !== null || ordered !== null) {
      flushPara();
      const isOrdered = ordered !== null;
      const itemText = (bullet?.[1] ?? ordered?.[2] ?? '').trim();
      if (list !== null && list.ordered !== isOrdered) flushList();
      if (list === null) list = { ordered: isOrdered, start: isOrdered ? Number(ordered?.[1] ?? 1) : 1, items: [] };
      list.items.push(itemText);
      continue;
    }
    flushList();
    para.push(line);
  }
  flushPara();
  flushList();
  return blocks;
}
