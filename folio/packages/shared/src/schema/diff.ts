// Revision compare by block id (PLAN 7.3, 12.11, D66): every block of either document is added, removed, changed
// (a word diff of its text fields, a list of its other attribute changes) or moved (another parent, or another
// order among the siblings both documents share), with 'Columns > Column 2 > 3' style paths for moves. The word
// diff uses jsdiff (`diff`), so the server's compare route and the editor's screens show the same changes.
import { diffWordsWithSpace } from 'diff';
import type { BlockRegistry } from '../registry/registry.js';
import { textOf } from '../richtext/text.js';
import type { RichTextValue } from '../richtext/types.js';
import { walk } from './tree.js';
import type { Block, FolioDoc } from './types.js';

export interface BlockDiff {
  id: string;
  type: string;
  status: 'added' | 'removed' | 'changed' | 'moved' | 'same';
  /** 'Columns > Column 2 > 3' style paths for moves. */
  fromPath?: string;
  toPath?: string;
  /** Text changes, word level (jsdiff). */
  words?: Array<{ op: 'eq' | 'ins' | 'del'; text: string }>;
  /** Attribute changes ('alt', 'level'). */
  attrs?: Array<{ name: string; from: unknown; to: unknown }>;
}

/** One run of a word diff: text both sides share, text only the new side has, or text only the old side had. */
export type WordOp = NonNullable<BlockDiff['words']>[number];

type Translate = (key: string, vars?: Record<string, string | number>) => string;
type Registry = Pick<BlockRegistry, 'get'>;

/**
 * Edits beyond this many make jsdiff give up on aligning two texts: the old text is then shown deleted and the new
 * one inserted. Keeps the diff of two unrelated long texts from taking seconds.
 */
const MAX_EDIT_LENGTH = 2_000;

/**
 * A word-level diff of two texts: words, punctuation and runs of white space are the tokens, and runs of the same
 * kind are merged. The `eq` and `del` runs spell the old text, the `eq` and `ins` runs the new one.
 */
export function wordDiff(from: string, to: string): WordOp[] {
  if (from === to) return from === '' ? [] : [{ op: 'eq', text: from }];
  const out: WordOp[] = [];
  const push = (op: WordOp['op'], text: string): void => {
    if (text === '') return;
    const last = out[out.length - 1];
    if (last !== undefined && last.op === op) last.text += text;
    else out.push({ op, text });
  };
  const changes = diffWordsWithSpace(from, to, { maxEditLength: MAX_EDIT_LENGTH });
  if (changes === undefined) {
    push('del', from);
    push('ins', to);
    return out;
  }
  for (const c of changes) push(c.added ? 'ins' : c.removed ? 'del' : 'eq', c.value);
  return out;
}

interface Place {
  block: Block;
  parent: string;
  index: number;
  /** '3' at the top level, 'Columns > Column 2 > 3' inside containers. */
  path: string;
}

function places(doc: FolioDoc, registry: Registry, t: Translate): { map: Map<string, Place>; order: string[] } {
  const map = new Map<string, Place>();
  const order: string[] = [];
  const labels = new Map<string, string>();
  walk(doc, (block, info) => {
    const parent = info.parent?.id ?? 'root';
    const def = registry.get(block.type);
    const title = def ? t(def.title) : block.type;
    // 'Columns > Column 2 > 3': a top-level container by its title, nested ones with their position, then the index.
    const parentLabel = parent === 'root' ? '' : (labels.get(parent) ?? '');
    labels.set(block.id, parentLabel === '' ? title : `${parentLabel} > ${title} ${info.index + 1}`);
    const position = String(info.index + 1);
    map.set(block.id, { block, parent, index: info.index, path: parentLabel === '' ? position : `${parentLabel} > ${position}` });
    order.push(block.id);
  });
  return { map, order };
}

/** The items of `seq` outside its longest increasing run of old positions: the blocks that moved among siblings. */
function movedInOrder(seq: readonly { id: string; old: number }[]): Set<string> {
  const tails: number[] = [];
  const tailIdx: number[] = [];
  const prev = new Array<number>(seq.length).fill(-1);
  seq.forEach((item, k) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((tails[mid] as number) < item.old) lo = mid + 1;
      else hi = mid;
    }
    tails[lo] = item.old;
    tailIdx[lo] = k;
    prev[k] = lo > 0 ? (tailIdx[lo - 1] as number) : -1;
  });
  const keep = new Set<number>();
  for (let k = tailIdx[tails.length - 1] ?? -1; k >= 0; k = prev[k] as number) keep.add(k);
  const moved = new Set<string>();
  seq.forEach((item, k) => {
    if (!keep.has(k)) moved.add(item.id);
  });
  return moved;
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function textValue(value: unknown, rich: boolean): string {
  if (typeof value === 'string') return value;
  if (rich && value !== undefined && value !== null) return textOf(value as RichTextValue);
  return '';
}

/** The changes of a block in both documents: word diffs of its text fields, its other attributes by name. */
function blockChanges(before: Block, after: Block, registry: Registry): Pick<BlockDiff, 'words' | 'attrs'> {
  const def = registry.get(after.type);
  const rich = new Set(Object.keys(def?.richText ?? {}).filter((k) => !k.includes('*')));
  const text = new Set([...rich, ...(def?.translatable ?? []).filter((k) => !k.includes('*') && !k.includes('.'))]);
  const words: WordOp[] = [];
  const attrs: NonNullable<BlockDiff['attrs']> = [];
  const names = new Set([...Object.keys(before.attrs), ...Object.keys(after.attrs)]);
  for (const name of names) {
    const from = before.attrs[name];
    const to = after.attrs[name];
    if (same(from, to)) continue;
    const isRich = rich.has(name);
    if (text.has(name) && (isRich || typeof from === 'string' || typeof to === 'string')) {
      const a = textValue(from, isRich);
      const b = textValue(to, isRich);
      if (words.length > 0) words.push({ op: 'eq', text: ' / ' });
      words.push(...wordDiff(a, b));
      // The same words with other marks or links: the change is listed as an attribute too.
      if (a === b) attrs.push({ name, from, to });
    } else {
      attrs.push({ name, from, to });
    }
  }
  const out: Pick<BlockDiff, 'words' | 'attrs'> = {};
  if (words.some((w) => w.op !== 'eq')) out.words = words;
  if (attrs.length > 0) out.attrs = attrs;
  return out;
}

/**
 * One entry per block id in either document, in the order of `to` with removed blocks at their old place (after
 * the block that came before them in `from`). A block is `moved` when its parent changed, or when it left the
 * longest run of siblings that kept their order; a block that also changed is `changed` with its paths set.
 * `registry` gives the text fields (word diffs) and the block titles of move paths; `t` translates those titles.
 */
export function diffDocs(from: FolioDoc, to: FolioDoc, registry: Registry, t: Translate): BlockDiff[] {
  const a = places(from, registry, t);
  const b = places(to, registry, t);

  const moved = new Set<string>();
  const byParent = new Map<string, { id: string; old: number; now: number }[]>();
  for (const id of b.order) {
    const now = b.map.get(id) as Place;
    const old = a.map.get(id);
    if (old === undefined) continue;
    if (old.parent !== now.parent) {
      moved.add(id);
      continue;
    }
    const list = byParent.get(now.parent) ?? [];
    list.push({ id, old: old.index, now: now.index });
    byParent.set(now.parent, list);
  }
  for (const list of byParent.values()) {
    list.sort((x, y) => x.now - y.now);
    for (const id of movedInOrder(list)) moved.add(id);
  }

  const entries = new Map<string, BlockDiff>();
  for (const id of b.order) {
    const now = b.map.get(id) as Place;
    const old = a.map.get(id);
    if (old === undefined) {
      entries.set(id, { id, type: now.block.type, status: 'added' });
      continue;
    }
    const typeChanged = old.block.type !== now.block.type;
    const changes = blockChanges(old.block, now.block, registry);
    const changed = typeChanged || changes.words !== undefined || changes.attrs !== undefined;
    const entry: BlockDiff = { id, type: now.block.type, status: changed ? 'changed' : moved.has(id) ? 'moved' : 'same', ...changes };
    if (typeChanged) entry.attrs = [{ name: 'type', from: old.block.type, to: now.block.type }, ...(entry.attrs ?? [])];
    if (moved.has(id)) {
      entry.fromPath = old.path;
      entry.toPath = now.path;
    }
    entries.set(id, entry);
  }

  const order = [...b.order];
  a.order.forEach((id, k) => {
    if (b.map.has(id)) return;
    const old = a.map.get(id) as Place;
    entries.set(id, { id, type: old.block.type, status: 'removed' });
    let at = 0;
    for (let p = k - 1; p >= 0; p--) {
      const idx = order.indexOf(a.order[p] as string);
      if (idx >= 0) {
        at = idx + 1;
        break;
      }
    }
    order.splice(at, 0, id);
  });
  return order.map((id) => entries.get(id) as BlockDiff);
}
