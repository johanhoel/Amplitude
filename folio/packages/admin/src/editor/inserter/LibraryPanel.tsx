// The block library panel (PLAN 12.8): Blocks, Patterns and Media tabs beside the canvas. It opens from the top
// bar's + button and from the quick inserter's "Browse all"; Escape or the close button hands focus back to the
// canvas.
import { X } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useT } from '../../app/i18n';
import { IconButton, Tabs } from '../../ui';
import { useEditor } from '../store/context';
import { useUiState } from '../store/selectors';
import { BlocksTab } from './BlocksTab';
import { inserterStore } from './insert';
import styles from './Inserter.module.css';
import { MediaTab } from './MediaTab';
import { PatternsTab } from './PatternsTab';

/** The id of the panel, for the top bar's + button (aria-controls). */
export const LIBRARY_ID = 'fo-inserter';

export type LibraryTab = 'blocks' | 'patterns' | 'media';

export interface LibraryPanelProps {
  className?: string;
  /** The tab shown first. Default 'blocks'. */
  initialTab?: LibraryTab;
}

export function LibraryPanel({ className, initialTab = 'blocks' }: LibraryPanelProps) {
  const t = useT();
  const editor = useEditor();
  const open = useUiState((s) => s.panels.inserter);
  const [tab, setTab] = useState<LibraryTab>(initialTab);
  const panel = useRef<HTMLElement>(null);
  const wasOpen = useRef(open);

  useEffect(() => {
    // The slot of a "Browse all" only holds while the panel is open.
    if (!open) inserterStore(editor).setState({ at: null, query: '' });
    // Opening the panel puts focus in its search field.
    else if (!wasOpen.current) panel.current?.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
    wasOpen.current = open;
  }, [open, editor]);

  if (!open) return null;

  const close = () => {
    editor.ui.getState().setPanel('inserter', false);
    const selection = editor.ui.getState().selection;
    if (selection.kind === 'blocks') editor.ui.getState().focusBlock(selection.anchor);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    close();
  };

  return (
    <aside ref={panel} id={LIBRARY_ID} className={[styles.library, className].filter(Boolean).join(' ')} aria-labelledby={`${LIBRARY_ID}-title`} onKeyDown={onKeyDown}>
      <div className={styles.libraryHeader}>
        <h2 id={`${LIBRARY_ID}-title`} className={styles.libraryTitle}>
          {t('editor.inserter.title')}
        </h2>
        <IconButton icon={X} label={t('editor.inserter.close')} onClick={close} />
      </div>
      <Tabs
        label={t('editor.inserter.tabs')}
        selected={tab}
        onSelect={(id) => setTab(id === 'patterns' || id === 'media' ? id : 'blocks')}
        tabs={[
          { id: 'blocks', label: t('editor.inserter.tab_blocks'), content: <BlocksTab /> },
          { id: 'patterns', label: t('editor.inserter.tab_patterns'), content: <PatternsTab /> },
          { id: 'media', label: t('editor.inserter.tab_media'), content: <MediaTab /> },
        ]}
      />
    </aside>
  );
}
