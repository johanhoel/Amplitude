// The document steps of the save pipeline (PLAN 4.9 steps 2 to 7): limits and shapes, migrations, attributes
// against the registry, nesting, then html block trust (4.8), embed providers and images from other sites (4.5),
// links (4.6) and the marks each rich text field allows. A failing step answers 422 with one detail per problem:
// the path from the request body ('doc.blocks[3].inner[1].attrs.level') and the block id, so the editor can
// outline the block.
import { issueCode } from '@folio/shared/fields';
import type { BlockRegistry, BlockDef } from '@folio/shared/registry';
import { MigrationError, formatPath, migrate, parseDocument, validateTree, walk, type DocIssue } from '@folio/shared/schema';
import type { Block, FolioDoc } from '@folio/shared/schema';
import { checkUrl, parseEmbedUrl } from '@folio/shared/util';
import { HttpError, type ErrorDetail } from '../runtime/errors.js';
import { sanitize } from '../security/sanitize.js';

export const HTML_BLOCK = 'core/html';
export const EMBED_BLOCK = 'core/embed';
export const IMAGE_BLOCK = 'core/image';

/** A warning before translation: its code and the block it is about. */
export interface DocWarning {
  code: 'html_sanitized';
  blockId: string;
}

export interface CheckDocumentInput {
  doc: unknown;
  registry: Pick<BlockRegistry, 'get' | 'canInsert'>;
  /**
   * The document html blocks are compared with by id (4.8 rule 5): the stored one, or for a new translation the
   * source. null for a new post.
   */
  previousDoc: FolioDoc | null;
  /** The saving user holds `unfiltered_html`. */
  unfilteredHtml: boolean;
  /** Prefix of every path; default 'doc'. */
  basePath?: string;
}

export interface CheckedDocument {
  doc: FolioDoc;
  warnings: DocWarning[];
}

/** A detail and the code it stands for, which picks the error code of the 422. */
interface Problem {
  detail: ErrorDetail;
  code: string;
}

/**
 * The error code of a 422 (7.2): `link_not_allowed` or `embed_provider_not_allowed` when every problem is that
 * one, else `validation_failed`.
 */
function failure(problems: readonly Problem[]): HttpError {
  const codes = new Set(problems.map((p) => p.code));
  const only = codes.size === 1 ? [...codes][0] : undefined;
  const code = only === 'link_not_allowed' || only === 'embed_provider_not_allowed' ? only : 'validation_failed';
  return new HttpError(422, code, undefined, {}, { details: problems.map((p) => p.detail) });
}

function docIssueProblem(issue: DocIssue): Problem {
  const detail: ErrorDetail = { path: issue.path, key: `server.validation.${issue.code}` };
  if (issue.vars) detail.vars = issue.vars;
  if (issue.blockId) detail.blockId = issue.blockId;
  return { detail, code: issue.code };
}

function join(base: string, rest: string): string {
  if (rest === '') return base;
  return rest.startsWith('[') ? `${base}${rest}` : `${base}.${rest}`;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Every `href` string at any depth of a value (link marks, `button.href`, `image.href`), with its path. */
function collectHrefs(value: unknown, path: string, out: Array<{ path: string; href: string }>, depth = 0): void {
  if (depth > 64) return;
  if (Array.isArray(value)) {
    value.forEach((v, i) => collectHrefs(v, `${path}[${i}]`, out, depth + 1));
    return;
  }
  if (!isPlainObject(value)) return;
  for (const [k, v] of Object.entries(value)) {
    const p = path === '' ? k : `${path}.${k}`;
    if (k === 'href' && typeof v === 'string') {
      if (v !== '') out.push({ path: p, href: v });
    } else {
      collectHrefs(v, p, out, depth + 1);
    }
  }
}

/** Marks inside a rich text value that the field does not allow, with their paths. */
function collectMarks(value: unknown, allowed: readonly string[], path: string, out: Array<{ path: string; mark: string }>, depth = 0): void {
  if (depth > 64) return;
  if (Array.isArray(value)) {
    value.forEach((v, i) => collectMarks(v, allowed, `${path}[${i}]`, out, depth + 1));
    return;
  }
  if (!isPlainObject(value)) return;
  for (const [k, v] of Object.entries(value)) {
    const p = path === '' ? k : `${path}.${k}`;
    if (k === 'marks' && Array.isArray(v)) {
      v.forEach((m, i) => {
        const type = isPlainObject(m) ? m['type'] : undefined;
        if (typeof type === 'string' && !allowed.includes(type)) out.push({ path: `${p}[${i}].type`, mark: type });
      });
    } else {
      collectMarks(v, allowed, p, out, depth + 1);
    }
  }
}

/** The html block of the same id in the previous document, if it was one. */
function previousHtmlBlocks(previous: FolioDoc | null): Map<string, Block> {
  const out = new Map<string, Block>();
  if (previous === null) return out;
  walk(previous, (b) => {
    if (b.type === HTML_BLOCK) out.set(b.id, b);
  });
  return out;
}

/**
 * Steps 2 and 3 alone (limits, shapes, ids, types), for an autosave: work in progress is kept as typed, and the
 * full pipeline runs when it is saved. Throws a 422 HttpError.
 */
export function checkDocumentShape(doc: unknown, basePath = 'doc'): FolioDoc {
  const parsed = parseDocument(doc, { basePath });
  if (!parsed.ok) throw failure(parsed.issues.map(docIssueProblem));
  return parsed.doc;
}

/**
 * Runs steps 2 to 7 of the save pipeline over a document and returns it as it will be stored: migrated, attributes
 * as their schemas parse them, html blocks trusted or sanitized, embed providers derived from their URLs. Throws a
 * 422 HttpError.
 */
export function checkDocument(input: CheckDocumentInput): CheckedDocument {
  const base = input.basePath ?? 'doc';

  // 2 and 3: limits, shapes, ids and types.
  const parsed = parseDocument(input.doc, { basePath: base });
  if (!parsed.ok) throw failure(parsed.issues.map(docIssueProblem));

  // 4: old block versions.
  let doc: FolioDoc;
  try {
    doc = structuredClone(migrate(parsed.doc, input.registry).doc);
  } catch (err) {
    if (!(err instanceof MigrationError)) throw err;
    // i18n-keys: content.validation.migration_failed
    const detail: ErrorDetail = { path: join(base, err.path ?? ''), key: 'content.validation.migration_failed', blockId: err.blockId };
    throw failure([{ detail, code: 'migration_failed' }]);
  }

  // 5: attributes of known types against their schemas (strict).
  const problems: Problem[] = [];
  const blocks: Array<{ block: Block; path: string; def: BlockDef | undefined }> = [];
  walk(doc, (block, info) => {
    const def = input.registry.get(block.type);
    const path = join(base, info.path);
    // Unknown types keep their attributes, but step 7 still runs over them: html trust and links do not depend on
    // the block being registered.
    if (def === undefined) {
      blocks.push({ block, path, def });
      return;
    }
    const result = def.attrs.safeParse(block.attrs, { reportInput: true });
    if (!result.success) {
      for (const issue of result.error.issues) {
        const detail: ErrorDetail = { path: join(`${path}.attrs`, formatPath(issue.path)), issue, blockId: block.id };
        problems.push({ detail, code: issueCode(issue).code });
      }
      return;
    }
    block.attrs = result.data;
    blocks.push({ block, path, def });
  });
  if (problems.length > 0) throw failure(problems);

  // 6: nesting.
  const nesting = validateTree(doc, input.registry, { basePath: base });
  if (nesting.length > 0) throw failure(nesting.map(docIssueProblem));

  // 7: html trust, embed providers, links and marks.
  const warnings: DocWarning[] = [];
  const previousHtml = previousHtmlBlocks(input.previousDoc);
  for (const { block, path, def } of blocks) {
    const attrs = block.attrs;
    if (block.type === HTML_BLOCK) {
      const html = typeof attrs['html'] === 'string' ? attrs['html'] : '';
      const before = previousHtml.get(block.id);
      if (before !== undefined && before.attrs['html'] === html) {
        attrs['trusted'] = before.attrs['trusted'] === true;
      } else if (input.unfilteredHtml) {
        attrs['trusted'] = true;
      } else {
        const clean = sanitize(html, 'post');
        attrs['html'] = clean;
        attrs['trusted'] = false;
        if (clean !== html) warnings.push({ code: 'html_sanitized', blockId: block.id });
      }
    }
    if (block.type === EMBED_BLOCK) {
      const url = typeof attrs['url'] === 'string' ? attrs['url'].trim() : '';
      if (url === '') {
        attrs['provider'] = null;
        attrs['embedId'] = '';
      } else {
        const info = parseEmbedUrl(url);
        if (info === null) {
          // i18n-keys: content.validation.embed_provider_not_allowed
          const detail: ErrorDetail = { path: `${path}.attrs.url`, key: 'content.validation.embed_provider_not_allowed', blockId: block.id };
          problems.push({ detail, code: 'embed_provider_not_allowed' });
        } else {
          attrs['provider'] = info.provider;
          attrs['embedId'] = info.embedId;
        }
      }
    }
    // An image comes from the media library (4.5): readers' browsers load nothing from another site, so an
    // address outside it is refused, and the editor outlines the block.
    if (block.type === IMAGE_BLOCK && typeof attrs['externalUrl'] === 'string' && attrs['externalUrl'] !== '') {
      // i18n-keys: content.validation.external_image_not_allowed
      const detail: ErrorDetail = { path: `${path}.attrs.externalUrl`, key: 'content.validation.external_image_not_allowed', blockId: block.id };
      problems.push({ detail, code: 'external_image_not_allowed' });
    }
    const hrefs: Array<{ path: string; href: string }> = [];
    collectHrefs(attrs, '', hrefs);
    for (const h of hrefs) {
      if (checkUrl(h.href) === null) {
        const detail: ErrorDetail = { path: `${path}.attrs.${h.path}`, key: 'server.validation.link_not_allowed', blockId: block.id };
        problems.push({ detail, code: 'link_not_allowed' });
      }
    }
    for (const [name, field] of Object.entries(def?.richText ?? {})) {
      if (field.marks === undefined) continue;
      const marks: Array<{ path: string; mark: string }> = [];
      collectMarks(attrs[name], field.marks, '', marks);
      for (const m of marks) {
        const detail: ErrorDetail = {
          path: join(`${path}.attrs.${name}`, m.path),
          key: 'server.validation.mark_not_allowed',
          vars: { mark: m.mark },
          blockId: block.id,
        };
        problems.push({ detail, code: 'mark_not_allowed' });
      }
    }
  }
  if (problems.length > 0) throw failure(problems);
  return { doc, warnings };
}
