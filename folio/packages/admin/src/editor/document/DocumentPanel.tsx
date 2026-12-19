// The Document tab of the inspector (PLAN 12.9): the summary (visibility, publish date, author, slug, layout,
// sticky), the featured image, the excerpt and discussion, each shown when the post type supports it. Terms per
// taxonomy (P2) and the plugins' document panels (P3) come in through the two slots.
import type { ReactNode } from 'react';
import { useT } from '../../app/i18n';
import { Field, PanelBody, TextArea, Toggle } from '../../ui';
import { useEditor } from '../store/context';
import { useDocState } from '../store/selectors';
import styles from './Document.module.css';
import { FeaturedImage } from './FeaturedImage';
import { fieldError } from './fields';
import { supportsFeature, useDocumentInfo } from './info';
import { SummaryPanel } from './SummaryPanel';

export interface DocumentPanelProps {
  /** Terms per taxonomy, with "Add new" (12.9, P2). Shown after the summary. */
  termsPanel?: ReactNode;
  /** The plugins' document panels (GET /api/v1/document-panels, P3). Shown last. */
  pluginPanels?: ReactNode;
}

function ExcerptField() {
  const editor = useEditor();
  const t = useT();
  const excerpt = useDocState((s) => s.fields.excerpt);
  const errors = useDocState((s) => s.serverErrors);
  return (
    <Field label={t('editor.document.excerpt')} help={t('editor.document.excerpt_help')} error={fieldError(errors, 'excerpt')}>
      <TextArea
        rows={4}
        value={excerpt}
        onChange={(event) => editor.actions.setFields({ excerpt: event.target.value }, { coalesce: 'field:excerpt' })}
      />
    </Field>
  );
}

function DiscussionField() {
  const editor = useEditor();
  const t = useT();
  const open = useDocState((s) => s.fields.commentStatus === 'open');
  return (
    <Toggle
      label={t('editor.document.comments')}
      checked={open}
      onChange={(checked) => editor.actions.setFields({ commentStatus: checked ? 'open' : 'closed' })}
    />
  );
}

export function DocumentPanel({ termsPanel, pluginPanels }: DocumentPanelProps) {
  const t = useT();
  const postType = useDocState((s) => s.postType);
  const mode = useDocState((s) => s.mode);
  const featured = useDocumentInfo((s) => supportsFeature(s, postType, 'featured_image'));
  const excerpt = useDocumentInfo((s) => supportsFeature(s, postType, 'excerpt'));
  const comments = useDocumentInfo((s) => supportsFeature(s, postType, 'comments'));
  const typeLabel = useDocumentInfo((s) => s.postType?.labels.singular ?? '');
  // Part and template modes have their own fields (10.2, 10.4); they arrive with the site editor and templates.
  if (mode !== 'post') return null;

  return (
    <div className={styles.panel} data-fo-document-panel="">
      <PanelBody title={typeLabel !== '' ? typeLabel : t('editor.document.summary')}>
        <SummaryPanel />
      </PanelBody>
      {termsPanel}
      {featured ? (
        <PanelBody title={t('editor.document.featured')}>
          <FeaturedImage />
        </PanelBody>
      ) : null}
      {excerpt ? (
        <PanelBody title={t('editor.document.excerpt')} initialOpen={false}>
          <ExcerptField />
        </PanelBody>
      ) : null}
      {comments ? (
        <PanelBody title={t('editor.document.discussion')} initialOpen={false}>
          <DiscussionField />
        </PanelBody>
      ) : null}
      {pluginPanels}
    </div>
  );
}
