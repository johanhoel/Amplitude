// Path containment (PLAN 14.2): every file path built from input resolves under its root, for uploads, theme and
// plugin assets, api.files, restore and zip extraction.
import { realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';

/** Thrown when a path would leave its root. */
export class PathEscapeError extends Error {
  constructor(rel: string) {
    super(`Path "${rel}" leaves its folder`);
    this.name = 'PathEscapeError';
  }
}

function inside(root: string, target: string): boolean {
  const r = relative(root, target);
  return r === '' || (!r.startsWith(`..${sep}`) && r !== '..' && !isAbsolute(r));
}

/** `root/rel` resolved, or a PathEscapeError when it is not under `root`. NUL bytes are refused. */
export function within(root: string, rel: string): string {
  if (rel.includes('\0')) throw new PathEscapeError(rel);
  const base = resolve(root);
  const target = resolve(base, rel);
  if (!inside(base, target)) throw new PathEscapeError(rel);
  return target;
}

/** within() after fs.realpath for reads, so a symlink cannot point outside. Throws when the file is missing. */
export function withinReal(root: string, rel: string): string {
  const target = realpathSync(within(root, rel));
  const base = realpathSync(resolve(root));
  if (!inside(base, target)) throw new PathEscapeError(rel);
  return target;
}
