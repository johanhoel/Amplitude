// Remote media for the WordPress import (PLAN 3.5, 13.16): fetch under the api.http.fetch rules, then importFile.
// W5 builds it in P3.
import type { Media, User } from '@folio/shared/hooks';
import { notImplementedError } from '../runtime/errors.js';

/** The imported media, or null when the file cannot be fetched or fails the upload checks. */
export async function importRemote(
  _url: string,
  _meta: { title?: string; alt?: string },
  _user: User | null,
): Promise<Media | null> {
  throw notImplementedError('P3', 'remote media import');
}
