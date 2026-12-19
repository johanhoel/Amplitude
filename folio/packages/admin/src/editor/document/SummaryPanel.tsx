// The first section of the document panel (PLAN 12.9): visibility (public, private, password), the publish date
// (immediately or a chosen time, which schedules the post when it is in the future), the author, the URL slug
// with the live permalink and its check, the layout, parent and order for types with `page_attributes`, and
// "sticky" for posts.
import { slugify } from '@folio/shared/lang';
import { useId, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useI18n, useT } from '../../app/i18n';
import { AdminLink, Button, Field, RadioGroup, Select, TextInput, Toggle, UserPicker } from '../../ui';
import { fromZonedInput, toZonedInput } from '../../ui/schema-form/datetime';
import { useFeature } from '../features';
import { useEditor } from '../store/context';
import { useDocState } from '../store/selectors';
import { isLive, serverStatusOf, useSaveState } from '../toolbar/save';
import styles from './Document.module.css';
import { fieldError, isFuture, visibilityOf, visibilityPatch, type Visibility } from './fields';
import { capabilityTypeOf, layoutsFor, supportsFeature, useDocumentInfo } from './info';
import { PageAttributes } from './PageAttributes';
import { permalinkPreview, useSlugCheck } from './slug';

function VisibilityField() {
  const editor = useEditor();
  const t = useT();
  const fields = useDocState(useShallow((s) => ({ status: s.fields.status, password: s.fields.password })));
  const hasPassword = useDocumentInfo((s) => s.hasPassword);
  const errors = useDocState((s) => s.serverErrors);
  const [passwordChosen, setPasswordChosen] = useState(false);
  const derived = visibilityOf(fields, hasPassword);
  const shown: Visibility = passwordChosen && derived === 'public' ? 'password' : derived;

  const choose = (value: string) => {
    const choice: Visibility = value === 'private' || value === 'password' ? value : 'public';
    setPasswordChosen(choice === 'password');
    editor.actions.setFields(visibilityPatch(choice, fields, serverStatusOf(editor)));
  };

  return (
    <>
      <RadioGroup
        legend={t('editor.document.visibility')}
        value={shown}
        onChange={choose}
        options={[
          { value: 'public', label: t('editor.document.visibility_public') },
          { value: 'private', label: t('editor.document.visibility_private') },
          { value: 'password', label: t('editor.document.visibility_password') },
        ]}
      />
      {shown === 'password' ? (
        <Field
          label={t('editor.document.password')}
          help={hasPassword ? t('editor.document.password_keep') : t('editor.document.password_help')}
          error={fieldError(errors, 'password')}
        >
          <TextInput
            type="password"
            autoComplete="new-password"
            value={typeof fields.password === 'string' ? fields.password : ''}
            onChange={(event) => editor.actions.setFields({ password: event.target.value === '' && hasPassword ? null : event.target.value }, { coalesce: 'field:password' })}
          />
        </Field>
      ) : null}
    </>
  );
}

function PublishDateField() {
  const editor = useEditor();
  const t = useT();
  const { timeZone, formatDate, formatTime } = useI18n();
  const publishedAt = useDocState((s) => s.fields.publishedAt);
  const errors = useDocState((s) => s.serverErrors);
  const serverStatus = useSaveState((s) => s.serverStatus) ?? editor.doc.getState().fields.status;
  const live = isLive(serverStatus);
  const future = isFuture(publishedAt);
  const summary =
    publishedAt === null
      ? t('editor.document.publish_immediately')
      : t(future ? 'editor.document.publish_scheduled' : 'editor.document.publish_at', {
          date: formatDate(publishedAt, 'medium'),
          time: formatTime(publishedAt),
        });

  return (
    <div className={styles.group}>
      <Field label={t('editor.document.publish_date')} help={summary} error={fieldError(errors, 'publishedAt')}>
        <TextInput
          type="datetime-local"
          value={publishedAt === null ? '' : toZonedInput(publishedAt, timeZone)}
          onChange={(event) => {
            const value = event.target.value === '' ? null : fromZonedInput(event.target.value, timeZone);
            if (value !== null || event.target.value === '') editor.actions.setFields({ publishedAt: value }, { coalesce: 'field:publishedAt' });
          }}
        />
      </Field>
      {publishedAt !== null && !live ? (
        <Button variant="tertiary" size="small" onClick={() => editor.actions.setFields({ publishedAt: null })}>
          {t('editor.document.publish_now')}
        </Button>
      ) : null}
    </div>
  );
}

function AuthorField() {
  const editor = useEditor();
  const t = useT();
  const authorId = useDocState((s) => s.fields.authorId);
  const postType = useDocState((s) => s.postType);
  const authorName = useDocumentInfo((s) => s.authorName);
  const capType = useDocumentInfo((s) => capabilityTypeOf(s, postType));
  const [changing, setChanging] = useState(false);
  const pickerId = useId();
  const canChange = editor.can(capType === 'page' ? 'edit_others_pages' : 'edit_others_posts');
  // The picker lists users from GET /users, which the server serves from P2 (editor/features.ts).
  const canList = useFeature('users');
  const name = authorName !== '' ? authorName : t('editor.document.author_unknown');

  return (
    <div className={styles.group}>
      <p className={styles.fact}>
        <span className={styles.factLabel}>{t('editor.document.author')}</span> <span>{name}</span>
      </p>
      {canChange && !canList ? <p className={styles.note}>{t('editor.document.author_change_later')}</p> : null}
      {canChange && canList && !changing ? (
        <Button variant="tertiary" size="small" onClick={() => setChanging(true)}>
          {t('editor.document.author_change')}
        </Button>
      ) : null}
      {canChange && canList && changing ? (
        <Field label={t('editor.document.author_new')} id={pickerId}>
          <UserPicker
            id={pickerId}
            value={authorId > 0 ? authorId : null}
            onChange={(value) => {
              if (value !== null) editor.actions.setFields({ authorId: value });
            }}
          />
        </Field>
      ) : null}
    </div>
  );
}

function SlugField() {
  const editor = useEditor();
  const t = useT();
  const { postId, postType, lang, slug, title, parentId } = useDocState(
    useShallow((s) => ({
      postId: s.postId,
      postType: s.postType,
      lang: s.lang,
      slug: s.fields.slug,
      title: s.fields.title,
      parentId: s.fields.parentId,
    })),
  );
  const errors = useDocState((s) => s.serverErrors);
  const link = useDocumentInfo((s) => s.link);
  const savedSlug = useDocumentInfo((s) => s.savedSlug);
  const check = useSlugCheck({ type: postType, lang, slug, parentId, postId, savedSlug });
  const preview = permalinkPreview(link, savedSlug, slug);
  const placeholder = slugify(title, lang);
  const checkText =
    check.state === 'checking'
      ? t('editor.document.slug_checking')
      : check.state === 'free'
        ? t('editor.document.slug_free')
        : check.state === 'failed'
          ? t('editor.document.slug_check_failed')
          : null;

  return (
    <div className={styles.group}>
      <Field
        label={t('editor.document.slug_label')}
        help={
          check.state === 'taken'
            ? t('editor.document.slug_taken', { suggestion: check.suggestion })
            : (checkText ?? (slug === '' ? t('editor.document.slug_auto') : null))
        }
        error={fieldError(errors, 'slug')}
      >
        <TextInput
          value={slug}
          placeholder={placeholder}
          spellCheck={false}
          autoCapitalize="off"
          onChange={(event) => editor.actions.setFields({ slug: event.target.value }, { coalesce: 'field:slug' })}
          onBlur={(event) => {
            const clean = slugify(event.target.value, lang);
            if (clean !== event.target.value) editor.actions.setFields({ slug: clean });
          }}
        />
      </Field>
      {check.state === 'taken' && check.suggestion !== '' ? (
        <Button variant="tertiary" size="small" onClick={() => editor.actions.setFields({ slug: check.suggestion })}>
          {t('editor.document.slug_use', { suggestion: check.suggestion })}
        </Button>
      ) : null}
      {preview !== '' ? (
        <p className={styles.permalink}>
          <span className={styles.factLabel}>{t('editor.document.permalink')}</span>{' '}
          <a href={preview} target="_blank" rel="noopener noreferrer" className={styles.link}>
            {preview}
            <span className="fo-visually-hidden"> {t('editor.document.opens_new_tab')}</span>
          </a>
        </p>
      ) : null}
    </div>
  );
}

function LayoutField() {
  const editor = useEditor();
  const t = useT();
  const postType = useDocState((s) => s.postType);
  const layout = useDocState((s) => s.fields.layout);
  const errors = useDocState((s) => s.serverErrors);
  const all = useDocumentInfo((s) => s.layouts);
  const options = layoutsFor(all, postType).map((l) => ({ value: l.key, label: l.label }));
  if (options.length === 0) return null;
  // A layout the theme no longer has stays selectable, so loading a post does not change it.
  if (layout !== '' && !options.some((o) => o.value === layout)) options.push({ value: layout, label: layout });
  return (
    <Field label={t('editor.document.layout')} error={fieldError(errors, 'layout')}>
      <Select
        value={layout}
        options={options}
        placeholder={layout === '' ? t('editor.document.layout_default') : undefined}
        onChange={(event) => editor.actions.setFields({ layout: event.target.value })}
      />
    </Field>
  );
}

export function SummaryPanel() {
  const editor = useEditor();
  const t = useT();
  const postId = useDocState((s) => s.postId);
  const postType = useDocState((s) => s.postType);
  const sticky = useDocState((s) => s.fields.sticky);
  const status = useDocState((s) => s.fields.status);
  const revisions = useDocumentInfo((s) => supportsFeature(s, postType, 'revisions'));
  const hasAuthor = useDocumentInfo((s) => supportsFeature(s, postType, 'author'));
  const pageAttributes = useDocumentInfo((s) => supportsFeature(s, postType, 'page_attributes'));
  const hierarchical = useDocumentInfo((s) => s.postType?.hierarchical ?? postType === 'page');

  return (
    <div className={styles.fields}>
      <VisibilityField />
      <PublishDateField />
      {hasAuthor ? <AuthorField /> : null}
      <SlugField />
      <LayoutField />
      {pageAttributes ? <PageAttributes hierarchical={hierarchical} /> : null}
      {postType === 'post' ? (
        <Toggle label={t('editor.document.sticky')} checked={sticky} onChange={(checked) => editor.actions.setFields({ sticky: checked })} />
      ) : null}
      {revisions && postId !== null && status !== 'auto-draft' ? (
        <p>
          <AdminLink to={`/edit/${postId}/revisions`} className={styles.link}>
            {t('editor.document.revisions')}
          </AdminLink>
        </p>
      ) : null}
    </div>
  );
}
