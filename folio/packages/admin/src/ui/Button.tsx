import type { ButtonHTMLAttributes, Ref } from 'react';
import styles from './Button.module.css';

export type ButtonVariant = 'primary' | 'secondary' | 'tertiary' | 'danger';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Default 'secondary'. */
  variant?: ButtonVariant;
  /** 'small' is 24 px high, the smallest target 13.11 allows. */
  size?: 'normal' | 'small';
  /** While true the button says it is busy and ignores clicks, but keeps its focus. */
  busy?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

/** A button. `type` defaults to "button", so a button inside a form never submits it by accident. */
export function Button({
  variant = 'secondary',
  size = 'normal',
  busy = false,
  type = 'button',
  className,
  onClick,
  children,
  ...rest
}: ButtonProps) {
  const classes = [styles.button, variant !== 'secondary' ? styles[variant] : '', size === 'small' ? styles.small : '', className]
    .filter(Boolean)
    .join(' ');
  return (
    <button
      {...rest}
      type={type}
      className={classes}
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      onClick={(event) => {
        if (busy) {
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
    >
      {children}
    </button>
  );
}
