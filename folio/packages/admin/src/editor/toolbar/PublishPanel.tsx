// The pre-publish panel, "Ready to publish?" (PLAN 12.9, 12.10): visibility, the publish date, and the images
// that have no alt text, each with a link that selects it and focuses its alt field. The list does not block
// publishing. A contributor submits for review instead (status pending).
import { useMemo } from 'react';
import { useI18n, useT } from '../../app/i18n';
import { Button, Modal, Notice, useAnnounce } from '../../ui';
import { blockTitleKey } from '../canvas/BlockShell';
import { visibilityOf } from '../document/fields';
import { useDocumentInfo } from '../document/info';
import { blocksMissingAlt } from '../inspector/alt-text';
import { focusInspectorField } from '../inspector/focus';
import { useEditor } from '../store/context';
import { documentOrder, useDocState } from '../store/selectors';
import { publishCapability, publishStatus, savePost, useSaveState } from './save';
import styles from './Toolbar.module.css';

export function PublishPanel({ onClose }: { onClose(): void }) {
  const editor = useEditor();
  const t = useT();
  const { formatDate, formatTime } = useI18n();
  const announce = useAnnounce();
  const byId = useDocState((s) => s.byId);
  const children = useDocState((s) => s.children);
  const fields = useDocState((s) => s.fields);
  const postType = useDocState((s) => s.postType);
  const busy = useSaveState((s) => s.phase === 'saving');
  const missing = useMemo(() => blocksMissingAlt(byId, documentOrder({ byId, children, parentOf: {} })), [byId, children]);
  const canPublish = editor.can(publishCapability(postType));
  const status = publishStatus(editor);

  // A saved post keeps its password on the server (fields.password is null then), as the document panel shows.
  const hasPassword = useDocumentInfo((s) => s.hasPassword);
  // i18n-keys: editor.publish.public editor.publish.private editor.publish.password
  const visibility = t(`editor.publish.${visibilityOf(fields, hasPassword)}`);
  const when =
    status === 'scheduled' && fields.publishedAt !== null
      ? t('editor.publish.scheduled_for', { date: formatDate(fields.publishedAt, 'medium'), time: formatTime(fields.publishedAt) })
      : t('editor.publish.immediately');

  const publish = async () => {
    const outcome = await savePost(editor, status);
    if (outcome !== 'saved') return;
    // i18n-keys: editor.publish.done_published editor.publish.done_scheduled editor.publish.done_pending editor.publish.done_private
    announce(t(`editor.publish.done_${status === 'pending' || status === 'scheduled' || status === 'private' ? status : 'published'}`));
  };

  const openDocumentTab = () => {
    onClose();
    const ui = editor.ui.getState();
    ui.setPanel('inspector', true);
    ui.setInspectorTab('document');
  };

  const action = !canPublish ? t('editor.topbar.submit') : status === 'scheduled' ? t('editor.topbar.schedule') : t('editor.topbar.publish');

  return (
    <Modal
      open
      onClose={onClose}
      title={canPublish ? t('editor.publish.title') : t('editor.publish.title_review')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('editor.publish.cancel')}
          </Button>
          <Button variant="primary" busy={busy} onClick={() => void publish()} data-fo-publish-confirm="">
            {action}
          </Button>
        </>
      }
    >
      {!canPublish ? <p>{t('editor.publish.review_help')}</p> : null}
      <dl className={styles.publishFacts}>
        <div>
          <dt>{t('editor.publish.visibility')}</dt>
          <dd>{visibility}</dd>
        </div>
        <div>
          <dt>{t('editor.publish.date')}</dt>
          <dd>{when}</dd>
        </div>
      </dl>
      <Button variant="tertiary" size="small" onClick={openDocumentTab}>
        {t('editor.publish.change')}
      </Button>
      {missing.length > 0 ? (
        <Notice level="warning" title={t('editor.publish.alt_title', { count: missing.reduce((n, m) => n + m.count, 0) })}>
          <p>{t('editor.publish.alt_help')}</p>
          <ul className={styles.altList}>
            {missing.map(({ id, count }) => (
              <li key={id}>
                <button
                  type="button"
                  className={styles.linkButton}
                  onClick={() => {
                    onClose();
                    focusInspectorField(editor, id, 'alt');
                  }}
                >
                  {count > 1
                    ? t('editor.publish.alt_item_many', { block: t(blockTitleKey(editor, byId[id]?.type)), count })
                    : t('editor.publish.alt_item', { block: t(blockTitleKey(editor, byId[id]?.type)) })}
                </button>
              </li>
            ))}
          </ul>
        </Notice>
      ) : null}
    </Modal>
  );
}
