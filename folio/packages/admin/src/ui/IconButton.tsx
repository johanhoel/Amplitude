import type { ButtonHTMLAttributes, ComponentType, Ref } from 'react';
import styles from './Button.module.css';

/** The props an icon component takes; Lucide icons fit. */
export interface IconComponentProps {
  size?: number | string;
  'aria-hidden'?: boolean | 'true' | 'false';
  focusable?: boolean | 'true' | 'false';
}

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** What the button does, read by screen readers and shown as a tooltip. Required: the button has no text. */
  label: string;
  icon: ComponentType<IconComponentProps>;
  /** Icon size in px; the button stays at least 24x24 (13.11). Default 18. */
  iconSize?: number;
  ref?: Ref<HTMLButtonElement>;
}

/** A button that shows only an icon. Its target is at least 24x24 CSS px (WCAG 2.5.8). */
export function IconButton({ label, icon: Icon, iconSize = 18, type = 'button', className, ...rest }: IconButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      aria-label={label}
      title={rest.title ?? label}
      className={[styles.button, styles.icon, className].filter(Boolean).join(' ')}
    >
      <Icon size={iconSize} aria-hidden="true" focusable="false" />
    </button>
  );
}
