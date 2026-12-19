// The errors of a refused save (PLAN 4.9, 12.8): a 422 outlines the failing blocks in red, selects the first, and
// lists them here with a button that jumps to each. Errors without a block (a field of the post) are listed too.
import { useT } from '../../app/i18n';
import { Notice } from '../../ui';
import { blockTitleKey } from '../canvas/BlockShell';
import { useEditor } from '../store/context';
import { useDocState } from '../store/selectors';
import styles from './Toolbar.module.css';

export function SaveErrors() {
  const editor = useEditor();
  const t = useT();
  const errors = useDocState((s) => s.serverErrors);
  const byId = useDocState((s) => s.byId);
  if (errors.length === 0) return null;
  return (
    <Notice
      level="error"
      className={styles.saveErrors}
      title={t('editor.save_errors.title', { count: errors.length })}
      onDismiss={() => editor.meta.setServerErrors([])}
    >
      <ul className={styles.errorList}>
        {errors.map((error, i) => {
          const block = error.blockId === undefined ? undefined : byId[error.blockId];
          return (
            <li key={`${error.blockId ?? ''}:${error.path}:${i}`}>
              {block !== undefined && error.blockId !== undefined ? (
                <button
                  type="button"
                  className={styles.linkButton}
                  onClick={() => editor.ui.getState().selectBlocks([error.blockId as string], { focus: true })}
                >
                  {t('editor.save_errors.go_to', { block: t(blockTitleKey(editor, block.type)) })}
                </button>
              ) : null}{' '}
              <span>{error.message}</span>
            </li>
          );
        })}
      </ul>
    </Notice>
  );
}
