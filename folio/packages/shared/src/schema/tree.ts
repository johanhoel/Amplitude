// Tree helpers (PLAN 4.1 `schema/tree.ts`).
import type { BlockRegistry } from '../registry/registry.js';
import { translatableValues } from '../registry/paths.js';
import { textOf } from '../richtext/text.js';
import type { RichTextValue } from '../richtext/types.js';
import { parseInternalLink } from '../util/url.js';
import { newBlockId } from './ids.js';
import type { Block, BlockId, FolioDoc, NormalizedDoc } from './types.js';

export interface WalkInfo {
  /** null for root children. */
  parent: Block | null;
  /** Root children are depth 1. */
  depth: number;
  /** Position among its siblings. */
  index: number;
  /** 'blocks[2].inner[0]'. */
  path: string;
}

function rootBlocks(doc: FolioDoc | readonly Block[]): readonly Block[] {
  return Array.isArray(doc) ? doc : (doc as FolioDoc).blocks;
}

/**
 * Visits every block depth first, in document order. Returning false from `visit` skips that block's children.
 * Iterative, so a deep tree cannot overflow the stack.
 */
export function walk(doc: FolioDoc | readonly Block[], visit: (block: Block, info: WalkInfo) => void | false): void {
  const stack: Array<{ block: Block; info: WalkInfo }> = [];
  const push = (blocks: readonly Block[], parent: Block | null, depth: number, base: string): void => {
    for (let i = blocks.length - 1; i >= 0; i--) {
      const block = blocks[i];
      if (block === undefined) continue;
      const path = base === '' ? `blocks[${i}]` : `${base}.inner[${i}]`;
      stack.push({ block, info: { parent, depth, index: i, path } });
    }
  };
  push(rootBlocks(doc), null, 1, '');
  while (stack.length > 0) {
    const item = stack.pop();
    if (item === undefined) break;
    if (visit(item.block, item.info) === false) continue;
    if (Array.isArray(item.block.inner)) push(item.block.inner, item.block, item.info.depth + 1, item.info.path);
  }
}

/** The block with this id, anywhere in the tree. */
export function findById(doc: FolioDoc | readonly Block[], id: BlockId): Block | undefined {
  let found: Block | undefined;
  walk(doc, (b) => {
    if (found !== undefined) return false;
    if (b.id === id) found = b;
    return undefined;
  });
  return found;
}

/** Splits a document into the editor store's records (PLAN 12.3). Attribute objects are shared, not copied. */
export function normalize(doc: FolioDoc | readonly Block[]): NormalizedDoc {
  const out: NormalizedDoc = { byId: {}, children: { root: [] }, parentOf: {} };
  walk(doc, (b, info) => {
    const { inner, ...rest } = b;
    out.byId[b.id] = rest;
    const parentId = info.parent?.id ?? 'root';
    out.parentOf[b.id] = parentId;
    (out.children[parentId] ??= []).push(b.id);
    if (inner !== undefined) out.children[b.id] ??= [];
  });
  return out;
}

/** Rebuilds a FolioDoc from normalized records. Blocks with a `children` entry get `inner`. */
export function denormalize(n: NormalizedDoc): FolioDoc {
  const build = (id: BlockId, depth: number): Block | null => {
    const rec = n.byId[id];
    if (rec === undefined || depth > 64) return null;
    const kids = n.children[id];
    const block: Block = { ...rec };
    if (kids !== undefined) block.inner = kids.map((k) => build(k, depth + 1)).filter((b): b is Block => b !== null);
    return block;
  };
  const roots = n.children.root ?? [];
  return { v: 1, blocks: roots.map((id) => build(id, 1)).filter((b): b is Block => b !== null) };
}

/**
 * Deep copies of the blocks with a new id for every block (paste, duplicate, pattern and template insert). A
 * translation copies ids unchanged and never calls this.
 */
export function cloneWithNewIds(blocks: readonly Block[]): Block[] {
  const copy = JSON.parse(JSON.stringify(blocks)) as Block[];
  walk(copy, (b) => {
    b.id = newBlockId();
  });
  return copy;
}

const MEDIA_ID_KEYS = new Set(['mediaId', 'posterId']);

function collectFromValue(value: unknown, ids: Set<number>, depth: number): void {
  if (depth > 32) return;
  if (typeof value === 'string') {
    if (value.startsWith('folio:media/')) {
      const link = parseInternalLink(value);
      if (link?.kind === 'media') ids.add(link.id);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const v of value) collectFromValue(v, ids, depth + 1);
    return;
  }
  if (typeof value === 'object' && value !== null) {
    for (const [k, v] of Object.entries(value)) {
      if (MEDIA_ID_KEYS.has(k) && typeof v === 'number' && Number.isInteger(v) && v > 0) ids.add(v);
      else collectFromValue(v, ids, depth + 1);
    }
  }
}

/**
 * Media ids a document uses (media_usage rows): every attribute named `mediaId` or `posterId` at any depth of a
 * block's attributes, and every `folio:media/<id>` link. Sorted ascending.
 */
export function collectMediaIds(doc: FolioDoc | readonly Block[]): number[] {
  const ids = new Set<number>();
  walk(doc, (b) => {
    collectFromValue(b.attrs, ids, 0);
  });
  return [...ids].sort((a, b) => a - b);
}

/** Translation groups of the synced patterns a document references through `core/pattern-ref`, in order, unique. */
export function collectPatternRefs(doc: FolioDoc | readonly Block[]): string[] {
  const refs: string[] = [];
  walk(doc, (b) => {
    const ref = b.attrs['ref'];
    if (b.type === 'core/pattern-ref' && typeof ref === 'string' && ref !== '' && !refs.includes(ref)) refs.push(ref);
  });
  return refs;
}

function isRichTextValue(v: unknown): v is RichTextValue {
  if (Array.isArray(v)) return v.every((n) => typeof n === 'object' && n !== null && typeof n.type === 'string');
  return (
    typeof v === 'object' &&
    v !== null &&
    ((v as { type?: unknown }).type === 'bulletList' || (v as { type?: unknown }).type === 'orderedList')
  );
}

/**
 * Human text of a document (PLAN 4.1, 11.7): one entry per translatable attribute path of each known block, with
 * plain strings as they are and rich text through textOf. Empty texts and unknown block types are left out.
 */
export function translatableText(
  doc: FolioDoc | readonly Block[],
  registry: Pick<BlockRegistry, 'get'>,
): { blockId: BlockId; path: string; text: string }[] {
  const out: { blockId: BlockId; path: string; text: string }[] = [];
  walk(doc, (b) => {
    const def = registry.get(b.type);
    if (def === undefined) return;
    for (const { path, value } of translatableValues(def, b.attrs)) {
      const text = typeof value === 'string' ? value : isRichTextValue(value) ? textOf(value) : '';
      if (text !== '') out.push({ blockId: b.id, path, text });
    }
  });
  return out;
}
