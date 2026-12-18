import { createContext, useContext, type ReactNode } from 'react';
import type { Translate } from '../../app/i18n';

/** What SchemaForm hands to `renderAssist` for a field with `assist: true` (PLAN 12.15). */
export interface AssistFieldContext {
  key: string;
  value: string;
  setValue(value: string): void;
}

/** The form-wide settings every field of a SchemaForm reads. */
export interface FormContextValue {
  /** Labels, help and option labels: the plugin's or theme's domain. */
  t: Translate;
  /** Admin text around them: required, errors, buttons. */
  adminT: Translate;
  lang: string | undefined;
  loadData: Readonly<Record<string, unknown>>;
  disabled: boolean;
  idPrefix: string;
  errors: Readonly<Record<string, string>>;
  renderAssist: ((field: AssistFieldContext) => ReactNode) | undefined;
}

export const FormContext = createContext<FormContextValue | null>(null);

export function useFormContext(): FormContextValue {
  const value = useContext(FormContext);
  if (!value) throw new Error('a SchemaForm field outside SchemaForm');
  return value;
}
