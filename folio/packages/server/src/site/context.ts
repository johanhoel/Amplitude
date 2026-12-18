// What the site modules share (PLAN 8): the database, the block registry, the log and the config. siteRouter sets
// it when the app is built; createRenderContext and the part and query helpers read it.
import type { Database } from 'better-sqlite3';
import type { BlockRegistry } from '@folio/shared/registry';
import type { Config } from '../config.js';
import type { Logger } from '../log.js';

export interface SiteContext {
  db: Database;
  registry: BlockRegistry;
  log: Logger;
  config: Pick<Config, 'dataDir' | 'version'>;
}

let current: SiteContext | null = null;

export function setSiteContext(ctx: SiteContext): void {
  current = ctx;
}

/** The context siteRouter set. Throws before that, since nothing on the site can render without it. */
export function siteContext(): SiteContext {
  if (!current) throw new Error('site/context.ts: siteRouter() has not run');
  return current;
}

export function peekSiteContext(): SiteContext | null {
  return current;
}
