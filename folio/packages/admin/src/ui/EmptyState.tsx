import type { ComponentType, ReactNode } from 'react';
import type { IconComponentProps } from './IconButton';
import styles from './Misc.module.css';

export interface EmptyStateProps {
  /** One line: "No pages yet". */
  title: ReactNode;
  /** What to do about it. */
  children?: ReactNode;
  icon?: ComponentType<IconComponentProps>;
  /** A button or link ("Add new page"). */
  action?: ReactNode;
  /** Default 2; 3 inside a section that has its own h2. */
  headingLevel?: 2 | 3;
  className?: string;
}

/** What a list or screen shows when it has nothing yet: a title, a sentence and the action that fills it. */
export function EmptyState({ title, children, icon: Icon, action, headingLevel = 2, className }: EmptyStateProps) {
  const Heading = headingLevel === 3 ? 'h3' : 'h2';
  return (
    <div className={[styles.empty, className].filter(Boolean).join(' ')}>
      {Icon ? (
        <span className={styles.emptyIcon}>
          <Icon size={32} aria-hidden="true" focusable="false" />
        </span>
      ) : null}
      <Heading className={styles.emptyTitle}>{title}</Heading>
      {children ? <div className={styles.emptyText}>{children}</div> : null}
      {action ? <div className={styles.emptyAction}>{action}</div> : null}
    </div>
  );
}
