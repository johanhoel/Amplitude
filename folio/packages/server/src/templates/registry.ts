// The page template registry (PLAN 10.2, 3.5): built-in, theme and plugin templates. resolveTemplateForPost gives
// the document a new page starts from, with its markers resolved in `lang`. W11 builds it in P3.
import type { User } from '@folio/shared/hooks';
import type { FolioDoc } from '@folio/shared/schema';
import { notImplementedError } from '../runtime/errors.js';

export async function resolveTemplateForPost(
  _templateId: string,
  _lang: string,
  _user: User,
): Promise<{ doc: FolioDoc; layout: string | null }> {
  throw notImplementedError('P3', 'page templates');
}
