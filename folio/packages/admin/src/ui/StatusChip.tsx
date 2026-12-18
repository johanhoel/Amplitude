import type { ReactNode } from 'react';
import styles from './Misc.module.css';

export type StatusTone = 'neutral' | 'info' | 'success' | 'warning' | 'error';

export interface StatusChipProps {
  /** Translated text: the status is always said in words, never by colour alone (13.11). */
  children: ReactNode;
  tone?: StatusTone;
  className?: string;
}

/** A short status label ("Draft", "Invited", "Active"). */
export function StatusChip({ children, tone = 'neutral', className }: StatusChipProps) {
  return <span className={[styles.chip, styles[`chip-${tone}`], className].filter(Boolean).join(' ')}>{children}</span>;
}
