// Checks a block definition against PLAN 4.4 before it is trusted: core blocks in their tests, plugin blocks when
// the extension loader registers them. Every rule here is one the save pipeline, the renderer or the editor relies
// on, so a definition that passes cannot break them in a way the type system lets through.
import type { z } from 'zod';
import { ICON_KEYS } from '../icons/index.js';
import { MARK_TYPES } from '../richtext/types.js';
import { isBlockId, isBlockType } from '../schema/ids.js';
import type { Block } from '../schema/types.js';
import { STYLE_ATTR_KEYS, type Supports } from '../schema/style.js';
import type { BlockRegistry } from './registry.js';
import { BLOCK_CATEGORIES, type BlockDef } from './types.js';

export type BlockDefIssueCode =
  | 'invalid_field'
  | 'invalid_type'
  | 'invalid_category'
  | 'invalid_icon'
  | 'invalid_version'
  | 'migration_missing'
  | 'migration_invalid'
  | 'defaults_failed'
  | 'defaults_invalid'
  | 'defaults_not_json'
  | 'attrs_not_strict'
  | 'style_attr_unsupported'
  | 'supports_invalid'
  | 'supports_mismatch'
  | 'translatable_invalid'
  | 'richtext_invalid'
  | 'container_invalid'
  | 'default_inner_invalid'
  | 'parents_invalid'
  | 'transform_invalid';

/** One problem with a definition. `detail` is English for logs and test output; `code` is stable. */
export interface BlockDefIssue {
  code: BlockDefIssueCode;
  /** Where in the definition: 'version', 'translatable[1]', 'container.defaultInner[0].attrs'. */
  path: string;
  detail: string;
}

/** A valid value of each style attribute (4.3), to see whether the schema takes the ones `supports` names. */
const STYLE_SAMPLES: Record<(typeof STYLE_ATTR_KEYS)[number], unknown> = {
  color: { text: 'accent' },
  spacing: { padding: ['m', 'm', 'm', 'm'] },
  fontSize: 'large',
  width: 'wide',
  textAlign: 'center',
  anchor: 'top',
  className: 'a b',
  hideOn: ['mobile'],
};

const PATH_RE = /^[A-Za-z_][A-Za-z0-9_]*(?:\.(?:\*|[A-Za-z_][A-Za-z0-9_]*|0|[1-9][0-9]*))*$/;
const KINDS = ['inline', 'paragraphs', 'list'];
const PROBE_KEY = 'folioUnknownAttributeProbe';

/**
 * Whether the schema accepts a value of style attribute `k` (the sample of STYLE_SAMPLES) on top of the defaults;
 * null when the schema throws.
 */
function takesStyleValue(def: BlockDef, defaults: Record<string, unknown>, k: (typeof STYLE_ATTR_KEYS)[number]): boolean | null {
  const r = safeCall(() => def.attrs.safeParse({ ...defaults, [k]: STYLE_SAMPLES[k] }));
  return r.ok ? r.value.success : null;
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v) as unknown;
  return proto === Object.prototype || proto === null;
}

/** True for values JSON keeps as they are: no undefined, functions, NaN, Infinity, class instances or cycles. */
function isJson(v: unknown, depth = 0): boolean {
  if (depth > 64) return false;
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return true;
  if (typeof v === 'number') return Number.isFinite(v);
  if (Array.isArray(v)) return v.every((x) => isJson(x, depth + 1));
  if (isPlainObject(v)) return Object.values(v).every((x) => isJson(x, depth + 1));
  return false;
}

function firstIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (issue === undefined) return 'invalid';
  const where = issue.path.map(String).join('.');
  return where === '' ? issue.message : `${where}: ${issue.message}`;
}

/** A zod schema, also one from another copy of zod (a plugin that bundles its own). */
function isSchema(v: unknown): v is z.ZodType {
  return typeof v === 'object' && v !== null && typeof (v as { safeParse?: unknown }).safeParse === 'function';
}

/** Attribute names the schema declares, when it is an object schema; else null. */
function schemaKeys(schema: unknown): Set<string> | null {
  const shape = isSchema(schema) ? (schema as { shape?: unknown }).shape : undefined;
  return isPlainObject(shape) ? new Set(Object.keys(shape)) : null;
}

function safeCall<T>(fn: () => T): { ok: true; value: T } | { ok: false; error: unknown } {
  try {
    return { ok: true, value: fn() };
  } catch (error) {
    return { ok: false, error };
  }
}

/**
 * Problems with a block definition, none when it is sound: the type, category and icon; the version and a complete
 * migration chain (one step from each version below the current one); defaults() that return fresh JSON the
 * attribute schema accepts, with no style attribute the block does not support; a strict attribute schema (an
 * unknown key fails, 4.9 step 5) that takes exactly the style attributes `supports` names; translatable paths and
 * rich text fields that name real attributes; the container rules; and, with a registry, a defaultInner() that its
 * own rules and the children's schemas accept.
 */
export function checkBlockDef(def: BlockDef, registry?: Pick<BlockRegistry, 'get'>): BlockDefIssue[] {
  const issues: BlockDefIssue[] = [];
  const add = (code: BlockDefIssueCode, path: string, detail: string): void => {
    issues.push({ code, path, detail });
  };

  if (!isBlockType(def.type)) add('invalid_type', 'type', `"${String(def.type)}" is not a block type`);
  if (typeof def.title !== 'string' || def.title === '') add('invalid_field', 'title', 'title must be an i18n key');
  if (def.description !== undefined && (typeof def.description !== 'string' || def.description === '')) {
    add('invalid_field', 'description', 'description must be an i18n key');
  }
  if (!(BLOCK_CATEGORIES as readonly string[]).includes(def.category)) {
    add('invalid_category', 'category', `"${String(def.category)}" is not one of ${BLOCK_CATEGORIES.join(', ')}`);
  }
  if (!(ICON_KEYS as readonly string[]).includes(def.icon)) add('invalid_icon', 'icon', `"${String(def.icon)}" is not an IconKey`);
  if (!Array.isArray(def.keywords) || !def.keywords.every((k) => typeof k === 'string')) {
    add('invalid_field', 'keywords', 'keywords must be strings');
  }
  if (typeof def.render !== 'function') add('invalid_field', 'render', 'render must be a function');
  if (typeof def.defaults !== 'function') add('invalid_field', 'defaults', 'defaults must be a function');
  if (!isSchema(def.attrs)) add('invalid_field', 'attrs', 'attrs must be a zod schema');

  // Version and migrations: each step moves `from` to `from + 1`, and every version below the current one has one.
  if (!Number.isInteger(def.version) || def.version < 1) {
    add('invalid_version', 'version', 'version must be an integer of at least 1');
  } else {
    const froms = new Set<number>();
    (def.migrations ?? []).forEach((m, i) => {
      if (!Number.isInteger(m.from) || m.from < 1 || m.from >= def.version || froms.has(m.from) || typeof m.migrate !== 'function') {
        add('migration_invalid', `migrations[${i}]`, `a step must move a version below ${def.version}, once`);
      }
      froms.add(m.from);
    });
    for (let v = 1; v < def.version; v++) {
      if (!froms.has(v)) add('migration_missing', 'migrations', `no step from version ${v}`);
    }
  }

  // Supports: only the style attribute names of 4.3, each `true`.
  const supports: Supports = def.supports ?? {};
  for (const [k, v] of Object.entries(supports)) {
    if (!(STYLE_ATTR_KEYS as readonly string[]).includes(k) || v !== true) {
      add('supports_invalid', `supports.${k}`, 'supports takes the style attribute names of 4.3, each set to true');
    }
  }

  // Defaults: fresh JSON the schema accepts, no unsupported style attribute, and a schema that refuses unknown keys.
  let defaults: Record<string, unknown> | null = null;
  if (typeof def.defaults === 'function' && isSchema(def.attrs)) {
    const first = safeCall(() => def.defaults());
    const second = safeCall(() => def.defaults());
    if (!first.ok) {
      add('defaults_failed', 'defaults', `defaults() threw: ${String(first.error)}`);
    } else if (!isPlainObject(first.value) || !isJson(first.value)) {
      add('defaults_not_json', 'defaults', 'defaults() must return a plain JSON object');
    } else {
      defaults = first.value;
      if (second.ok && second.value === first.value) {
        add('defaults_not_json', 'defaults', 'defaults() must return a new object on every call');
      }
      const parsed = safeCall(() => def.attrs.safeParse(first.value));
      if (!parsed.ok) {
        add('defaults_invalid', 'attrs', `the schema threw: ${String(parsed.error)}`);
      } else if (!parsed.value.success) {
        add('defaults_invalid', 'defaults', `defaults() fail the schema: ${firstIssue(parsed.value.error)}`);
      } else {
        const probe = safeCall(() => def.attrs.safeParse({ ...first.value, [PROBE_KEY]: 1 }));
        if (probe.ok && probe.value.success) {
          add('attrs_not_strict', 'attrs', 'the attribute schema accepts unknown keys');
        } else {
          // A strict schema takes exactly the style attributes `supports` names (withSupports, 4.4).
          for (const k of STYLE_ATTR_KEYS) {
            const takes = takesStyleValue(def, first.value, k);
            if (takes === null || takes === (supports[k] === true)) continue;
            const detail =
              supports[k] === true
                ? `supports.${k} is set, but the schema refuses it`
                : `the schema takes "${k}", which supports does not name`;
            add('supports_mismatch', `attrs.${k}`, detail);
          }
        }
      }
      // A block may name an attribute of its own after a style attribute it does not support, as long as its
      // schema refuses that style attribute's values (4.3): core/site-logo's `width` in pixels.
      for (const k of STYLE_ATTR_KEYS) {
        if (Object.hasOwn(first.value, k) && supports[k] !== true && takesStyleValue(def, first.value, k) !== false) {
          add('style_attr_unsupported', `defaults.${k}`, `"${k}" is a style attribute the block does not support`);
        }
      }
    }
  }

  // Attribute names the translatable paths and rich text fields may use.
  const known = schemaKeys(def.attrs) ?? new Set(Object.keys(defaults ?? {}));
  if (!Array.isArray(def.translatable)) {
    add('translatable_invalid', 'translatable', 'translatable must be a list of attribute paths');
  } else {
    def.translatable.forEach((p, i) => {
      const head = typeof p === 'string' ? (p.split('.')[0] ?? '') : '';
      if (typeof p !== 'string' || !PATH_RE.test(p) || !known.has(head)) {
        add('translatable_invalid', `translatable[${i}]`, `"${String(p)}" is not a path into the block's attributes`);
      }
    });
  }
  for (const [name, field] of Object.entries(def.richText ?? {})) {
    const marksOk = field.marks === undefined || field.marks.every((m) => (MARK_TYPES as readonly string[]).includes(m));
    if (!known.has(name) || !KINDS.includes(field.kind) || !marksOk || typeof field.placeholder !== 'string') {
      add('richtext_invalid', `richText.${name}`, 'a rich text field names an attribute, a kind, known marks and a placeholder key');
    }
  }

  // Nesting rules.
  for (const t of def.allowedParents ?? []) {
    if (t !== 'root' && !isBlockType(t)) add('parents_invalid', 'allowedParents', `"${t}" is not a block type`);
  }
  (def.transforms ?? []).forEach((tr, i) => {
    if (!isBlockType(tr.to) || typeof tr.convert !== 'function') {
      add('transform_invalid', `transforms[${i}]`, 'a transform names a block type and a convert function');
    }
  });
  const c = def.container;
  if (c !== undefined) {
    if (typeof c.orientation !== 'function' && c.orientation !== 'vertical' && c.orientation !== 'horizontal') {
      add('container_invalid', 'container.orientation', 'orientation is vertical, horizontal or a function of the attributes');
    }
    for (const key of ['allowedChildren', 'deniedChildren'] as const) {
      for (const t of c[key] ?? []) {
        if (!isBlockType(t)) add('container_invalid', `container.${key}`, `"${t}" is not a block type`);
      }
    }
    const min = c.minChildren;
    const max = c.maxChildren;
    if ((min !== undefined && (!Number.isInteger(min) || min < 0)) || (max !== undefined && (!Number.isInteger(max) || max < 1))) {
      add('container_invalid', 'container', 'minChildren and maxChildren are whole numbers');
    } else if (min !== undefined && max !== undefined && min > max) {
      add('container_invalid', 'container', 'minChildren is above maxChildren');
    }
    if (c.defaultInner !== undefined) checkDefaultInner(def, c.defaultInner, registry, add);
  }
  return issues;
}

function checkDefaultInner(
  def: BlockDef,
  defaultInner: () => Block[],
  registry: Pick<BlockRegistry, 'get'> | undefined,
  add: (code: BlockDefIssueCode, path: string, detail: string) => void,
): void {
  const made = safeCall(defaultInner);
  if (!made.ok || !Array.isArray(made.value)) {
    add('default_inner_invalid', 'container.defaultInner', 'defaultInner() must return a list of blocks');
    return;
  }
  const { minChildren, maxChildren } = def.container ?? {};
  if ((minChildren !== undefined && made.value.length < minChildren) || (maxChildren !== undefined && made.value.length > maxChildren)) {
    add('default_inner_invalid', 'container.defaultInner', 'defaultInner() gives fewer or more children than the container allows');
  }
  const seen = new Set<string>();
  made.value.forEach((b, i) => {
    const path = `container.defaultInner[${i}]`;
    if (!isPlainObject(b) || !isBlockId(b.id) || !isBlockType(b.type) || !isPlainObject(b.attrs) || seen.has(b.id)) {
      add('default_inner_invalid', path, 'each child needs a fresh unique id, a type and attributes');
      return;
    }
    seen.add(b.id);
    if (registry === undefined) return;
    const child = registry.get(b.type);
    if (child === undefined) {
      add('default_inner_invalid', path, `"${b.type}" is not registered`);
      return;
    }
    // canInsert with this definition as the parent, so a definition can be checked before it is registered.
    const c = def.container;
    const allowed =
      (child.allowedParents === undefined || child.allowedParents.includes(def.type)) &&
      (c?.allowedChildren === undefined || c.allowedChildren.includes(b.type)) &&
      !(c?.deniedChildren ?? []).includes(b.type);
    if (!allowed) add('default_inner_invalid', path, `"${b.type}" may not go into ${def.type}`);
    const parsed = safeCall(() => child.attrs.safeParse(b.attrs));
    if (!parsed.ok || !parsed.value.success) {
      add('default_inner_invalid', `${path}.attrs`, `the attributes fail the schema of ${b.type}`);
    }
  });
  const again = safeCall(defaultInner);
  if (again.ok && Array.isArray(again.value) && again.value.some((b) => isPlainObject(b) && seen.has(b.id as string))) {
    add('default_inner_invalid', 'container.defaultInner', 'defaultInner() must make new ids on every call');
  }
}
