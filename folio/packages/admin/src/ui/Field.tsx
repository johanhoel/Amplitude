import { createContext, useContext, useId, type ReactNode } from 'react';
import { useT } from '../app/i18n';
import styles from './Field.module.css';

/** What a control inside a Field needs to be linked to its label, help and error (PLAN 13.11). */
export interface FieldControl {
  id: string;
  /** Ids of the help and error texts, for aria-describedby; undefined when there are none. */
  describedBy: string | undefined;
  invalid: boolean;
  required: boolean;
}

const FieldContext = createContext<FieldControl | null>(null);

/** The control context of the enclosing Field, or null outside one. */
export function useFieldControl(): FieldControl | null {
  return useContext(FieldContext);
}

export interface FieldProps {
  label: ReactNode;
  help?: ReactNode;
  /** The error text; the control gets aria-invalid and the text through aria-describedby. */
  error?: string | null;
  required?: boolean;
  /** The control's id; default a generated one. An ErrorSummary links to it. */
  id?: string;
  className?: string;
  children: ReactNode;
}

/**
 * A label, one control, a help text and an error text. The control (TextInput, or any control that calls
 * useFieldControl) takes the id and aria-describedby from here.
 */
export function Field({ label, help, error, required = false, id, className, children }: FieldProps) {
  const t = useT();
  const generated = useId();
  const controlId = id ?? `fo-field-${generated}`;
  const helpId = help ? `${controlId}-help` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;
  const describedBy = [errorId, helpId].filter(Boolean).join(' ') || undefined;
  const control: FieldControl = { id: controlId, describedBy, invalid: Boolean(error), required };
  return (
    <div className={[styles.field, className].filter(Boolean).join(' ')}>
      <label className={styles.label} htmlFor={controlId}>
        {label}
        {required ? (
          <>
            {' '}
            <span className={styles.required}>
              <span aria-hidden="true">*</span>
              <span className="fo-visually-hidden">{t('shell.field.required')}</span>
            </span>
          </>
        ) : null}
      </label>
      <FieldContext value={control}>{children}</FieldContext>
      {error ? (
        <p className={styles.error} id={errorId}>
          {error}
        </p>
      ) : null}
      {help ? (
        <p className={styles.help} id={helpId}>
          {help}
        </p>
      ) : null}
    </div>
  );
}

export interface FieldSetProps {
  legend: ReactNode;
  help?: ReactNode;
  error?: string | null;
  required?: boolean;
  /** Base for the help and error ids; default a generated one. */
  id?: string;
  /** 'radiogroup' for a set of radio buttons, so `required` can be said with aria-required. */
  role?: 'group' | 'radiogroup';
  className?: string;
  children: ReactNode;
}

/**
 * A fieldset with a legend, help and error text, for controls that come in groups (radio buttons, checkboxes,
 * colour swatches, repeaters). The help and error are linked to the group with aria-describedby (13.11).
 */
export function FieldSet({ legend, help, error, required = false, id, role, className, children }: FieldSetProps) {
  const t = useT();
  const generated = useId();
  const base = id ?? `fo-fieldset-${generated}`;
  const helpId = help ? `${base}-help` : undefined;
  const errorId = error ? `${base}-error` : undefined;
  const describedBy = [errorId, helpId].filter(Boolean).join(' ') || undefined;
  return (
    <fieldset
      className={[styles.fieldset, className].filter(Boolean).join(' ')}
      role={role}
      aria-required={role === 'radiogroup' && required ? true : undefined}
      aria-invalid={role === 'radiogroup' && error ? true : undefined}
      aria-describedby={describedBy}
    >
      <legend className={styles.label}>
        {legend}
        {required ? (
          <>
            {' '}
            <span className={styles.required}>
              <span aria-hidden="true">*</span>
              <span className="fo-visually-hidden">{t('shell.field.required')}</span>
            </span>
          </>
        ) : null}
      </legend>
      {error ? (
        <p className={styles.error} id={errorId}>
          {error}
        </p>
      ) : null}
      {children}
      {help ? (
        <p className={styles.help} id={helpId}>
          {help}
        </p>
      ) : null}
    </fieldset>
  );
}
