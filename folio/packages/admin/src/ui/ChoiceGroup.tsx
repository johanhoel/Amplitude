import { useId, type ReactNode } from 'react';
import { FieldSet } from './Field';
import fieldStyles from './Field.module.css';
import styles from './Controls.module.css';

export interface ChoiceOption {
  value: string;
  /** Translated text. */
  label: string;
  disabled?: boolean;
}

interface GroupBase {
  legend: ReactNode;
  options: readonly ChoiceOption[];
  help?: ReactNode;
  error?: string | null;
  required?: boolean;
  disabled?: boolean;
  /** The id of the first input (an ErrorSummary link moves focus there). */
  id?: string;
  /** Lays the options out in a row. */
  inline?: boolean;
  className?: string;
}

export interface RadioGroupProps extends GroupBase {
  value: string;
  onChange(value: string): void;
  name?: string;
}

export interface CheckboxGroupProps extends GroupBase {
  value: readonly string[];
  onChange(value: string[]): void;
}

function optionId(base: string, index: number, first: string | undefined): string {
  return index === 0 && first ? first : `${base}-${index}`;
}

/** Radio buttons in a fieldset with a legend; arrow keys move between them (native radios). */
export function RadioGroup({ legend, options, help, error, required, disabled, id, inline, className, value, onChange, name }: RadioGroupProps) {
  const base = `fo-radio-${useId()}`;
  const errorId = error ? `${base}-group-error` : undefined;
  return (
    <FieldSet legend={legend} help={help} error={error} required={required} id={`${base}-group`} role="radiogroup" className={className}>
      <div className={inline ? styles.choicesInline : styles.choices}>
        {options.map((option, index) => (
          <label key={option.value} className={fieldStyles.check}>
            <input
              type="radio"
              id={optionId(base, index, id)}
              name={name ?? base}
              value={option.value}
              checked={value === option.value}
              disabled={disabled || option.disabled}
              aria-describedby={index === 0 ? errorId : undefined}
              onChange={() => onChange(option.value)}
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </FieldSet>
  );
}

/** Checkboxes for a choice of several values, in a fieldset with a legend. */
export function CheckboxGroup({ legend, options, help, error, required, disabled, id, inline, className, value, onChange }: CheckboxGroupProps) {
  const base = `fo-checks-${useId()}`;
  return (
    <FieldSet legend={legend} help={help} error={error} required={required} id={`${base}-group`} className={className}>
      <div className={[inline ? styles.choicesInline : styles.choices, options.length > 12 ? styles.choicesScroll : ''].filter(Boolean).join(' ')}>
        {options.map((option, index) => (
          <label key={option.value} className={fieldStyles.check}>
            <input
              type="checkbox"
              id={optionId(base, index, id)}
              value={option.value}
              checked={value.includes(option.value)}
              disabled={disabled || option.disabled}
              aria-invalid={error ? true : undefined}
              onChange={(event) =>
                onChange(
                  event.target.checked
                    ? [
                        ...options.map((o) => o.value).filter((v) => v === option.value || value.includes(v)),
                        // Values the options do not list (yet) are kept.
                        ...value.filter((v) => !options.some((o) => o.value === v)),
                      ]
                    : value.filter((v) => v !== option.value),
                )
              }
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </FieldSet>
  );
}
