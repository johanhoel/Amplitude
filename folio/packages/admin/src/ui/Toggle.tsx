import type { InputHTMLAttributes, ReactNode, Ref } from 'react';
import styles from './Controls.module.css';

export interface ToggleProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'role' | 'onChange'> {
  label: ReactNode;
  checked: boolean;
  onChange(checked: boolean): void;
  ref?: Ref<HTMLInputElement>;
}

/**
 * An on/off switch: a checkbox with role switch, so screen readers say "on" and "off". The whole row is the target;
 * the track has a 3:1 outline in both schemes, and the state shows as position and fill, not colour alone (13.11).
 */
export function Toggle({ label, checked, onChange, className, ...rest }: ToggleProps) {
  return (
    <label className={[styles.toggle, className].filter(Boolean).join(' ')}>
      <input
        {...rest}
        type="checkbox"
        role="switch"
        className={styles.toggleInput}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className={styles.track} aria-hidden="true">
        <span className={styles.thumb} />
      </span>
      <span>{label}</span>
    </label>
  );
}
