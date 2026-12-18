import type { FieldDef, FieldSchema } from '@folio/shared/fields';
import type { ReactNode } from 'react';
import type { Translate } from '../app/i18n';

/** What SchemaForm hands to `renderAssist` for a field with `assist: true` (PLAN 12.15). */
export interface AssistFieldContext {
  key: string;
  value: string;
  setValue(value: string): void;
}

export interface SchemaFormProps {
  /** The fields by key, in display order (PLAN 9.5), or the array form (FieldDef[], D69). */
  fields: Readonly<Record<string, FieldSchema>> | readonly FieldDef[];
  values: Readonly<Record<string, unknown>>;
  onChange(values: Record<string, unknown>): void;
  /**
   * Error texts by field path ('title', 'items.0.url'): from zodIssueMessage before a submit, from the 422
   * details after one. Each is linked to its control with aria-describedby (13.11).
   */
  errors?: Readonly<Record<string, string>>;
  /** Groups of field keys with a title key (a plugin's settingsSections, ResourceDef.form.sections). */
  sections?: readonly { title: string; fields: readonly string[] }[];
  /** Translates labels, help and option labels: the plugin's or theme's domain. Default the admin t(). */
  t?: Translate;
  /** The content language of translatable fields. */
  lang?: string;
  /** Static fields read their value from here (PLAN 9.5 `static`). Default `values`. */
  loadData?: Readonly<Record<string, unknown>>;
  disabled?: boolean;
  /** Prefix of the control ids, so two forms on a screen do not clash. */
  idPrefix?: string;
  /** The Assist menu for fields with `assist: true` (text, textarea, richtext); the editor provides it (12.15). */
  renderAssist?(field: AssistFieldContext): ReactNode;
}

/** Renders every FieldSchema type (PLAN 9.5, 13.1). W8 builds it in P1. */
export function SchemaForm(_props: SchemaFormProps): ReactNode {
  throw new Error('SchemaForm: not implemented until P1');
}
