// Alt text prompts (PLAN 12.8, 12.9, 13.11): an image or gallery item with empty alt that is not marked
// decorative. These are prompts, not errors: saving and publishing still work. A cover is decorative by design.
import type { Block } from '@folio/shared/schema';

/** An image from the library. One saved with an outside address (4.5) needs replacing, not alt text. */
function hasImage(attrs: Readonly<Record<string, unknown>>): boolean {
  return typeof attrs['mediaId'] === 'number';
}

function emptyAlt(value: unknown): boolean {
  return typeof value !== 'string' || value.trim() === '';
}

/** How many images of a block lack alt text: 0 or 1 for an image, the items without alt for a gallery. */
export function missingAltCount(block: Pick<Block, 'type' | 'attrs'>): number {
  const a = block.attrs;
  if (block.type === 'core/image') return hasImage(a) && a['decorative'] !== true && emptyAlt(a['alt']) ? 1 : 0;
  if (block.type === 'core/gallery' && Array.isArray(a['items'])) {
    return a['items'].filter((item) => typeof item === 'object' && item !== null && emptyAlt((item as Record<string, unknown>)['alt'])).length;
  }
  return 0;
}

/** The blocks of a document with images that lack alt text, in document order. */
export function blocksMissingAlt(byId: Readonly<Record<string, Pick<Block, 'type' | 'attrs'>>>, order: readonly string[]): { id: string; count: number }[] {
  const out: { id: string; count: number }[] = [];
  for (const id of order) {
    const block = byId[id];
    if (block === undefined) continue;
    const count = missingAltCount(block);
    if (count > 0) out.push({ id, count });
  }
  return out;
}
