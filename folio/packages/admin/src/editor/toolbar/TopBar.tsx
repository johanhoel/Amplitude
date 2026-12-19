// The editor's top bar (PLAN 12.2, 12.10, 12.11): the library toggle, undo and redo, the list view toggle, the
// device width of the canvas, Preview, the save state ("Saved 14:02", "Saving", "Not saved: offline"), Save draft,
// Publish or Update with the pre-publish panel, and the settings (inspector) toggle. The Assist button joins in a
// later phase. Ctrl/Cmd+S saves.
import { ListTree, Monitor, PanelRight, Plus, Redo2, Smartphone, Tablet, Undo2, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { useI18n, useT } from '../../app/i18n';
import { Button, IconButton, Toolbar, useAnnounce } from '../../ui';
import { INSPECTOR_ID } from '../inspector/Inspector';
import { LIBRARY_ID } from '../inserter/LibraryPanel';
import { useEditor } from '../store/context';
import type { Editor } from '../store/editor';
import { useDocState, useHistoryCounts, useUiState } from '../store/selectors';
import type { Device } from '../store/ui-store';
import { ConflictDialog } from './ConflictDialog';
import { PublishPanel } from './PublishPanel';
import {
  draftStatus,
  isLive,
  openPreview,
  publishCapability,
  publishStatus,
  savePost,
  saveStore,
  serverStatusOf,
  updateStatus,
  useSaveState,
  type SaveOutcome,
} from './save';
import { SaveErrors } from './SaveErrors';
import styles from './Toolbar.module.css';

const DEVICES: readonly { device: Device; icon: LucideIcon }[] = [
  { device: 'desktop', icon: Monitor },
  { device: 'tablet', icon: Tablet },
  { device: 'mobile', icon: Smartphone },
];

/** The save state line of the top bar (12.10). */
export function SaveStatus() {
  const t = useT();
  const { formatTime } = useI18n();
  const saving = useDocState((s) => s.saving);
  const dirty = useDocState((s) => s.dirty);
  const savedAt = useDocState((s) => s.savedAt);
  const error = useSaveState((s) => s.error);
  let text: string;
  if (saving === 'save' || saving === 'autosave') text = t('editor.topbar.saving');
  else if (saving === 'error') text = error === null || error.code === 'network_error' ? t('editor.topbar.offline') : t('editor.topbar.not_saved');
  else if (dirty) text = t('editor.topbar.unsaved');
  else if (savedAt !== null) text = t('editor.topbar.saved', { time: formatTime(savedAt) });
  else text = '';
  return (
    <span className={styles.status} data-fo-save-status={saving}>
      {text}
    </span>
  );
}

/** Saves as the top bar's main button would: Update for a live post, else Save draft. */
export function quickSave(editor: Editor): Promise<SaveOutcome> {
  const live = isLive(serverStatusOf(editor));
  return savePost(editor, live ? updateStatus(editor) : draftStatus(editor));
}

export interface TopBarProps {
  /** Shown first: the screen's way back (a link to the list). */
  start?: ReactNode;
  className?: string;
}

export function TopBar({ start, className }: TopBarProps) {
  const editor = useEditor();
  const t = useT();
  const announce = useAnnounce();
  const counts = useHistoryCounts();
  const panels = useUiState((s) => s.panels);
  const device = useUiState((s) => s.device);
  const postId = useDocState((s) => s.postId);
  const postType = useDocState((s) => s.postType);
  const mode = useDocState((s) => s.mode);
  const fieldsStatus = useDocState((s) => s.fields.status);
  const phase = useSaveState((s) => s.phase);
  const serverStatus = useSaveState((s) => s.serverStatus) ?? fieldsStatus;
  const publishOpen = useSaveState((s) => s.publishOpen);
  const conflict = useSaveState((s) => s.conflict);
  const publishRef = useRef<HTMLButtonElement>(null);
  const busy = phase === 'saving';
  const live = isLive(serverStatus);
  const canPublish = editor.can(publishCapability(postType));
  const saves = mode === 'post' && postId !== null;

  const report = (outcome: SaveOutcome, done: string) => {
    if (outcome === 'saved') announce(done);
    else if (outcome === 'error') announce(t('editor.topbar.save_failed'), 'assertive');
    else if (outcome === 'invalid') announce(t('editor.save_errors.announce'), 'assertive');
    else if (outcome === 'conflict') announce(t('editor.conflict.title'), 'assertive');
  };

  const saveDraft = async () => report(await savePost(editor, draftStatus(editor)), t('editor.topbar.draft_saved'));
  const update = async () => report(await savePost(editor, updateStatus(editor)), t('editor.topbar.updated'));

  // Ctrl/Cmd+S: Update for a live post, else Save draft.
  useEffect(() => {
    if (!saves) return;
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 's') return;
      event.preventDefault();
      void quickSave(editor).then((outcome) => report(outcome, t('editor.topbar.saved_now')));
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // report reads only stable values; listening again on every render would be needless.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, saves, t]);

  const preview = () => {
    openPreview(editor).catch(() => announce(t('editor.topbar.preview_failed'), 'assertive'));
  };

  // i18n-keys: editor.topbar.device_desktop editor.topbar.device_tablet editor.topbar.device_mobile
  return (
    <div className={[styles.topBar, className].filter(Boolean).join(' ')} data-fo-top-bar="">
      <div className={styles.topStart}>
        {start}
        <Toolbar label={t('editor.topbar.tools')}>
          <IconButton
            icon={Plus}
            label={t('editor.topbar.inserter')}
            aria-pressed={panels.inserter}
            // The panel is only in the page while it is open; a reference to a missing id is an error.
            aria-controls={panels.inserter ? LIBRARY_ID : undefined}
            className={styles.primaryToggle}
            onClick={() => editor.ui.getState().togglePanel('inserter')}
          />
          <IconButton icon={Undo2} label={t('editor.topbar.undo')} disabled={counts.undo === 0} onClick={() => editor.undo()} />
          <IconButton icon={Redo2} label={t('editor.topbar.redo')} disabled={counts.redo === 0} onClick={() => editor.redo()} />
          <IconButton
            icon={ListTree}
            label={t('editor.topbar.list_view')}
            aria-pressed={panels.listView}
            onClick={() => editor.ui.getState().togglePanel('listView')}
          />
        </Toolbar>
      </div>
      <div className={styles.topEnd}>
        <div role="group" aria-label={t('editor.topbar.device')} className={styles.devices}>
          {DEVICES.map(({ device: d, icon }) => (
            <IconButton
              key={d}
              icon={icon}
              label={t(`editor.topbar.device_${d}`)}
              aria-pressed={device === d}
              onClick={() => editor.ui.getState().setDevice(d)}
            />
          ))}
        </div>
        <span className={styles.divider} aria-hidden="true" />
        <SaveStatus />
        {saves ? (
          <>
            <Button variant="tertiary" onClick={preview}>
              {t('editor.topbar.preview')}
            </Button>
            {!live ? (
              <Button variant="secondary" busy={busy} onClick={() => void saveDraft()}>
                {serverStatus === 'pending' ? t('editor.topbar.save_pending') : t('editor.topbar.save_draft')}
              </Button>
            ) : null}
            {live ? (
              <Button variant="primary" busy={busy} onClick={() => void update()}>
                {t('editor.topbar.update')}
              </Button>
            ) : (
              <Button
                ref={publishRef}
                variant="primary"
                busy={busy}
                aria-haspopup="dialog"
                aria-expanded={publishOpen}
                onClick={() => saveStore(editor).setState({ publishOpen: true })}
              >
                {canPublish ? (publishStatus(editor) === 'scheduled' ? t('editor.topbar.schedule') : t('editor.topbar.publish')) : t('editor.topbar.submit')}
              </Button>
            )}
          </>
        ) : null}
        <IconButton
          icon={PanelRight}
          label={t('editor.topbar.settings')}
          aria-pressed={panels.inspector}
          aria-controls={panels.inspector ? INSPECTOR_ID : undefined}
          onClick={() => editor.ui.getState().togglePanel('inspector')}
        />
      </div>
      <SaveErrors />
      {publishOpen ? <PublishPanel onClose={() => saveStore(editor).setState({ publishOpen: false })} /> : null}
      {conflict !== null ? <ConflictDialog /> : null}
    </div>
  );
}
