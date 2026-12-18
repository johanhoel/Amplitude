import type { Ref, SelectHTMLAttributes } from 'react';
import { useControlAttrs } from './control';
import styles from './Field.module.css';

export interface SelectOption {
  value: string;
  /** Translated text. */
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'multiple' | 'children'> {
  options: readonly SelectOption[];
  /** A first option with the value '' ("Choose..."); left out when not given. */
  placeholder?: string;
  invalid?: boolean;
  ref?: Ref<HTMLSelectElement>;
}

/** A native select, one value. A choice of several values is a CheckboxGroup (easier to use than select multiple). */
export function Select({ options, placeholder, invalid, className, id, required, ...rest }: SelectProps) {
  const attrs = useControlAttrs({ id, invalid, required, 'aria-describedby': rest['aria-describedby'] });
  return (
    <select {...rest} {...attrs} className={[styles.input, className].filter(Boolean).join(' ')}>
      {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
      {options.map((option) => (
        <option key={option.value} value={option.value} disabled={option.disabled}>
          {option.label}
        </option>
      ))}
    </select>
  );
}
