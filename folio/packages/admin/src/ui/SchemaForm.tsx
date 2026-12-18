import { fieldEntries, labelText, type FieldDef, type FieldSchema } from '@folio/shared/fields';
import { useId, useMemo, type ReactNode } from 'react';
import { useT, type Translate } from '../app/i18n';
import { ErrorSummary } from './ErrorSummary';
import { FormContext, type AssistFieldContext, type FormContextValue } from './schema-form/context';
import { FieldList } from './schema-form/SchemaField';
import styles from './schema-form/SchemaForm.module.css';
import { formErrorsOf } from './schema-form/validate';

export type { AssistFieldContext } from './schema-form/context';
export { FieldServicesProvider, useFieldServices } from './schema-form/services';
export type { FieldServices, MediaPickerProps } from './schema-form/services';
export { MediaLibraryDialog } from './schema-form/MediaField';
export { fieldAtPath, formErrorsOf, schemaFieldId, validateFields, valuesForValidation } from './schema-form/validate';

const EMPTY: Readonly<Record<string, string>> = {};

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
  /**
   * The number of submits so far. Above 0, `errors` also show as the error summary at the top of the form
   * (13.11), which takes focus after each submit. Leave it out when the screen shows its own summary.
   */
  submitCount?: number;
}

/**
 * Renders every FieldSchema type of PLAN 9.5 (13.1): labels, help and errors linked to their controls, `showIf`,
 * widths, sections, and the error summary after a submit. The screen keeps the values and checks them with
 * validateFields (fieldsToZod) before it saves; the server's 422 details go into `errors` the same way. Give the
 * screen's <form> noValidate: required controls carry `required`, and the browser's own bubbles would stop the
 * submit before the error summary can show.
 */
export function SchemaForm({
  fields,
  values,
  onChange,
  errors = EMPTY,
  sections,
  t,
  lang,
  loadData,
  disabled = false,
  idPrefix = 'fo-sf',
  renderAssist,
  submitCount = 0,
}: SchemaFormProps) {
  const adminT = useT();
  const labelT = t ?? adminT;
  const sectionBase = `fo-sf-section-${useId()}`;
  const context = useMemo<FormContextValue>(
    () => ({ t: labelT, adminT, lang, loadData: loadData ?? values, disabled, idPrefix, errors, renderAssist }),
    [labelT, adminT, lang, loadData, values, disabled, idPrefix, errors, renderAssist],
  );
  const summary = submitCount > 0 ? formErrorsOf(fields, errors, adminT, { idPrefix, labelT }) : [];

  const grouped = new Set((sections ?? []).flatMap((s) => s.fields));
  const loose = fieldEntries(fields)
    .map(([name]) => name)
    .filter((name) => !grouped.has(name));

  return (
    <FormContext value={context}>
      <div className={styles.form}>
        {submitCount > 0 ? <ErrorSummary errors={summary} submitCount={submitCount} /> : null}
        {sections && sections.length > 0 ? (
          <>
            {loose.length > 0 ? (
              <FieldList fields={fields} values={values} onChange={onChange} pathPrefix="" depth={0} only={loose} />
            ) : null}
            {sections.map((section, index) => {
              const headingId = `${sectionBase}-${index}`;
              return (
                <section key={section.title} className={styles.section} aria-labelledby={headingId}>
                  <h2 id={headingId} className={styles.sectionTitle}>
                    {labelText(section.title, labelT)}
                  </h2>
                  <FieldList fields={fields} values={values} onChange={onChange} pathPrefix="" depth={0} only={section.fields} />
                </section>
              );
            })}
          </>
        ) : (
          <FieldList fields={fields} values={values} onChange={onChange} pathPrefix="" depth={0} />
        )}
      </div>
    </FormContext>
  );
}
