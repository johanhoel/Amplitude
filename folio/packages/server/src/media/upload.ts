// The upload pipeline (PLAN 13.6, 14.7). importFile takes a file already on disk through the same checks and
// re-encoding as an upload: starter art, the demo seed and api.media.importFile use it (3.5). W5 builds it in P1.
import type { Media, User } from '@folio/shared/hooks';
import { notImplementedError } from '../runtime/errors.js';

export interface ImportFileMeta {
  title?: string;
  alt?: string;
  originalName: string;
}

export async function importFile(_path: string, _meta: ImportFileMeta, _user: User | null): Promise<Media> {
  throw notImplementedError('P1', 'media uploads');
}
