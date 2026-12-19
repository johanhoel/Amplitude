// Writing straight to a test server's database (PLAN 5.1), for content the API refuses today but an older version
// saved, such as an image block with an outside address (4.5). Only specs about how the admin handles such old
// content use it; every other spec seeds through the API (helpers/content.ts).
import { join } from 'node:path';
import Database from 'better-sqlite3';
import type { FolioDoc } from './content.js';
import type { DemoServer } from './server.js';

/** Replaces the saved document of post `id` in the server's folio.sqlite, as an older version left it. */
export function writeSavedDoc(folio: Pick<DemoServer, 'dataDir'>, id: number, doc: FolioDoc): void {
  const db = new Database(join(folio.dataDir, 'folio.sqlite'));
  try {
    // The server holds the same file open in WAL mode; wait for its write lock instead of failing.
    db.pragma('busy_timeout = 5000');
    const changed = db.prepare('UPDATE posts SET doc = ? WHERE id = ?').run(JSON.stringify(doc), id).changes;
    if (changed !== 1) throw new Error(`There is no post ${id} in ${folio.dataDir}`);
  } finally {
    db.close();
  }
}
