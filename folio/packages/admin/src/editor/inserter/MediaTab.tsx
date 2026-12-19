// The library's Media tab (PLAN 12.8): the media library from GET /api/v1/media, filtered by kind and search. A
// click inserts an image, video, audio or file block for the item; a pointer drag (`med:<id>`) drops it on the
// canvas. Upload adds files to the library, attached to this post.
import type { Media } from '@folio/shared/hooks';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { api, isApiError } from '../../app/api';
import { useT } from '../../app/i18n';
import { Button, EmptyState, Notice, Pagination, SearchBox, Select, Spinner, useAnnounce } from '../../ui';
import { uploadMedia } from '../dnd/files';
import { useMediaDrag } from '../dnd/hooks';
import { useEditor } from '../store/context';
import { useDocState } from '../store/selectors';
import { useSourceProps } from './BlockItem';
import { insertMedia } from './insert';
import styles from './Inserter.module.css';

export const MEDIA_PER_PAGE = 30;
const KINDS = ['image', 'video', 'audio', 'document'] as const;

interface MediaList {
  items: Media[];
  total: number;
  page: number;
  perPage: number;
}

function thumbnailOf(media: Media): string | null {
  const small = media.sizes['thumbnail'] ?? media.sizes['medium'];
  if (small) return small.url;
  return media.kind === 'image' ? media.url : null;
}

function nameOf(media: Media): string {
  return media.title.trim() || media.originalName;
}

function MediaItem({ media, onInsert }: { media: Media; onInsert(media: Media): void }) {
  const t = useT();
  const drag = useMediaDrag({ id: media.id, mime: media.mime, title: nameOf(media), alt: media.alt });
  const { ref, handlers } = useSourceProps(drag);
  const src = thumbnailOf(media);
  return (
    <button
      ref={ref}
      type="button"
      className={styles.mediaItem}
      data-fo-inserter-media={media.id}
      data-dragging={drag.isDragging || undefined}
      {...handlers}
      onClick={() => onInsert(media)}
    >
      {src !== null ? (
        <img className={styles.mediaThumb} src={src} alt="" loading="lazy" decoding="async" />
      ) : (
        <span className={styles.mediaThumb} aria-hidden="true">
          {media.mime.split('/')[1] ?? media.kind}
        </span>
      )}
      <span className={styles.mediaName}>{nameOf(media)}</span>
      {/* i18n-keys: shell.media.kind_image shell.media.kind_video shell.media.kind_audio shell.media.kind_document */}
      <span className="fo-visually-hidden">{t(`shell.media.kind_${media.kind}`)}</span>
    </button>
  );
}

export function MediaTab() {
  const t = useT();
  const editor = useEditor();
  const announce = useAnnounce();
  const queryClient = useQueryClient();
  const postId = useDocState((s) => s.postId);
  const [kind, setKind] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const list = useQuery({
    queryKey: ['media', 'editor-inserter', { kind, search, page }],
    queryFn: ({ signal }) =>
      api.get<MediaList>('/media', { query: { kind: kind || undefined, search: search || undefined, page, perPage: MEDIA_PER_PAGE }, signal }),
  });

  const onInsert = (media: Media) => {
    const id = insertMedia(editor, media);
    announce(id !== null ? t('editor.inserter.media_inserted', { name: nameOf(media) }) : t('editor.inserter.media_not_allowed', { name: nameOf(media) }));
  };

  const onFiles = async (files: FileList | null) => {
    if (files === null || files.length === 0) return;
    setUploading(true);
    setUploadError(null);
    let done = 0;
    try {
      for (const file of Array.from(files)) {
        await uploadMedia(file, { attachTo: postId });
        done += 1;
      }
      announce(t('editor.inserter.uploaded', { count: done }));
    } catch (error) {
      setUploadError(isApiError(error) && error.message !== '' ? error.message : t('editor.inserter.upload_failed'));
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
      setPage(1);
      await queryClient.invalidateQueries({ queryKey: ['media'] });
    }
  };

  return (
    <div className={styles.tab}>
      <div className={styles.filters}>
        <SearchBox
          label={t('shell.media.search')}
          value={search}
          onChange={(next) => {
            setSearch(next);
            setPage(1);
          }}
          className={styles.search}
        />
        <Select
          aria-label={t('shell.media.kind')}
          value={kind}
          placeholder={t('shell.media.kind_all')}
          options={KINDS.map((k) => ({ value: k, label: t(`shell.media.kind_${k}`) }))}
          onChange={(event) => {
            setKind(event.target.value);
            setPage(1);
          }}
        />
        {editor.can('upload_files') ? (
          <>
            <input
              ref={fileInput}
              type="file"
              multiple
              hidden
              tabIndex={-1}
              aria-hidden="true"
              onChange={(event) => void onFiles(event.target.files)}
            />
            <Button size="small" busy={uploading} onClick={() => fileInput.current?.click()}>
              <Upload size={16} aria-hidden="true" focusable="false" />
              {t('editor.inserter.upload')}
            </Button>
          </>
        ) : null}
      </div>
      {uploadError !== null ? (
        <Notice level="error" onDismiss={() => setUploadError(null)}>
          {uploadError}
        </Notice>
      ) : null}
      {list.isPending ? (
        <Spinner />
      ) : list.isError ? (
        <Notice level="error">{t('shell.media.load_error')}</Notice>
      ) : list.data.items.length === 0 ? (
        <EmptyState title={t('shell.media.empty')} headingLevel={3} />
      ) : (
        <>
          <ul className={styles.mediaGrid} aria-label={t('shell.media.items')}>
            {list.data.items.map((media) => (
              <li key={media.id}>
                <MediaItem media={media} onInsert={onInsert} />
              </li>
            ))}
          </ul>
          <Pagination page={page} perPage={MEDIA_PER_PAGE} total={list.data.total} onPage={setPage} />
        </>
      )}
    </div>
  );
}
