import { useId, type ReactNode } from 'react';
import fieldStyles from './Field.module.css';
import { NumberInput } from './NumberInput';
import styles from './Controls.module.css';

export interface RangeControlProps {
  label: ReactNode;
  value: number | null;
  onChange(value: number | null): void;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  help?: ReactNode;
  disabled?: boolean;
  id?: string;
}

/**
 * A slider with a number field next to it, both for the same value: the slider for a quick change, the field
 * for an exact one (and for people who cannot drag; 2.5.7). The slider uses the native range input, so arrow
 * keys, Page Up and Page Down work on it.
 */
export function RangeControl({ label, value, onChange, min, max, step = 1, unit, help, disabled, id }: RangeControlProps) {
  const generated = useId();
  const base = id ?? `fo-range-${generated}`;
  const labelId = `${base}-label`;
  const helpId = help ? `${base}-help` : undefined;
  return (
    <div className={fieldStyles.field}>
      <span className={fieldStyles.label} id={labelId}>
        {label}
      </span>
      <div className={styles.range}>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value ?? min}
          disabled={disabled}
          aria-labelledby={labelId}
          aria-describedby={helpId}
          aria-valuetext={value === null ? undefined : unit ? `${value} ${unit}` : String(value)}
          onChange={(event) => onChange(Number(event.target.value))}
        />
        <NumberInput
          id={base}
          value={value}
          onChange={onChange}
          min={min}
          max={max}
          step={step}
          unit={unit}
          disabled={disabled}
          aria-labelledby={labelId}
          aria-describedby={helpId}
          className={styles.rangeNumber}
        />
      </div>
      {help ? (
        <p className={fieldStyles.help} id={helpId}>
          {help}
        </p>
      ) : null}
    </div>
  );
}
