// The save pipeline (PLAN 4.9, 3.5): every write of a post goes through it, from the posts API, the editor's
// autosave, imports, starters and plugins. W4 builds it in P1.
import type { Post, PostInput, User } from '@folio/shared/hooks';
import { notImplementedError } from '../runtime/errors.js';

/** A warning a save answers with next to a 200 (7.2): `html_sanitized`, `machine_translation_failed`. */
export interface Warning {
  code: string;
  /** In the user's admin language. */
  message: string;
  blockId?: string;
}

export type SaveInput = PostInput & { id?: number; type: string; lang: string };

export interface SaveOptions {
  /** Why the revision was made. */
  reason?: string;
  /** A WXR or starter import (13.16, 10.5). */
  importing?: boolean;
}

export async function runSavePipeline(
  _input: SaveInput,
  _user: User,
  _opts?: SaveOptions,
): Promise<{ post: Post; warnings: Warning[] }> {
  throw notImplementedError('P1', 'the save pipeline');
}
