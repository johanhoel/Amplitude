import { useEffect, useRef } from 'react';
import { useT } from '../app/i18n';
import { Notice } from './Notice';
import styles from './Notice.module.css';

export interface FormError {
  /** The id of the control with the error (the Field id). */
  fieldId: string;
  message: string;
}

export interface ErrorSummaryProps {
  errors: readonly FormError[];
  /** Changes each time the form is submitted, so focus moves to the summary again. */
  submitCount: number;
}

/**
 * The list of form errors shown at the top of a form after a submit (PLAN 13.11). It takes focus when it
 * appears, and each entry is a link that moves focus to its field.
 */
export function ErrorSummary({ errors, submitCount }: ErrorSummaryProps) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const shown = errors.length > 0;

  useEffect(() => {
    if (shown) ref.current?.focus();
  }, [shown, submitCount]);

  if (!shown) return null;
  return (
    <Notice level="error" ref={ref} tabIndex={-1} title={t('shell.form.error_summary', { count: errors.length })}>
      <ul className={styles.list}>
        {errors.map((error) => (
          <li key={error.fieldId}>
            <a
              href={`#${error.fieldId}`}
              onClick={(event) => {
                event.preventDefault();
                document.getElementById(error.fieldId)?.focus();
              }}
            >
              {error.message}
            </a>
          </li>
        ))}
      </ul>
    </Notice>
  );
}
