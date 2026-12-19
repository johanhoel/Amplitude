// Attribute checks of a whole document (PLAN 4.9 step 5): each known block is migrated, then parsed by its
// definition's strict schema. Every issue carries the path from the request body to the attribute and the block's
// id, so a 422 can outline the failing block in the editor (7.2, 12.10).
import type { z } from 'zod';
import { issueCode } from '../fields/messages.js';
import type { BlockRegistry } from '../registry/registry.js';
import { MigrationError, migrateBlock } from '../schema/migrate.js';
import type { Block, FolioDoc } from '../schema/types.js';
import { formatPath } from '../schema/validate.js';

export interface AttrIssue {
  /** 'doc.blocks[3].inner[1].attrs.level'. */
  path: string;
  /** A key under `server.validation.` (7.2). */
  code: string;
  vars: Record<string, string | number>;
  blockId: string;
  type: string;
  /** The zod issue, for zodIssueMessage; undefined when a migration failed. */
  issue?: z.core.$ZodIssue;
}

export type ValidateAttrsResult = { ok: true; blocks: Block[] } | { ok: false; issues: AttrIssue[] };

/**
 * Migrates and parses the attributes of every block whose type the registry knows, depth first. On success the
 * blocks come back with migrated and parsed attributes (defaults filled in), unknown types unchanged; on failure
 * every issue is listed. `basePath` prefixes the paths; default 'doc'.
 */
export function validateBlockAttrs(
  doc: FolioDoc | readonly Block[],
  registry: Pick<BlockRegistry, 'get'>,
  opts: { basePath?: string } = {},
): ValidateAttrsResult {
  const base = opts.basePath ?? 'doc';
  const issues: AttrIssue[] = [];
  const visit = (blocks: readonly Block[], segments: (string | number)[], depth: number): Block[] => {
    if (depth > 64) return [...blocks];
    return blocks.map((b, i) => {
      const at = [...segments, i];
      const def = registry.get(b.type);
      let out: Block = b;
      if (def !== undefined) {
        try {
          const migrated = migrateBlock(b, def);
          const parsed = def.attrs.safeParse(migrated.attrs);
          if (parsed.success) {
            out = { ...migrated, attrs: parsed.data };
          } else {
            for (const issue of parsed.error.issues) {
              const { code, vars } = issueCode(issue);
              const path = formatPath([...at, 'attrs', ...issue.path]);
              issues.push({ path: base === '' ? path : `${base}.${path}`, code, vars, blockId: b.id, type: b.type, issue });
            }
          }
        } catch (error) {
          const path = formatPath([...at, 'attrs']);
          const from = error instanceof MigrationError ? error.from : b.v ?? 1;
          issues.push({
            path: base === '' ? path : `${base}.${path}`,
            code: 'invalid_version',
            vars: { from },
            blockId: b.id,
            type: b.type,
          });
        }
      }
      if (Array.isArray(b.inner)) out = { ...out, inner: visit(b.inner, [...at, 'inner'], depth + 1) };
      return out;
    });
  };
  const top = Array.isArray(doc) ? doc : (doc as FolioDoc).blocks;
  const blocks = visit(top, ['blocks'], 0);
  return issues.length === 0 ? { ok: true, blocks } : { ok: false, issues };
}
