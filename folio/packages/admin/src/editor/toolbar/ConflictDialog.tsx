// The 409 dialog (PLAN 12.10): someone saved the post after this editor loaded it. "Load theirs" replaces the
// document with the saved one (this user's version is kept as the local copy until their next save), "Overwrite"
// repeats the save over the newer version, and "Compare" shows their version next to yours as a block diff
// (12.11), loaded once when it is first opened.
import type { Post } from '@folio/shared/hooks';
import { diffDocs, wordDiff } from '@folio/shared/schema';
import { useEffect, useMemo, useState } from 'react';
import { useT } from '../../app/i18n';
import { Button, Modal, Notice, Spinner, useAnnounce } from '../../ui';
import styles from '../autosave/Autosave.module.css';
import { BlockDiffView } from '../history/BlockDiffView';
import { useEditor } from '../store/context';
import { dismissConflict, fetchTheirs, loadTheirs, overwrite, useSaveState } from './save';

type Theirs = { status: 'ready'; post: Post } | { status: 'failed' };

/** Their saved version against the one in the editor: the blocks, the title and the excerpt. */
function Comparison({ post }: { post: Post }) {
  const editor = useEditor();
  const t = useT();
  const [mine] = useState(() => ({ doc: editor.toDoc(), fields: editor.doc.getState().fields }));
  const diff = useMemo(() => diffDocs(post.doc, mine.doc, editor.registry, t), [post.doc, mine.doc, editor.registry, t]);
  return (
    <BlockDiffView
      diff={diff}
      from={post.doc}
      to={mine.doc}
      registry={editor.registry}
      fields={[
        { label: t('editor.revisions.title_field'), words: wordDiff(post.title, mine.fields.title) },
        { label: t('editor.revisions.excerpt_field'), words: wordDiff(post.excerpt, mine.fields.excerpt) },
      ]}
    />
  );
}

export function ConflictDialog() {
  const editor = useEditor();
  const t = useT();
  const announce = useAnnounce();
  const conflict = useSaveState((s) => s.conflict);
  const busy = useSaveState((s) => s.phase === 'saving');
  const postId = editor.doc.getState().postId;
  const [failed, setFailed] = useState(false);
  const [comparing, setComparing] = useState(false);
  /** Null while it loads, and until the comparison is first opened. */
  const [theirs, setTheirs] = useState<Theirs | null>(null);
  const wantsTheirs = comparing && theirs === null;

  useEffect(() => {
    if (!wantsTheirs || postId === null) return;
    const controller = new AbortController();
    fetchTheirs(postId, controller.signal)
      .then((post) => setTheirs({ status: 'ready', post }))
      .catch(() => {
        if (!controller.signal.aborted) setTheirs({ status: 'failed' });
      });
    return () => controller.abort();
  }, [wantsTheirs, postId]);

  if (conflict === null) return null;

  const loadTheirVersion = async () => {
    setFailed(false);
    try {
      await loadTheirs(editor);
      announce(t('editor.conflict.loaded'));
    } catch {
      setFailed(true);
    }
  };

  const mine = async () => {
    setFailed(false);
    const outcome = await overwrite(editor);
    if (outcome === 'saved') announce(t('editor.conflict.overwritten'));
    else if (outcome === 'error') setFailed(true);
  };

  return (
    <Modal
      open
      onClose={() => dismissConflict(editor)}
      closeOnBackdrop={false}
      size={comparing ? 'large' : 'normal'}
      title={t('editor.conflict.title')}
      footer={
        <>
          <Button variant="tertiary" aria-expanded={comparing} onClick={() => setComparing(!comparing)}>
            {comparing ? t('editor.conflict.hide_compare') : t('editor.conflict.compare')}
          </Button>
          <Button variant="secondary" onClick={() => dismissConflict(editor)}>
            {t('editor.conflict.later')}
          </Button>
          <Button variant="secondary" onClick={() => void loadTheirVersion()}>
            {t('editor.conflict.load_theirs')}
          </Button>
          <Button variant="primary" busy={busy} onClick={() => void mine()}>
            {t('editor.conflict.overwrite')}
          </Button>
        </>
      }
    >
      <p>{conflict.message}</p>
      <p>{t('editor.conflict.help')}</p>
      {failed ? <Notice level="error">{t('editor.conflict.failed')}</Notice> : null}
      {comparing ? (
        <div className={styles.compare}>
          <h3 className={styles.compareTitle}>{t('editor.conflict.compare_title')}</h3>
          {theirs === null ? (
            <p>
              <Spinner label={t('editor.conflict.compare_loading')} /> {t('editor.conflict.compare_loading')}
            </p>
          ) : theirs.status === 'failed' ? (
            <Notice level="error">{t('editor.conflict.failed')}</Notice>
          ) : (
            <Comparison post={theirs.post} />
          )}
        </div>
      ) : null}
    </Modal>
  );
}
