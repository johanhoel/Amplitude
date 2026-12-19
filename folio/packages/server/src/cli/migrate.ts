// `folio migrate --status` (PLAN 5.2, 13.9): lists applied and pending migrations, core and plugin. It never
// migrates: the server does that at start, after a snapshot.
import type { Database } from 'better-sqlite3';
import { coreMigrations, migrationStatus } from '../db/migrate.js';
import { tableExists } from '../db/open.js';
import { EXIT_OK, EXIT_USAGE, openCliDatabase, type CliCommand } from './context.js';

function date(ms: number): string {
  return new Date(ms).toISOString().replace('T', ' ').slice(0, 16);
}

function pluginLines(db: Database): string[] {
  if (!tableExists(db, 'plugin_migrations')) return ['  none'];
  const rows = db
    .prepare('SELECT plugin_id, version, name, applied_at FROM plugin_migrations ORDER BY plugin_id, version')
    .all() as { plugin_id: string; version: number; name: string; applied_at: number }[];
  if (rows.length === 0) return ['  none'];
  return rows.map((r) => `  ${r.plugin_id} ${String(r.version).padStart(4, '0')}_${r.name}  applied ${date(r.applied_at)}`);
}

export const migrateCommand: CliCommand = {
  usage: 'migrate --status',
  async run(args, ctx) {
    if (args.length !== 1 || args[0] !== '--status') {
      ctx.io.err('Usage: folio migrate --status');
      return EXIT_USAGE;
    }
    const db = openCliDatabase(ctx);
    try {
      const status = migrationStatus(db, coreMigrations());
      ctx.io.out(`Core schema: ${status.current} (this Folio has ${status.latest})`);
      ctx.io.out('Applied:');
      if (status.applied.length === 0) ctx.io.out('  none');
      for (const a of status.applied) {
        const flag = status.changed.includes(a.name) ? '  CHECKSUM CHANGED' : '';
        ctx.io.out(`  ${a.name}  applied ${date(a.appliedAt)} by Folio ${a.folioVersion}${flag}`);
      }
      ctx.io.out('Pending (run at the next start):');
      if (status.pending.length === 0) ctx.io.out('  none');
      for (const p of status.pending) ctx.io.out(`  ${p.name}`);
      if (status.current > status.latest) {
        ctx.io.out('This database was written by a newer Folio. Restore a backup from before the upgrade, or run the newer image.');
      }
      ctx.io.out('Plugin migrations:');
      for (const line of pluginLines(db)) ctx.io.out(line);
      return EXIT_OK;
    } finally {
      db.close();
    }
  },
};
