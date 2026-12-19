// The featured image of the document panel (PLAN 12.9): the chosen image with Replace and Remove, or a button
// that opens the media picker (Library and Upload tabs; uploads are attached to the post).
import type { Media } from '@folio/shared/hooks';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api } from '../../app/api';
import { useT } from '../../app/i18n';
import { Button, Notice, Spinner } from '../../ui';
import { MediaPicker, mediaName, previewUrl } from '../../ui/MediaPicker';
import { useEditor } from '../store/context';
import { useDocState } from '../store/selectors';
import styles from './Document.module.css';

export function FeaturedImage() {
  const editor = useEditor();
  const t = useT();
  const postId = useDocState((s) => s.postId);
  const mediaId = useDocState((s) => s.fields.featuredMediaId);
  const [picking, setPicking] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  const media = useQuery({
    queryKey: ['media', 'item', mediaId],
    enabled: mediaId !== null,
    staleTime: 60_000,
    queryFn: ({ signal }) => api.get<Media>(`/media/${mediaId ?? 0}`, { signal }),
  });

  const choose = (list: Media[]) => {
    const first = list[0];
    setPicking(false);
    if (first !== undefined) editor.actions.setFields({ featuredMediaId: first.id });
  };

  const url = media.data ? previewUrl(media.data) : null;
  return (
    <div className={styles.fields}>
      {mediaId === null ? (
        <Button ref={opener} variant="secondary" onClick={() => setPicking(true)}>
          {t('editor.document.featured_set')}
        </Button>
      ) : (
        <>
          {media.isPending ? <Spinner label={t('editor.document.featured_loading')} /> : null}
          {media.isError ? <Notice level="warning">{t('editor.document.featured_missing')}</Notice> : null}
          {media.data && url !== null ? (
            <img
              className={styles.featured}
              src={url}
              alt={media.data.alt !== '' ? t('editor.document.featured_alt', { alt: media.data.alt }) : t('editor.document.featured_named', { name: mediaName(media.data) })}
              width={media.data.width ?? undefined}
              height={media.data.height ?? undefined}
            />
          ) : null}
          <div className={styles.row}>
            <Button ref={opener} variant="secondary" size="small" onClick={() => setPicking(true)}>
              {t('editor.document.featured_replace')}
            </Button>
            <Button variant="tertiary" size="small" onClick={() => editor.actions.setFields({ featuredMediaId: null })}>
              {t('editor.document.featured_remove')}
            </Button>
          </div>
        </>
      )}
      {picking ? (
        <MediaPicker
          open
          title={t('editor.document.featured_title')}
          accept={['image']}
          attachTo={postId}
          onClose={() => setPicking(false)}
          onSelect={choose}
        />
      ) : null}
    </div>
  );
}
