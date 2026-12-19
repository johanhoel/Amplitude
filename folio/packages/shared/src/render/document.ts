// renderDocument and renderBlockStatic (PLAN 4.7). The site, the editor preview, feeds and mails render documents
// with this code; blocks render in document order, children before their container.
import type { BlockDef } from '../registry/types.js';
import { migrateBlock } from '../schema/migrate.js';
import { LIMITS, type Block, type FolioDoc } from '../schema/types.js';
import { EMPTY, html, isSafeHtml, joinHtml, toSafeHtml, type SafeHtml } from './html.js';
import type { RenderContext, RenderError, RenderHooks } from './types.js';

const PATTERN_REF = 'core/pattern-ref';
const DEFAULT_TIMEOUT_MS = 2000;

type Prepared =
  | { ok: true; def: BlockDef; block: Block }
  | { ok: false; out: SafeHtml; error?: RenderError };

/** Steps 1 and 2: look the type up, migrate, check the attributes. */
function prepare(block: Block, ctx: RenderContext): Prepared {
  // A content.blocks filter or a pattern can hand over anything; what is not a block renders nothing.
  if (typeof block !== 'object' || block === null || typeof block.type !== 'string') return { ok: false, out: EMPTY };
  const def = ctx.registry.get(block.type);
  if (def === undefined) {
    const out = ctx.mode === 'editor' ? html`<div class="fo-unknown-block" data-folio-type="${block.type}"></div>` : EMPTY;
    return { ok: false, out };
  }
  try {
    const migrated = migrateBlock(block, def);
    const parsed = def.attrs.safeParse(migrated.attrs);
    if (!parsed.success) {
      const first = parsed.error.issues[0];
      const where = first ? `${first.code} ${first.path.map(String).join('.')}`.trim() : 'invalid';
      return {
        ok: false,
        out: errorMarkup(block, where, ctx),
        error: { blockId: block.id, type: block.type, kind: 'invalid', error: parsed.error },
      };
    }
    return { ok: true, def, block: { ...migrated, attrs: parsed.data } };
  } catch (error) {
    return {
      ok: false,
      out: errorMarkup(block, 'migration', ctx),
      error: { blockId: block.id, type: block.type, kind: 'invalid', error },
    };
  }
}

function errorMarkup(block: Block, detail: string, ctx: RenderContext): SafeHtml {
  return ctx.mode === 'editor'
    ? html`<div class="fo-block-error" data-folio-block="${block.id}" data-folio-error="${detail}"></div>`
    : EMPTY;
}

/** The blocks a `core/pattern-ref` stands for, or null when it renders nothing (unknown ref, cycle, too deep). */
function patternBlocks(block: Block, ctx: RenderContext): { ref: string; blocks: Block[] } | null {
  const ref = block.attrs['ref'];
  if (typeof ref !== 'string' || ref === '' || ctx.seenPatterns.has(ref) || ctx.depth + 1 > LIMITS.depth) return null;
  const doc = ctx.pattern(ref);
  return doc === undefined ? null : { ref, blocks: doc.blocks };
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new RenderTimeoutError(ms)), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(timer);
        reject(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });
}

function isThenable(x: unknown): x is PromiseLike<unknown> {
  return typeof x === 'object' && x !== null && typeof (x as { then?: unknown }).then === 'function';
}

class RenderTimeoutError extends Error {
  constructor(ms: number) {
    super(`Block render took longer than ${ms} ms`);
    this.name = 'RenderTimeoutError';
  }
}

async function renderList(blocks: readonly Block[], ctx: RenderContext, hooks: RenderHooks | undefined, depth: number): Promise<SafeHtml> {
  const parts: SafeHtml[] = [];
  for (const block of blocks) parts.push(await renderOne(block, ctx, hooks, depth));
  return joinHtml(parts);
}

/** Calls hooks.onError; a handler that throws cannot stop the page. */
function report(hooks: Pick<RenderHooks, 'onError'> | undefined, error: RenderError | undefined): void {
  if (error === undefined || hooks?.onError === undefined) return;
  try {
    hooks.onError(error);
  } catch {
    // The handler only logs; the block has already rendered EMPTY.
  }
}

async function renderOne(block: Block, ctx: RenderContext, hooks: RenderHooks | undefined, depth: number): Promise<SafeHtml> {
  ctx.depth = depth;
  const prepared = prepare(block, ctx);
  if (!prepared.ok) {
    report(hooks, prepared.error);
    return prepared.out;
  }
  const { def, block: current } = prepared;

  let inner: SafeHtml = EMPTY;
  if (current.type === PATTERN_REF) {
    const pattern = patternBlocks(current, ctx);
    if (pattern !== null) {
      ctx.seenPatterns.add(pattern.ref);
      try {
        inner = await renderList(pattern.blocks, ctx, hooks, depth + 1);
      } finally {
        ctx.seenPatterns.delete(pattern.ref);
      }
    }
  } else if (def.container !== undefined && current.inner !== undefined && depth < LIMITS.depth) {
    inner = await renderList(current.inner, ctx, hooks, depth + 1);
  }
  ctx.depth = depth;

  let out: SafeHtml;
  try {
    const result: unknown = def.render(current, ctx, inner);
    const settled = isThenable(result)
      ? await withTimeout(Promise.resolve(result), hooks?.timeoutMs ?? DEFAULT_TIMEOUT_MS)
      : result;
    out = toSafeHtml(settled);
  } catch (error) {
    report(hooks, {
      blockId: current.id,
      type: current.type,
      kind: error instanceof RenderTimeoutError ? 'timeout' : 'failed',
      error,
    });
    return errorMarkup(current, 'render', ctx);
  }
  if (hooks?.block) {
    const filtered: unknown = await hooks.block(out, current, ctx);
    out = toSafeHtml(filtered);
  }
  return out;
}

/**
 * Renders a document or a list of blocks: the content.blocks hook over the top-level blocks, then each block in
 * document order (unknown type: EMPTY, a placeholder in the editor; failed migration or attribute check: EMPTY,
 * the error on the block in the editor; containers render their children first; a plugin result that is not
 * SafeHtml is escaped; a render that throws or runs past `timeoutMs` gives EMPTY and hooks.onError), then the
 * block.render hook. `core/pattern-ref` gets the referenced pattern's blocks rendered as its inner markup, in
 * ctx.lang, unless the ref is already being rendered or the depth would pass LIMITS.depth.
 */
export async function renderDocument(doc: FolioDoc | Block[], ctx: RenderContext, hooks?: RenderHooks): Promise<SafeHtml> {
  const start = ctx.depth;
  const top = Array.isArray(doc) ? doc : doc.blocks;
  const filtered: unknown = hooks?.blocks ? await hooks.blocks(top, ctx) : top;
  const blocks = Array.isArray(filtered) ? (filtered as Block[]) : top;
  try {
    return await renderList(blocks, ctx, hooks, start + 1);
  } finally {
    ctx.depth = start;
  }
}

/**
 * Renders one block and its children synchronously, without the content.blocks and block.render filters: core
 * blocks whose render is synchronous (the editor's static previews). Steps 1 to 4 of renderDocument apply, and
 * `hooks.onError` hears about the blocks they leave out. A block whose render returns a promise renders EMPTY
 * (kind `failed`): dynamic and plugin blocks go through renderDocument on the server.
 */
export function renderBlockStatic(block: Block, ctx: RenderContext, hooks?: Pick<RenderHooks, 'onError'>): SafeHtml {
  const start = ctx.depth;
  try {
    return renderStatic(block, ctx, start + 1, hooks);
  } finally {
    ctx.depth = start;
  }
}

function renderStatic(block: Block, ctx: RenderContext, depth: number, hooks: Pick<RenderHooks, 'onError'> | undefined): SafeHtml {
  ctx.depth = depth;
  const prepared = prepare(block, ctx);
  if (!prepared.ok) {
    report(hooks, prepared.error);
    return prepared.out;
  }
  const { def, block: current } = prepared;
  let inner: SafeHtml = EMPTY;
  if (current.type === PATTERN_REF) {
    const pattern = patternBlocks(current, ctx);
    if (pattern !== null) {
      ctx.seenPatterns.add(pattern.ref);
      try {
        inner = joinHtml(pattern.blocks.map((b) => renderStatic(b, ctx, depth + 1, hooks)));
      } finally {
        ctx.seenPatterns.delete(pattern.ref);
      }
    }
  } else if (def.container !== undefined && current.inner !== undefined && depth < LIMITS.depth) {
    inner = joinHtml(current.inner.map((b) => renderStatic(b, ctx, depth + 1, hooks)));
  }
  ctx.depth = depth;
  try {
    const result: unknown = def.render(current, ctx, inner);
    if (isThenable(result)) {
      Promise.resolve(result).catch(() => undefined);
      throw new Error(`${current.type} renders asynchronously; render it with renderDocument`);
    }
    return isSafeHtml(result) ? result : toSafeHtml(result);
  } catch (error) {
    report(hooks, { blockId: current.id, type: current.type, kind: 'failed', error });
    return errorMarkup(current, 'render', ctx);
  }
}
