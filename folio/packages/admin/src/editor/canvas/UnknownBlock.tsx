// A block whose type no active plugin registers (PLAN 12.6, D12). Its attributes and inner blocks stay byte for
// byte; it can be moved and removed, and its children are not shown for editing.
import { blockNamespace, type Block } from '@folio/shared/schema';
import { useState } from 'react';
import { useT } from '../../app/i18n';
import { Button } from '../../ui/Button';
import type { ShellProps } from '../api';
import { useEditor } from '../store/context';
import { useChildren } from '../store/selectors';
import { removeAndSelectNeighbor } from './BlockShell';
import styles from './Canvas.module.css';

export function UnknownBlock({ block, shellProps }: { block: Omit<Block, 'inner'>; shellProps: ShellProps }) {
  const editor = useEditor();
  const t = useT();
  const kids = useChildren(block.id);
  const [kept, setKept] = useState(false);
  const plugin = blockNamespace(block.type);
  return (
    <div {...shellProps} className={[styles.unknown, shellProps.className].join(' ')} data-fo-unknown={block.type}>
      <p className={styles.unknownText}>{t('editor.unknown.message', { plugin })}</p>
      {kids.length > 0 ? <p className={styles.unknownText}>{t('editor.unknown.children', { count: kids.length })}</p> : null}
      {kept ? null : (
        <div className={styles.unknownActions}>
          <Button size="small" onClick={() => removeAndSelectNeighbor(editor, [block.id])}>
            {t('editor.unknown.remove')}
          </Button>
          <Button size="small" onClick={() => setKept(true)}>
            {t('editor.unknown.keep')}
          </Button>
        </div>
      )}
    </div>
  );
}
