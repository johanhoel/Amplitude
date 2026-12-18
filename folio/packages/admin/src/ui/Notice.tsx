import { CircleCheck, CircleExclamationPoint, Info, TriangleExclamationPoint, X } from 'lucide-react';
import type { ReactNode, Ref } from 'react';
import { useT } from '../app/i18n';
import { IconButton } from './IconButton';
import styles from './Notice.module.css';

export type NoticeLevel = 'info' | 'success' | 'warning' | 'error';

const icons = {
  info: Info,
  success: CircleCheck,
  warning: TriangleExclamationPoint,
  error: CircleExclamationPoint,
} as const;

export interface NoticeProps {
  level?: NoticeLevel;
  title?: ReactNode;
  children?: ReactNode;
  /** Shows a close button (24x24) that calls this. */
  onDismiss?: () => void;
  /** -1 lets code move focus to the notice (an error summary does). */
  tabIndex?: number;
  id?: string;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}

/**
 * A message box. The level shows as an icon with a hidden label and a coloured edge, so colour is never the only
 * cue (13.11). A Notice does not announce itself: use the live region (useAnnounce) for that.
 */
export function Notice({ level = 'info', title, children, onDismiss, tabIndex, id, className, ref }: NoticeProps) {
  const t = useT();
  const Icon = icons[level];
  // i18n-keys: shell.notice.info shell.notice.success shell.notice.warning shell.notice.error
  const levelLabel = t(`shell.notice.${level}`);
  return (
    <div
      ref={ref}
      id={id}
      tabIndex={tabIndex}
      className={[styles.notice, styles[level], className].filter(Boolean).join(' ')}
    >
      <Icon className={styles.icon} size={20} aria-hidden="true" focusable="false" />
      <div className={styles.body}>
        <span className="fo-visually-hidden">{levelLabel}: </span>
        {title ? <h2 className={styles.title}>{title}</h2> : null}
        {children}
      </div>
      {onDismiss ? <IconButton icon={X} label={t('shell.notice.dismiss')} onClick={onDismiss} /> : null}
    </div>
  );
}
