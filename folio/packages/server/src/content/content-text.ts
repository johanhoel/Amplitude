// What the save pipeline derives from a document (PLAN 4.9 step 9, 11.7): `content_text` for search and excerpts,
// and `content_hash`, which tells translations that their source's text changed.
import { createHash } from 'node:crypto';
import type { BlockRegistry } from '@folio/shared/registry';
import { translatableText, type FolioDoc } from '@folio/shared/schema';

/** Plain text of every translatable attribute in document order, one line each; the title is not part of it. */
export function contentText(doc: FolioDoc, registry: Pick<BlockRegistry, 'get'>): string {
  return translatableText(doc, registry)
    .map((t) => t.text)
    .join('\n');
}

/** JSON with object keys sorted at every level, so equal values give equal text. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/**
 * The sha256 of canonical JSON of the title, the excerpt, the translatable meta values and every
 * `{blockId, path, text}` of translatableText, sorted by block id and path (11.7). Moving blocks or changing an
 * image leaves it unchanged; changing any human text changes it.
 */
export function contentHash(
  input: { title: string; excerpt: string; meta: Record<string, unknown>; doc: FolioDoc },
  registry: Pick<BlockRegistry, 'get'>,
): string {
  const texts = translatableText(input.doc, registry).sort((a, b) =>
    a.blockId === b.blockId ? (a.path < b.path ? -1 : a.path > b.path ? 1 : 0) : a.blockId < b.blockId ? -1 : 1,
  );
  const canonical = canonicalJson({ title: input.title, excerpt: input.excerpt, meta: input.meta, texts });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}
