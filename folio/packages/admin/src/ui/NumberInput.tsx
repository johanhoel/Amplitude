import { useId, useState, type InputHTMLAttributes, type Ref } from 'react';
import { useControlAttrs } from './control';
import fieldStyles from './Field.module.css';
import styles from './Controls.module.css';

export interface NumberInputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange' | 'min' | 'max' | 'step'> {
  /** null while empty. */
  value: number | null;
  onChange(value: number | null): void;
  min?: number;
  max?: number;
  step?: number;
  /** Whole numbers only. */
  integer?: boolean;
  /** Shown after the input ('px', 'MB', 'days') and read with it. */
  unit?: string;
  invalid?: boolean;
  ref?: Ref<HTMLInputElement>;
}

function parse(text: string, integer: boolean): number | null {
  const trimmed = text.trim().replace(',', '.');
  if (trimmed === '') return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return null;
  return integer ? Math.trunc(n) : n;
}

/**
 * A number field with an optional unit. The text you type stays as typed ("1." or "-") until it is a number, so
 * typing is never undone under the caret; the value is null while the field is empty.
 */
export function NumberInput({
  value,
  onChange,
  min,
  max,
  step,
  integer = false,
  unit,
  invalid,
  className,
  id,
  required,
  ...rest
}: NumberInputProps) {
  const unitId = `fo-unit-${useId()}`;
  const attrs = useControlAttrs({
    id,
    invalid,
    required,
    'aria-describedby': [unit ? unitId : undefined, rest['aria-describedby']].filter(Boolean).join(' ') || undefined,
  });
  const [text, setText] = useState(value === null ? '' : String(value));
  const [shown, setShown] = useState(value);
  if (value !== shown) {
    // The value changed from outside (a reset, undo): show it, unless the text already means it.
    setShown(value);
    if (parse(text, integer) !== value) setText(value === null ? '' : String(value));
  }
  return (
    <span className={[styles.number, className].filter(Boolean).join(' ')}>
      <input
        {...rest}
        {...attrs}
        type="text"
        // Text, not type=number: the browser would clear "1." and other half-typed numbers. The form's schema
        // checks min and max; the arrow keys step within them.
        inputMode={integer ? 'numeric' : 'decimal'}
        className={fieldStyles.input}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          const next = parse(event.target.value, integer);
          setShown(next);
          onChange(next);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
          event.preventDefault();
          const by = (step ?? 1) * (event.key === 'ArrowUp' ? 1 : -1) * (event.shiftKey ? 10 : 1);
          let next = (value ?? 0) + by;
          if (min !== undefined) next = Math.max(min, next);
          if (max !== undefined) next = Math.min(max, next);
          next = Number(next.toFixed(6));
          setText(String(next));
          setShown(next);
          onChange(next);
        }}
      />
      {unit ? (
        <span className={styles.unit} id={unitId}>
          {unit}
        </span>
      ) : null}
    </span>
  );
}
