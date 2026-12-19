// The details dialog of the media library (PLAN 13.6): a preview, the file's facts, the URL with Copy, the sizes,
// "Used in N posts" with links, and the title, alt text, caption and description to edit. Images without alt text
// show the missing-alt notice of 12.8. Focal point and Edit image come in P2.
import type { Media } from '@folio/shared/hooks';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, ExternalLink } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { api, isApiError } from '../../app/api';
import { errorText } from '../../app/errors';
import { useI18n } from '../../app/i18n';
import { useCan } from '../../app/session';
import { AdminLink } from '../../ui/AdminLink';
import { Button } from '../../ui/Button';
import { ErrorSummary, type FormError } from '../../ui/ErrorSummary';
import { Field } from '../../ui/Field';
import { MEDIA_QUERY_KEY, MediaThumb, mediaName, previewUrl, useFormatBytes } from '../../ui/MediaPicker';
import { Modal } from '../../ui/Modal';
import { Notice } from '../../ui/Notice';
import { Spinner } from '../../ui/Spinner';
import { TextArea } from '../../ui/TextArea';
import { TextInput } from '../../ui/TextInput';
import { useToast } from '../../ui/Toast';
import styles from './Media.module.css';

const FORM_ID = 'fo-media-details';
const FIELDS = ['title', 'alt', 'caption', 'description'] as const;
type FieldName = (typeof FIELDS)[number];
type Values = Record<FieldName, string>;

/** The image sizes core makes (13.6 step 4); plugin sizes show their own names. */
const CORE_SIZES = ['thumbnail', 'medium', 'large', 'xlarge'] as const;

function saveKey(id: number) {
  return [...MEDIA_QUERY_KEY, 'save', id] as const;
}

function valuesOf(media: Media): Values {
  return { title: media.title, alt: media.alt, caption: media.caption, description: media.description };
}

function absoluteUrl(url: string): string {
  try {
    return new URL(url, window.location.origin).href;
  } catch {
    return url;
  }
}

function Preview({ media }: { media: Media }) {
  const { t } = useI18n();
  const src = previewUrl(media);
  if (src) return <img className={styles.previewImage} src={src} alt={media.alt} />;
  if (media.kind === 'video') {
    return <video className={styles.previewMedia} src={media.url} controls preload="metadata" />;
  }
  if (media.kind === 'audio') return <audio className={styles.previewMedia} src={media.url} controls preload="metadata" />;
  return (
    <div className={styles.previewFile}>
      <MediaThumb media={media} className={styles.previewIcon} />
      <a href={media.url} target="_blank" rel="noopener noreferrer">
        {t('media.details.open_file')}
        <ExternalLink size={14} aria-hidden="true" focusable="false" />
      </a>
    </div>
  );
}

interface DetailsFormProps {
  media: Media;
  onDirty(dirty: boolean): void;
  onSaved(media: Media): void;
}

function DetailsForm({ media, onDirty, onSaved }: DetailsFormProps) {
  const { t, formatDate } = useI18n();
  const can = useCan();
  const toast = useToast();
  const formatBytes = useFormatBytes();
  const [values, setValues] = useState<Values>(() => valuesOf(media));
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [submitCount, setSubmitCount] = useState(0);
  const altRef = useRef<HTMLInputElement>(null);
  const canEdit = can('edit_media', { authorId: media.authorId });
  const saved = valuesOf(media);
  const changed = FIELDS.filter((name) => values[name] !== saved[name]);
  const url = absoluteUrl(media.url);
  const fieldLabel = (name: FieldName): string =>
    // i18n-keys: media.details.title media.details.alt media.details.caption media.details.description
    t(`media.details.${name}`);

  const save = useMutation({
    mutationKey: saveKey(media.id),
    mutationFn: (patch: Partial<Values>) => api.patch<Media>(`/media/${media.id}`, patch),
    onSuccess: (next) => {
      setErrors({});
      setValues(valuesOf(next));
      onSaved(next);
      toast.show({ message: t('media.details.saved'), level: 'success' });
    },
    onError: (error) => {
      if (isApiError(error) && error.status === 422) {
        const fieldErrors: Partial<Record<FieldName, string>> = {};
        for (const detail of error.details) {
          const name = FIELDS.find((f) => f === detail.path);
          if (name) fieldErrors[name] = detail.message;
        }
        setErrors(fieldErrors);
      }
    },
  });

  const set = (name: FieldName, value: string) => {
    const next = { ...values, [name]: value };
    setValues(next);
    onDirty(FIELDS.some((f) => next[f] !== saved[f]));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (changed.length === 0 || !canEdit) return;
    setSubmitCount((n) => n + 1);
    save.mutate(Object.fromEntries(changed.map((name) => [name, values[name]])));
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast.show({ message: t('media.details.url_copied'), level: 'success' });
    } catch {
      const input = document.getElementById(`${FORM_ID}-url`);
      if (input instanceof HTMLInputElement) {
        input.focus();
        input.select();
      }
      toast.show({ message: t('media.details.copy_failed'), level: 'warning' });
    }
  };

  const fieldErrors: FormError[] = FIELDS.flatMap((name) => {
    const message = errors[name];
    return message ? [{ fieldId: `${FORM_ID}-${name}`, message: t('media.details.field_error', { field: fieldLabel(name), error: message }) }] : [];
  });
  const usage = media.usage ?? [];
  const sizes = Object.entries(media.sizes);
  const missingAlt = media.kind === 'image' && values.alt.trim() === '';

  return (
    <div className={styles.details}>
      <div className={styles.previewPane}>
        <Preview media={media} />
      </div>
      <div className={styles.infoPane}>
        <dl className={styles.facts}>
          <dt>{t('media.details.file_name')}</dt>
          <dd>{media.originalName}</dd>
          <dt>{t('media.details.file_type')}</dt>
          <dd>{media.mime}</dd>
          <dt>{t('media.details.file_size')}</dt>
          <dd>{formatBytes(media.filesize)}</dd>
          {media.width !== null && media.height !== null ? (
            <>
              <dt>{t('media.details.dimensions')}</dt>
              <dd>{t('media.details.dimensions_value', { width: media.width, height: media.height })}</dd>
            </>
          ) : null}
          <dt>{t('media.details.uploaded')}</dt>
          <dd>{formatDate(media.createdAt, 'medium')}</dd>
        </dl>

        <section className={styles.usage} aria-labelledby={`${FORM_ID}-usage`}>
          <h3 id={`${FORM_ID}-usage`} className={styles.subheading}>
            {usage.length > 0 ? t('media.details.used_in', { count: usage.length }) : t('media.details.not_used')}
          </h3>
          {usage.length > 0 ? (
            <ul className={styles.usageList}>
              {usage.map((u) => (
                <li key={u.postId}>
                  <AdminLink to={`/edit/${u.postId}`}>{u.title.trim() || t('media.details.untitled_post', { id: u.postId })}</AdminLink>
                </li>
              ))}
            </ul>
          ) : null}
        </section>

        <form id={FORM_ID} className={styles.form} noValidate onSubmit={submit}>
          {save.isError && fieldErrors.length === 0 ? <Notice level="error">{errorText(save.error, t)}</Notice> : null}
          <ErrorSummary errors={fieldErrors} submitCount={submitCount} />
          {media.kind === 'image' ? (
            <>
              {missingAlt ? (
                <Notice level="warning" title={t('media.details.alt_missing_title')}>
                  <p>{t('media.details.alt_missing_text')}</p>
                  {canEdit ? (
                    <Button size="small" onClick={() => altRef.current?.focus()}>
                      {t('media.details.alt_add')}
                    </Button>
                  ) : null}
                </Notice>
              ) : null}
              <Field label={t('media.details.alt')} help={t('media.details.alt_help')} error={errors.alt} id={`${FORM_ID}-alt`}>
                <TextInput ref={altRef} value={values.alt} maxLength={500} readOnly={!canEdit} onChange={(e) => set('alt', e.target.value)} />
              </Field>
            </>
          ) : null}
          <Field label={t('media.details.title')} error={errors.title} id={`${FORM_ID}-title`}>
            <TextInput value={values.title} maxLength={200} readOnly={!canEdit} onChange={(e) => set('title', e.target.value)} />
          </Field>
          <Field label={t('media.details.caption')} error={errors.caption} id={`${FORM_ID}-caption`}>
            <TextArea rows={2} value={values.caption} maxLength={2000} readOnly={!canEdit} onChange={(e) => set('caption', e.target.value)} />
          </Field>
          <Field label={t('media.details.description')} error={errors.description} id={`${FORM_ID}-description`}>
            <TextArea rows={3} value={values.description} maxLength={10000} readOnly={!canEdit} onChange={(e) => set('description', e.target.value)} />
          </Field>
          <Field label={t('media.details.url')} id={`${FORM_ID}-url`}>
            <TextInput value={url} readOnly onFocus={(e) => e.target.select()} />
          </Field>
          <div>
            <Button size="small" onClick={() => void copy()}>
              <Copy size={14} aria-hidden="true" focusable="false" />
              {t('media.details.copy_url')}
            </Button>
          </div>
        </form>

        {sizes.length > 0 ? (
          <section className={styles.sizes} aria-labelledby={`${FORM_ID}-sizes`}>
            <h3 id={`${FORM_ID}-sizes`} className={styles.subheading}>
              {t('media.details.sizes')}
            </h3>
            <ul className={styles.sizeList}>
              {sizes.map(([name, size]) => (
                <li key={name}>
                  <a href={size.url} target="_blank" rel="noopener noreferrer">
                    {(CORE_SIZES as readonly string[]).includes(name)
                      ? // i18n-keys: media.details.size_thumbnail media.details.size_medium media.details.size_large media.details.size_xlarge
                        t(`media.details.size_${name}`)
                      : name}
                  </a>{' '}
                  <span className={styles.muted}>{t('media.details.dimensions_value', { width: size.width, height: size.height })}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </div>
  );
}

export interface MediaDetailsProps {
  mediaId: number;
  onClose(): void;
  onDelete(media: Media): void;
}

/** The details dialog for one item, loaded with its usage (GET /api/v1/media/:id). */
export function MediaDetails({ mediaId, onClose, onDelete }: MediaDetailsProps) {
  const { t } = useI18n();
  const can = useCan();
  const queryClient = useQueryClient();
  const [dirty, setDirty] = useState(false);
  const item = useQuery({
    queryKey: [...MEDIA_QUERY_KEY, 'item', mediaId],
    queryFn: ({ signal }) => api.get<Media>(`/media/${mediaId}`, { signal }),
  });
  const media = item.data;
  const canEdit = media ? can('edit_media', { authorId: media.authorId }) : false;
  const canDelete = media ? can('delete_media', { authorId: media.authorId }) : false;
  const saving = useIsMutating({ mutationKey: saveKey(mediaId) }) > 0;

  return (
    <Modal
      open
      onClose={onClose}
      size="large"
      closeOnBackdrop={!dirty}
      title={media ? t('media.details.heading', { name: mediaName(media) }) : t('media.details.heading_loading')}
      footer={
        media ? (
          <>
            {canDelete ? (
              <Button variant="danger" className={styles.deleteButton} onClick={() => onDelete(media)}>
                {t('media.delete.button')}
              </Button>
            ) : null}
            <Button onClick={onClose}>{dirty ? t('media.details.discard') : t('media.details.close')}</Button>
            {canEdit ? (
              <Button type="submit" form={FORM_ID} variant="primary" disabled={!dirty} busy={saving}>
                {t('media.details.save')}
              </Button>
            ) : null}
          </>
        ) : undefined
      }
    >
      {item.isPending ? (
        <Spinner />
      ) : item.isError ? (
        <Notice level="error">{errorText(item.error, t)}</Notice>
      ) : (
        <DetailsForm
          key={item.data.id}
          media={item.data}
          onDirty={setDirty}
          onSaved={(next) => {
            setDirty(false);
            queryClient.setQueryData([...MEDIA_QUERY_KEY, 'item', mediaId], next);
            void queryClient.invalidateQueries({ queryKey: MEDIA_QUERY_KEY, predicate: (q) => q.queryKey[1] !== 'item' });
          }}
        />
      )}
    </Modal>
  );
}
