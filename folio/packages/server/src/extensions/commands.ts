// Plugin commands for the command palette (PLAN 13.17, 9.6 api.admin.registerCommand, 3.5). W10 builds the
// registry in P3; until then no plugin registers any, so commandsFor answers an empty list.
import type { CommandDef, CommandInfo } from '@folio/plugin-api';
import type { User } from '@folio/shared/hooks';
import { notImplementedError } from '../runtime/errors.js';

export function registerCommand(_def: CommandDef & { owner: string }): void {
  throw notImplementedError('P3', 'plugin commands');
}

/** The commands the user may run, labels in `lang`: the rows of GET /api/v1/admin/commands (7.4). */
export function commandsFor(_user: User, _lang: string): CommandInfo[] {
  return [];
}
