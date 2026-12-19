import { useT } from '../app/i18n';
import styles from './Misc.module.css';

export interface SpinnerProps {
  /** What is loading; default "Loading". */
  label?: string;
  size?: number;
  className?: string;
}

/**
 * A spinning circle with a text alternative. It does not announce itself: put aria-busy on the region that loads,
 * and announce the result through the live region when it matters (13.11).
 */
export function Spinner({ label, size = 20, className }: SpinnerProps) {
  const t = useT();
  return (
    <span className={[styles.spinner, className].filter(Boolean).join(' ')} role="img" aria-label={label ?? t('shell.loading')}>
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="9" fill="none" strokeWidth="3" className={styles.spinnerTrack} />
        <path d="M21 12a9 9 0 0 0-9-9" fill="none" strokeWidth="3" strokeLinecap="round" className={styles.spinnerArc} />
      </svg>
    </span>
  );
}
