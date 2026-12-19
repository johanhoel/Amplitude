import { useT } from './i18n';
import styles from './Shell.module.css';

/** "Skip to content": the shell's first focusable element; it moves focus to the main element (13.11). */
export function SkipLink({ targetId }: { targetId: string }) {
  const t = useT();
  return (
    <a
      className={styles.skip}
      href={`#${targetId}`}
      onClick={(event) => {
        const target = document.getElementById(targetId);
        if (!target) return;
        event.preventDefault();
        target.focus();
      }}
    >
      {t('shell.skip_link')}
    </a>
  );
}
