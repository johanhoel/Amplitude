// The layout direction of a container's children: dnd-kit's sorting strategy and the drop indicator use it (12.7).
import type { BlockDef, Orientation } from './types.js';

/** A container's orientation for these attributes; null for a leaf. */
export function containerOrientation(def: Pick<BlockDef, 'container'>, attrs: Record<string, unknown>): Orientation | null {
  const o = def.container?.orientation;
  if (o === undefined) return null;
  return typeof o === 'function' ? o(attrs) : o;
}
