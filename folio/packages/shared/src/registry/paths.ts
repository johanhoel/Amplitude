// Translatable attribute paths (PLAN 4.4 `translatable`): 'text', 'items.*.alt', 'rows.*.*'. A `*` segment
// matches every index of an array or every key of a plain object.
import type { BlockDef } from './types.js';

export interface PathValue {
  /** The concrete path: 'items.0.alt'. */
  path: string;
  value: unknown;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Every value a path pattern reaches in `root`, in document order. Missing segments give nothing. */
export function expandPath(root: unknown, pattern: string): PathValue[] {
  const segments = pattern.split('.');
  let current: PathValue[] = [{ path: '', value: root }];
  for (const seg of segments) {
    const next: PathValue[] = [];
    for (const { path, value } of current) {
      const join = (key: string | number): string => (path === '' ? String(key) : `${path}.${key}`);
      if (seg === '*') {
        if (Array.isArray(value)) value.forEach((v, i) => next.push({ path: join(i), value: v }));
        else if (isPlainObject(value)) for (const [k, v] of Object.entries(value)) next.push({ path: join(k), value: v });
      } else if (Array.isArray(value)) {
        if (/^(0|[1-9][0-9]*)$/.test(seg) && Number(seg) < value.length) {
          next.push({ path: join(seg), value: value[Number(seg)] });
        }
      } else if (isPlainObject(value) && Object.hasOwn(value, seg)) {
        next.push({ path: join(seg), value: value[seg] });
      }
    }
    current = next;
  }
  return current;
}

/** The values of every translatable path of a block's attributes, in the order of `def.translatable`. */
export function translatableValues(def: Pick<BlockDef, 'translatable'>, attrs: Record<string, unknown>): PathValue[] {
  return def.translatable.flatMap((p) => expandPath(attrs, p));
}

/** Writes `value` at a concrete path (no `*`), creating nothing: returns false when a segment is missing. */
export function setAtPath(root: unknown, path: string, value: unknown): boolean {
  const segments = path.split('.');
  let target: unknown = root;
  for (let i = 0; i < segments.length - 1; i++) {
    const seg = segments[i] ?? '';
    if (Array.isArray(target)) target = target[Number(seg)];
    else if (isPlainObject(target) && Object.hasOwn(target, seg)) target = target[seg];
    else return false;
  }
  const last = segments[segments.length - 1] ?? '';
  if (Array.isArray(target) && /^(0|[1-9][0-9]*)$/.test(last) && Number(last) < target.length) {
    target[Number(last)] = value;
    return true;
  }
  if (isPlainObject(target) && Object.hasOwn(target, last)) {
    target[last] = value;
    return true;
  }
  return false;
}
