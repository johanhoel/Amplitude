// The inspector sidebar (PLAN 12.8, 12.9): a Document tab, which the document panel fills through `documentTab`,
// and a Block tab. The tab and whether the sidebar is open live in the UI store, so the top bar's Settings
// button, the alt text prompts and the publish panel can open it on the right tab.
import { X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useT } from '../../app/i18n';
import { IconButton, Tabs } from '../../ui';
import { useEditor } from '../store/context';
import { useUiState } from '../store/selectors';
import { BlockInspector } from './BlockInspector';
import styles from './Inspector.module.css';

export interface InspectorProps {
  /** The Document tab's content (12.9). */
  documentTab?: ReactNode;
  className?: string;
}

/** The id of the sidebar, for the top bar's Settings button (aria-controls). */
export const INSPECTOR_ID = 'fo-inspector';

export function Inspector({ documentTab, className }: InspectorProps) {
  const t = useT();
  const editor = useEditor();
  const open = useUiState((s) => s.panels.inspector);
  const tab = useUiState((s) => s.inspectorTab);
  if (!open) return null;
  return (
    <aside id={INSPECTOR_ID} className={[styles.inspector, className].filter(Boolean).join(' ')} aria-label={t('editor.inspector.label')}>
      <div className={styles.top}>
        <Tabs
          label={t('editor.inspector.tabs')}
          selected={tab}
          onSelect={(id) => editor.ui.getState().setInspectorTab(id === 'document' ? 'document' : 'block')}
          tabs={[
            { id: 'document', label: t('editor.inspector.tab_document'), content: documentTab ?? null },
            { id: 'block', label: t('editor.inspector.tab_block'), content: <BlockInspector /> },
          ]}
        />
        <IconButton icon={X} label={t('editor.inspector.close')} onClick={() => editor.ui.getState().setPanel('inspector', false)} />
      </div>
    </aside>
  );
}
