// What the content modules share: the database, the block registry and the log. api/posts.ts sets it when the app
// is built (createApp registers every API module), so runSavePipeline and the scheduled tasks, whose 3.5 signatures
// take no database, reach the same objects as the routes.
import type { Database } from 'better-sqlite3';
import type { BlockRegistry } from '@folio/shared/registry';
import { silentLogger, type Logger } from '../log.js';

export interface ContentContext {
  db: Database;
  registry: BlockRegistry;
  log: Logger;
}

let current: ContentContext | null = null;

export function setContentContext(ctx: ContentContext): void {
  current = ctx;
}

/** The context the app set; throws before createApp ran. */
export function contentContext(): ContentContext {
  if (current === null) throw new Error('content/context.ts: setContentContext() has not run');
  return current;
}

/** The log of the content modules, a silent one before the app is built. */
export function contentLog(): Logger {
  return current?.log ?? silentLogger();
}
