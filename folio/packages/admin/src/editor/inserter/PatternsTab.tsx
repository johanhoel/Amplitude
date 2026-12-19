// The library's Patterns tab (PLAN 12.8, 10.3). Patterns arrive in phase 3; until then the tab says there are none.
import { LayoutTemplate } from 'lucide-react';
import { useT } from '../../app/i18n';
import { EmptyState } from '../../ui';
import styles from './Inserter.module.css';

export function PatternsTab() {
  const t = useT();
  return (
    <div className={styles.tab}>
      <EmptyState title={t('editor.inserter.patterns_empty')} icon={LayoutTemplate} headingLevel={3} />
    </div>
  );
}
