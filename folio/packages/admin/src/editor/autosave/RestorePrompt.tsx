// "Restore the unsaved changes from <time>?" (PLAN 12.10), shown when a post opens with a local copy that differs
// from the post, or a server autosave newer than the post: Restore puts them in as one undo step, Discard drops
// them, Compare shows the block diff between the post and the kept changes. Escape closes the question and keeps
// the copies.
import { diffDocs, wordDiff } from '@folio/shared/schema';
import { useMemo, useState } from 'react';
import { useI18n, useT } from '../../app/i18n';
import { Button, Modal, Notice, useAnnounce } from '../../ui';
import { BlockDiffView } from '../history/BlockDiffView';
import { useEditor } from '../store/context';
import styles from './Autosave.module.css';
import { applyRestore, discardKept, type LoadedPost, type RestoreCandidate } from './restore';

export interface RestorePromptProps {
  candidate: RestoreCandidate;
  post: LoadedPost;
  userId: number;
  /** The post had a server autosave when it opened (Discard deletes it). */
  hasServerAutosave: boolean;
  onDone(): void;
}

export function RestorePrompt({ candidate, post, userId, hasServerAutosave, onDone }: RestorePromptProps) {
  const editor = useEditor();
  const t = useT();
  const { formatDate, formatTime } = useI18n();
  const announce = useAnnounce();
  const [comparing, setComparing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const diff = useMemo(
    () => (comparing ? diffDocs(post.doc, candidate.doc, editor.registry, t) : []),
    [comparing, post.doc, candidate.doc, editor.registry, t],
  );

  const restore = () => {
    applyRestore(editor, candidate);
    announce(t('editor.restore.restored'));
    onDone();
  };

  const discard = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await discardKept(post.id, userId, hasServerAutosave);
      announce(t('editor.restore.discarded'));
      onDone();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const when = { date: formatDate(candidate.savedAt, 'medium'), time: formatTime(candidate.savedAt) };
  return (
    <Modal
      open
      onClose={onDone}
      closeOnBackdrop={false}
      size={comparing ? 'large' : 'normal'}
      title={t('editor.restore.title')}
      footer={
        <>
          <Button variant="tertiary" aria-expanded={comparing} onClick={() => setComparing(!comparing)}>
            {comparing ? t('editor.restore.hide_compare') : t('editor.restore.compare')}
          </Button>
          <Button variant="secondary" busy={busy} onClick={() => void discard()}>
            {t('editor.restore.discard')}
          </Button>
          <Button variant="primary" onClick={restore} data-fo-restore="">
            {t('editor.restore.restore')}
          </Button>
        </>
      }
    >
      <p>{t('editor.restore.question', when)}</p>
      <p>{candidate.source === 'local' ? t('editor.restore.from_local') : t('editor.restore.from_server')}</p>
      {candidate.version < post.version ? <Notice level="warning">{t('editor.restore.older_version')}</Notice> : null}
      {failed ? <Notice level="error">{t('editor.restore.discard_failed')}</Notice> : null}
      {comparing ? (
        <div className={styles.compare}>
          <h3 className={styles.compareTitle}>{t('editor.restore.compare_title')}</h3>
          <BlockDiffView
            diff={diff}
            from={post.doc}
            to={candidate.doc}
            registry={editor.registry}
            fields={[
              { label: t('editor.revisions.title_field'), words: wordDiff(post.title, candidate.title) },
              ...(candidate.excerpt !== null ? [{ label: t('editor.revisions.excerpt_field'), words: wordDiff(post.excerpt, candidate.excerpt) }] : []),
            ]}
          />
        </div>
      ) : null}
    </Modal>
  );
}
