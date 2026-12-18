// WordPress import (PLAN 13.16, 3.5): parse the WXR file, convert content to blocks, map authors, fetch media and
// save through the save pipeline. The import job and `folio import-wxr` both call runWxrImport. W4 builds it in P3.
import type { User } from '@folio/shared/hooks';
import { notImplementedError } from '../../runtime/errors.js';

export interface WxrImportOptions {
  dryRun: boolean;
  lang: string;
  downloadMedia: boolean;
  /** WordPress login to a user id, or 'create'. */
  authorMap?: Record<string, number | 'create'>;
}

export interface WxrImportContext {
  signal?: AbortSignal;
  progress?: (done: number, total: number) => void;
}

/** The job result; the screen builds the author table from `authors`. */
export interface WxrReport {
  dryRun: boolean;
  counts: { posts: number; pages: number; attachments: number; comments: number; terms: number; users: number };
  /** `mapsTo` null means "Create". */
  authors: { login: string; email: string; displayName: string; mapsTo: number | null }[];
  /** `reason` is a key in `admin`, area `server`. */
  skipped: { wpId: number; title: string; reason: string }[];
  /** The `core/html` blocks per post. */
  htmlFallbacks: { wpId: number; title: string; blocks: number }[];
  media: { url: string; state: 'to_fetch' | 'fetched' | 'kept_remote' }[];
  /** `postId` is null in a dry run. */
  oldPaths: { oldPath: string; postId: number | null; lang: string }[];
  /** Translated into the user's admin language. */
  warnings: string[];
}

export async function runWxrImport(
  _file: string,
  _opts: WxrImportOptions,
  _user: User,
  _ctx?: WxrImportContext,
): Promise<WxrReport> {
  throw notImplementedError('P3', 'WordPress import');
}
