// Every `folio` command with its final name (PLAN 13.9). Commands of later phases say which phase builds them.
import { laterPhase, type CliCommand } from './context.js';
import { demo } from './demo.js';
import { migrateCommand } from './migrate.js';
import { resetPassword } from './reset-password.js';
import { setupCode } from './setup-code.js';

export const COMMANDS: Readonly<Record<string, CliCommand>> = {
  'setup-code': setupCode,
  user: laterPhase('user create <login> <email> --role <role> [--password-stdin] | user set-role <login> <role>', 'P2'),
  invite: laterPhase('invite <email> --role <role>', 'P2'),
  'reset-password': resetPassword,
  cache: laterPhase('cache clear', 'P2'),
  'safe-mode': laterPhase('safe-mode on|off', 'P2'),
  export: laterPhase('export [--out <file>]', 'P2'),
  'import-wxr': laterPhase('import-wxr <file> [--dry-run] [--lang <code>] [--no-media]', 'P3'),
  backup: laterPhase('backup [--out <dir>]', 'P2'),
  restore: laterPhase('restore <path>', 'P2'),
  migrate: migrateCommand,
  demo,
  plugins: laterPhase('plugins list | plugins deactivate <id>', 'P3'),
};

export function usageText(): string {
  return ['Usage: folio <command>', '', ...Object.values(COMMANDS).map((c) => `  folio ${c.usage}`)].join('\n');
}
