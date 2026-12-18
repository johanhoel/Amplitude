// Document validation (PLAN 4.1, 4.9 steps 2, 3 and 6). parseDocument checks shapes, ids, types and LIMITS without
// recursion, so a hostile document cannot overflow the stack; validateTree checks nesting against the registry.
import { z } from 'zod';
import type { BlockRegistry } from '../registry/registry.js';
import { isBlockId, isBlockType } from './ids.js';
import { LIMITS, type Block, type BlockId, type FolioDoc } from './types.js';

/**
 * One problem with a document. `code` is a key under `server.validation.` (7.2); `path` is relative to the request
 * body ('doc.blocks[3].inner[1].attrs'); `blockId` is set when the problem belongs to a block with a valid id.
 */
export interface DocIssue {
  path: string;
  code: DocIssueCode;
  blockId?: BlockId;
  vars?: Record<string, string | number>;
}

export type DocIssueCode =
  | 'invalid_type'
  | 'unrecognized_keys'
  | 'invalid_version'
  | 'invalid_block_id'
  | 'invalid_block_type'
  | 'duplicate_block_id'
  | 'too_deep'
  | 'too_many_blocks'
  | 'too_large'
  | 'block_not_allowed'
  | 'inner_not_allowed'
  | 'columns_count';

export type ParseDocumentResult = { ok: true; doc: FolioDoc } | { ok: false; issues: DocIssue[] };

const DOC_KEYS = new Set(['v', 'blocks']);
const BLOCK_KEYS = new Set(['id', 'type', 'v', 'attrs', 'inner']);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v) as unknown;
  return proto === Object.prototype || proto === null;
}

/** UTF-8 bytes of JSON.stringify(doc); Infinity when it cannot be serialized. */
export function docBytes(doc: unknown): number {
  try {
    return new TextEncoder().encode(JSON.stringify(doc)).length;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

/**
 * Checks a value against the FolioDoc shape, the id and type formats, unique ids and LIMITS (depth 8, 2,000
 * blocks, 2 MB). Attribute values are only checked to be plain objects here; their schemas run later (4.9 step 5).
 * `basePath` prefixes every issue path; default 'doc'.
 */
export function parseDocument(input: unknown, opts: { basePath?: string } = {}): ParseDocumentResult {
  const base = opts.basePath ?? 'doc';
  const at = (p: string): string => (base === '' ? p : p === '' ? base : `${base}.${p}`);
  const issues: DocIssue[] = [];

  if (!isPlainObject(input)) return { ok: false, issues: [{ path: at(''), code: 'invalid_type' }] };
  const extra = Object.keys(input).filter((k) => !DOC_KEYS.has(k));
  if (extra.length > 0) issues.push({ path: at(''), code: 'unrecognized_keys', vars: { keys: extra.join(', ') } });
  if (input['v'] !== 1) issues.push({ path: at('v'), code: 'invalid_version' });
  const blocks = input['blocks'];
  if (!Array.isArray(blocks)) {
    issues.push({ path: at('blocks'), code: 'invalid_type' });
    return { ok: false, issues };
  }

  const seen = new Set<string>();
  let count = 0;
  const stack: Array<{ value: unknown; path: string; depth: number }> = [];
  for (let i = blocks.length - 1; i >= 0; i--) stack.push({ value: blocks[i], path: `blocks[${i}]`, depth: 1 });

  while (stack.length > 0) {
    const item = stack.pop();
    if (item === undefined) break;
    const { value, path, depth } = item;
    count += 1;
    if (count > LIMITS.blocks) {
      issues.push({ path: at('blocks'), code: 'too_many_blocks', vars: { max: LIMITS.blocks } });
      break;
    }
    if (!isPlainObject(value)) {
      issues.push({ path: at(path), code: 'invalid_type' });
      continue;
    }
    const id = value['id'];
    const blockId = isBlockId(id) ? id : undefined;
    const issue = (p: string, code: DocIssueCode, vars?: DocIssue['vars']): void => {
      const entry: DocIssue = { path: at(p), code };
      if (blockId !== undefined) entry.blockId = blockId;
      if (vars !== undefined) entry.vars = vars;
      issues.push(entry);
    };
    const extraKeys = Object.keys(value).filter((k) => !BLOCK_KEYS.has(k));
    if (extraKeys.length > 0) issue(path, 'unrecognized_keys', { keys: extraKeys.join(', ') });
    if (blockId === undefined) issue(`${path}.id`, 'invalid_block_id');
    else if (seen.has(blockId)) issue(`${path}.id`, 'duplicate_block_id');
    else seen.add(blockId);
    if (!isBlockType(value['type'])) issue(`${path}.type`, 'invalid_block_type');
    const v = value['v'];
    if (v !== undefined && !(typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 1000)) {
      issue(`${path}.v`, 'invalid_version');
    }
    if (!isPlainObject(value['attrs'])) issue(`${path}.attrs`, 'invalid_type');
    if (depth > LIMITS.depth) {
      issue(path, 'too_deep', { max: LIMITS.depth });
      continue;
    }
    const inner = value['inner'];
    if (inner === undefined) continue;
    if (!Array.isArray(inner)) {
      issue(`${path}.inner`, 'invalid_type');
      continue;
    }
    for (let i = inner.length - 1; i >= 0; i--) {
      stack.push({ value: inner[i], path: `${path}.inner[${i}]`, depth: depth + 1 });
    }
  }

  if (issues.length === 0) {
    const bytes = docBytes(input);
    if (bytes > LIMITS.bytes) issues.push({ path: at(''), code: 'too_large', vars: { max: LIMITS.bytes } });
  }
  return issues.length > 0 ? { ok: false, issues } : { ok: true, doc: input as unknown as FolioDoc };
}

/**
 * Checks nesting against the registry (4.9 step 6): canInsert for every parent and child, no inner blocks on a
 * known leaf type, and a `core/columns` block with as many children as `ratios` has entries. Blocks of unknown
 * types and the children of unknown containers are opaque and pass.
 */
export function validateTree(
  doc: FolioDoc,
  registry: Pick<BlockRegistry, 'get' | 'canInsert'>,
  opts: { basePath?: string } = {},
): DocIssue[] {
  const base = opts.basePath ?? 'doc';
  const at = (p: string): string => (base === '' ? p : `${base}.${p}`);
  const issues: DocIssue[] = [];
  const visit = (blocks: readonly Block[], parent: Block | null, depth: number, basePath: string): void => {
    blocks.forEach((b, i) => {
      const path = basePath === '' ? `blocks[${i}]` : `${basePath}.inner[${i}]`;
      const def = registry.get(b.type);
      const parentKnown = parent === null || registry.get(parent.type) !== undefined;
      if (def !== undefined && parentKnown && !registry.canInsert(parent?.type ?? 'root', b.type, depth)) {
        issues.push({
          path: at(path),
          code: 'block_not_allowed',
          blockId: b.id,
          vars: { type: b.type, parent: parent?.type ?? 'root' },
        });
      }
      if (def !== undefined && def.container === undefined && (b.inner?.length ?? 0) > 0) {
        issues.push({ path: at(`${path}.inner`), code: 'inner_not_allowed', blockId: b.id });
      }
      if (b.type === 'core/columns' && def !== undefined) {
        const ratios = b.attrs['ratios'];
        const n = b.inner?.length ?? 0;
        if (Array.isArray(ratios) && ratios.length !== n) {
          issues.push({ path: at(`${path}.inner`), code: 'columns_count', blockId: b.id, vars: { expected: ratios.length } });
        }
      }
      if (def?.container === undefined) return;
      if (b.inner !== undefined) visit(b.inner, b, depth + 1, path);
    });
  };
  visit(doc.blocks, null, 1, '');
  return issues;
}

/**
 * The zod schema of a document for request bodies (7.5): parseDocument's checks as zod issues, with the issue's
 * `params.code` naming the `server.validation.` key and `params.blockId` the block.
 */
export const folioDocSchema: z.ZodType<FolioDoc> = z.custom<FolioDoc>().superRefine((value, ctx) => {
  const result = parseDocument(value, { basePath: '' });
  if (result.ok) return;
  for (const issue of result.issues) {
    ctx.addIssue({
      code: 'custom',
      message: issue.code,
      path: pathSegments(issue.path),
      params: { code: issue.code, blockId: issue.blockId, ...issue.vars },
    });
  }
});

/** 'blocks[3].inner[1].attrs' to ['blocks', 3, 'inner', 1, 'attrs']. */
export function pathSegments(path: string): (string | number)[] {
  const out: (string | number)[] = [];
  for (const m of path.matchAll(/([^.[\]]+)|\[(\d+)\]/g)) {
    if (m[2] !== undefined) out.push(Number(m[2]));
    else if (m[1] !== undefined) out.push(m[1]);
  }
  return out;
}

/** ['blocks', 3, 'attrs', 'level'] to 'blocks[3].attrs.level' (the path format of 7.2). */
export function formatPath(segments: readonly PropertyKey[]): string {
  let out = '';
  for (const s of segments) {
    if (typeof s === 'number') out += `[${s}]`;
    else out += out === '' ? String(s) : `.${String(s)}`;
  }
  return out;
}
