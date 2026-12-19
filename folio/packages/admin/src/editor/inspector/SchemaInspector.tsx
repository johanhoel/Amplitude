// SchemaInspector (PLAN 12.6, 9.5): a block's attributes as a SchemaForm over a FieldSchema record. Plugin blocks
// get theirs from `def.fields`; the core blocks without an edit module Inspector get one from core/fields.ts.
// Each change is one updateAttrs; typing in a text field coalesces into one undo step per field.
import type { FieldSchema } from '@folio/shared/fields';
import { useCallback, useMemo } from 'react';
import type { Translate } from '../../app/i18n';
import { SchemaForm } from '../../ui';
import { useEditor } from '../store/context';
import { useBlock } from '../store/selectors';

/** Converts one attribute between the block and the form (a level stored as a number, shown in a select). */
export interface FieldCodec {
  toForm(value: unknown): unknown;
  fromForm(value: unknown): unknown;
}

/** A select of numbers: the form holds strings, the block numbers. */
export const NUMBER_CODEC: FieldCodec = {
  toForm: (value) => (typeof value === 'number' ? String(value) : value),
  fromForm: (value) => (typeof value === 'string' && value !== '' && Number.isFinite(Number(value)) ? Number(value) : value),
};

/**
 * Adds to a change the attributes outside the form that must change with it; gets the patch and the block's
 * attributes before the change, and returns the patch to apply.
 */
export type PatchAdjust = (patch: Readonly<Record<string, unknown>>, current: Readonly<Record<string, unknown>>) => Record<string, unknown>;

/** Field types whose edits are typing, so a burst of changes is one undo step. */
const TYPED = new Set(['text', 'textarea', 'url', 'email', 'phone', 'number', 'integer', 'code', 'richtext']);

export interface SchemaInspectorProps {
  blockId: string;
  fields: Readonly<Record<string, FieldSchema>>;
  codecs?: Readonly<Record<string, FieldCodec>>;
  adjust?: PatchAdjust;
  /** The block type's defaults, shown for attributes the stored block leaves out. */
  defaults?: Readonly<Record<string, unknown>>;
  /** Translates labels: a plugin block's domain. Default the admin t(). */
  t?: Translate;
  /** The content language, for translatable fields. */
  lang?: string;
}

/** The form id prefix of a block's inspector; a field's control id is `<prefix>-<name>`. */
export function inspectorIdPrefix(blockId: string): string {
  return `fo-inspector-${blockId}`;
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  return JSON.stringify(a) === JSON.stringify(b);
}

const NO_DEFAULTS: Readonly<Record<string, unknown>> = {};
const NO_CODECS: Readonly<Record<string, FieldCodec>> = {};

export function SchemaInspector({ blockId, fields, codecs = NO_CODECS, adjust, defaults = NO_DEFAULTS, t, lang }: SchemaInspectorProps) {
  const editor = useEditor();
  const block = useBlock(blockId);
  const attrs = block?.attrs;

  const values = useMemo(() => {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(fields)) {
      const raw = attrs?.[key] ?? defaults[key];
      const codec = codecs[key];
      out[key] = codec === undefined ? raw : codec.toForm(raw);
    }
    return out;
  }, [attrs, fields, codecs, defaults]);

  const onChange = useCallback(
    (next: Record<string, unknown>) => {
      const current = editor.doc.getState().byId[blockId]?.attrs;
      if (current === undefined) return;
      const changed: Record<string, unknown> = {};
      for (const key of Object.keys(fields)) {
        const codec = codecs[key];
        const value = codec === undefined ? next[key] : codec.fromForm(next[key]);
        if (!same(value, current[key] ?? defaults[key])) changed[key] = value;
      }
      const keys = Object.keys(changed);
      if (keys.length === 0) return;
      const only = keys.length === 1 ? (keys[0] as string) : null;
      const coalesce = only !== null && TYPED.has(fields[only]?.type ?? '') ? `field:${blockId}:${only}` : undefined;
      const patch = adjust === undefined ? changed : adjust(changed, current);
      editor.actions.updateAttrs(blockId, patch, coalesce === undefined ? {} : { coalesce });
    },
    [editor, blockId, fields, codecs, adjust, defaults],
  );

  if (block === undefined) return null;
  return (
    <SchemaForm
      fields={fields}
      values={values}
      onChange={onChange}
      idPrefix={inspectorIdPrefix(blockId)}
      {...(t !== undefined ? { t } : {})}
      {...(lang !== undefined ? { lang } : {})}
    />
  );
}
