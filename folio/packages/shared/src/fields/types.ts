// The field schema language (PLAN 9.5): plugin and theme settings, plugin block attributes, meta fields, document
// panels, resource fields, admin forms, action inputs and auth challenge fields.
import type { Role } from '../caps/table.js';
import type { MarkType } from '../richtext/types.js';

export interface FieldBase {
  /** i18n key; a value starting with '=' is literal text ('=Client name'), for labels people type in the admin. */
  label: string;
  /** i18n key (same '=' rule). */
  help?: string;
  required?: boolean;
  default?: unknown;
  /** Per-language value (settings, meta, block attrs). */
  translatable?: boolean;
  showIf?: ShowIf;
  width?: 'full' | 'half' | 'third';
  readOnly?: boolean;
  /** Meta fields: exposed in PostView.meta and the REST view context. */
  public?: boolean;
  /** text, textarea and richtext only: show the Assist menu (context 'field', 12.15). */
  assist?: boolean;
}

/** Shows a field only when another field of the same form matches. */
export interface ShowIf {
  field: string;
  equals?: unknown;
  in?: unknown[];
  notEmpty?: true;
}

export type Option = { value: string; label: string };

export const OPTION_SOURCES = [
  'postTypes',
  'taxonomies',
  'roles',
  'languages',
  'menus',
  'menuLocations',
  'pages',
  'layouts',
  'icons',
  'socialServices',
] as const;

/** Lists loaded at render time; `route` is a plugin GET route that returns Option[]. */
export type OptionSource = (typeof OPTION_SOURCES)[number] | { route: string };

export const TEXT_FORMATS = ['slug', 'css-class', 'path', 'host', 'ip-or-cidr', 'regex'] as const;
export type TextFormat = (typeof TEXT_FORMATS)[number];

export type FieldSchema = FieldBase &
  (
    | {
        type: 'text';
        minLength?: number;
        maxLength?: number;
        pattern?: string;
        placeholder?: string;
        format?: TextFormat;
      }
    /** lines: the value is string[]. */
    | { type: 'textarea'; rows?: number; maxLength?: number; lines?: boolean }
    /** Stored as JSON (4.2). */
    | { type: 'richtext'; kind: 'inline' | 'paragraphs'; marks?: MarkType[] }
    | { type: 'code'; language: 'html' | 'css' | 'js' | 'json' | 'text'; requiresCap?: 'unfiltered_html' }
    | { type: 'number' | 'integer'; min?: number; max?: number; step?: number; unit?: string }
    | { type: 'boolean'; display?: 'toggle' | 'checkbox' }
    | { type: 'select'; options: Option[] | OptionSource; multiple?: boolean }
    | { type: 'radio' | 'checkboxes'; options: Option[] | OptionSource }
    | { type: 'email' | 'phone' }
    /** internal: folio: links. */
    | { type: 'url'; allowRelative?: boolean; allowInternal?: boolean }
    /** ISO strings; datetime in ms. */
    | { type: 'date' | 'datetime' | 'time' }
    /** ColorRef. */
    | { type: 'color'; palette?: boolean }
    /** Media ids. */
    | { type: 'media'; accept?: ('image' | 'video' | 'audio' | 'document')[]; multiple?: boolean }
    /** Translation groups. */
    | { type: 'post'; postTypes?: string[]; multiple?: boolean }
    /** Term ids. */
    | { type: 'term'; taxonomy: string; multiple?: boolean }
    | { type: 'user'; roles?: Role[] }
    /** IconKey. */
    | { type: 'icon' }
    /** Write-only. */
    | { type: 'secret' }
    /** Value: object[]. */
    | {
        type: 'repeater';
        fields: Record<string, FieldSchema>;
        minItems?: number;
        maxItems?: number;
        itemLabel?: string;
        sortable?: boolean;
      }
    /** Value: string[][] or Inline[][]. */
    | { type: 'grid'; maxRows?: number; maxCols?: number; headerRow?: boolean; cell: 'text' | 'inline' }
    /** Value: object. */
    | { type: 'group'; fields: Record<string, FieldSchema> }
    /** Display only, from load data. */
    | { type: 'static'; format: 'text' | 'image' | 'code' | 'link' }
    /** Action and form fields only. */
    | { type: 'file'; accept?: string[]; maxMb: number }
    | { type: 'hidden' }
  );

/** Array form for APIs that take a list (TextActionDef.fields, D69). */
export type FieldDef = FieldSchema & { name: string };

export type FieldType = FieldSchema['type'];

export const FIELD_TYPES = [
  'text',
  'textarea',
  'richtext',
  'code',
  'number',
  'integer',
  'boolean',
  'select',
  'radio',
  'checkboxes',
  'email',
  'phone',
  'url',
  'date',
  'datetime',
  'time',
  'color',
  'media',
  'post',
  'term',
  'user',
  'icon',
  'secret',
  'repeater',
  'grid',
  'group',
  'static',
  'file',
  'hidden',
] as const satisfies readonly FieldType[];

/** A `file` field's value as the handler receives it (9.5, 9.6 UploadedFile). */
export interface UploadedFile {
  path: string;
  originalName: string;
  size: number;
  mime: string;
}

/** Limits of 9.5. */
export const FIELD_LIMITS = {
  /** Repeaters nest up to two levels. */
  repeaterDepth: 2,
  gridRows: 500,
  gridCols: 30,
  /** Each value from an OptionSource, which is only checked for shape. */
  optionValueLength: 200,
  /** `file` fields: maxMb is at most this. */
  fileMb: 4096,
} as const;
