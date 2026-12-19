import type { InputHTMLAttributes, Ref } from 'react';
import { useFieldControl } from './Field';
import styles from './Field.module.css';

export interface TextInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  /** Text-like input types only; other controls have their own components. */
  type?: 'text' | 'email' | 'password' | 'search' | 'url' | 'tel' | 'number' | 'date' | 'time' | 'datetime-local';
  /** Marks the input invalid outside a Field; inside one, the Field's error decides. */
  invalid?: boolean;
  ref?: Ref<HTMLInputElement>;
}

/**
 * A single-line text input. Inside a Field it takes the Field's id, aria-describedby, aria-invalid and required
 * state. Paste and password managers always work: no handler blocks them (13.11).
 */
export function TextInput({ type = 'text', invalid, className, id, ...rest }: TextInputProps) {
  const field = useFieldControl();
  const isInvalid = field?.invalid ?? invalid ?? false;
  const describedBy = [field?.describedBy, rest['aria-describedby']].filter(Boolean).join(' ') || undefined;
  return (
    <input
      {...rest}
      type={type}
      id={field?.id ?? id}
      required={field?.required || rest.required}
      aria-invalid={isInvalid || undefined}
      aria-describedby={describedBy}
      className={[styles.input, className].filter(Boolean).join(' ')}
    />
  );
}
