// The + button (PLAN 12.8): after the last child of an empty or selected container and at the end of the page.
// It opens the quick inserter when the inserter module has plugged one in, else it adds the default block (a
// paragraph, or a container's only allowed child) and starts typing in it. The one at the end of the page takes
// focus when an undo removed the last block focus could go to (12.3).
import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useT } from '../../app/i18n';
import { useEditor } from '../store/context';
import { useUiState } from '../store/selectors';
import { insertDefaultBlock, useShellSlots } from './BlockShell';
import styles from './Canvas.module.css';

export interface AppenderProps {
  parentId: string;
  index: number;
  /** The empty page shows a wide "Type / to choose a block" button instead of the round +. */
  variant?: 'round' | 'start';
}

export function Appender({ parentId, index, variant = 'round' }: AppenderProps) {
  const editor = useEditor();
  const t = useT();
  const { QuickInserter } = useShellSlots();
  const [open, setOpen] = useState(false);
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const focusSeq = useUiState((s) => (parentId === 'root' ? s.appenderFocusRequest : null));

  useEffect(() => {
    if (focusSeq === null || button === null || !button.isConnected) return;
    button.focus();
    editor.ui.getState().takeAppenderFocusRequest(focusSeq);
  }, [focusSeq, button, editor]);

  const onClick = () => {
    if (QuickInserter !== undefined && variant === 'round') setOpen(true);
    else insertDefaultBlock(editor, { parentId, index });
  };

  return (
    <>
      {variant === 'start' ? (
        <button ref={setButton} type="button" className={styles.startAppender} data-fo-chrome="appender" onClick={onClick}>
          {t('editor.appender.start')}
        </button>
      ) : (
        <button
          ref={setButton}
          type="button"
          className={styles.appender}
          data-fo-chrome="appender"
          aria-label={t('editor.appender.add')}
          title={t('editor.appender.add')}
          aria-haspopup={QuickInserter !== undefined ? 'dialog' : undefined}
          aria-expanded={QuickInserter !== undefined ? open : undefined}
          onClick={onClick}
        >
          <Plus size={18} aria-hidden="true" focusable="false" />
        </button>
      )}
      {open && QuickInserter !== undefined ? (
        <QuickInserter
          at={{ parentId, index }}
          anchor={button}
          onClose={() => {
            setOpen(false);
            button?.focus();
          }}
        />
      ) : null}
    </>
  );
}
