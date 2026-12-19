// The text action registry and its in-memory jobs (PLAN 12.15, 9.6, 3.5): Assist in the editor. W10 builds it in
// P3.
import type { TextActionDef, TextActionInfo, TextActionInput } from '@folio/plugin-api';
import type { User } from '@folio/shared/hooks';
import { notImplementedError } from '../runtime/errors.js';

export function registerTextAction(_def: TextActionDef & { owner: string }): void {
  throw notImplementedError('P3', 'text actions');
}

/** The actions the user may run, labels translated: the rows of GET /api/v1/editor/text-actions (7.4). */
export function textActionsFor(_user: User): TextActionInfo[] {
  throw notImplementedError('P3', 'text actions');
}

/** Starts an action and returns its job id; core sets `userId` from `user` (D69). */
export function startTextAction(_id: string, _input: Omit<TextActionInput, 'userId'>, _user: User): string {
  throw notImplementedError('P3', 'text actions');
}
