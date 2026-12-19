// The media library (PLAN 13.6): grid and list views, a type filter and search, upload by a drop anywhere on the
// screen or by the button with per-file progress, and the details dialog. Bulk actions, the month, "Unattached" and
// "Used in" filters, the focal point and Edit image come in P2 (18.5).
import type { Media, MediaKind } from '@folio/shared/hooks';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { LayoutGrid, List } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { api } from '../../app/api';
import { errorText } from '../../app/errors';
import { useI18n } from '../../app/i18n';
import { useCan } from '../../app/session';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { ListTable, type ListColumn, type ListRowAction } from '../../ui/ListTable';
import {
  FILTER_KINDS,
  FileButton,
  MEDIA_QUERY_KEY,
  MediaThumb,
  UploadList,
  dragHasFiles,
  fileExtension,
  mediaName,
  useFormatBytes,
  useMediaUploads,
  type MediaList,
} from '../../ui/MediaPicker';
import { Notice } from '../../ui/Notice';
import { Pagination, useClampPage } from '../../ui/Pagination';
import { SearchBox } from '../../ui/SearchBox';
import { Select } from '../../ui/Select';
import { Spinner } from '../../ui/Spinner';
import styles from './Media.module.css';
import { MediaDetails } from './MediaDetails';
import { useDeleteMedia } from './useDeleteMedia';

/** Items per page in both views, so a page number means the same items in each. */
export const MEDIA_PER_PAGE = 40;

type ViewMode = 'grid' | 'list';

function pageOf(raw: string | null): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

function idOf(raw: string | null): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** Files dropped anywhere on the screen upload, with an overlay while they are over it (13.6). */
function useScreenDrop(onFiles: (files: File[]) => void): boolean {
  const [over, setOver] = useState(false);
  const latest = useRef(onFiles);
  useEffect(() => {
    latest.current = onFiles;
  });
  useEffect(() => {
    let depth = 0;
    const enter = (event: DragEvent) => {
      if (!dragHasFiles(event)) return;
      event.preventDefault();
      depth += 1;
      setOver(true);
    };
    const overHandler = (event: DragEvent) => {
      if (!dragHasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    };
    const leave = (event: DragEvent) => {
      if (!dragHasFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setOver(false);
    };
    const drop = (event: DragEvent) => {
      if (!dragHasFiles(event)) return;
      event.preventDefault();
      depth = 0;
      setOver(false);
      const files = Array.from(event.dataTransfer?.files ?? []);
      if (files.length > 0) latest.current(files);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', overHandler);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', overHandler);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, []);
  return over;
}

export function MediaScreen() {
  const { t, formatDate } = useI18n();
  const can = useCan();
  const formatBytes = useFormatBytes();
  const [params, setParams] = useSearchParams();
  const view: ViewMode = params.get('view') === 'list' ? 'list' : 'grid';
  const kindParam = params.get('kind') ?? '';
  const kind = (FILTER_KINDS as readonly string[]).includes(kindParam) ? (kindParam as MediaKind) : null;
  const search = params.get('search') ?? '';
  const page = pageOf(params.get('page'));
  const openId = idOf(params.get('item'));
  const headingRef = useRef<HTMLHeadingElement>(null);
  const deleter = useDeleteMedia();
  const uploads = useMediaUploads();
  const dropping = useScreenDrop(uploads.add);
  const canUpload = can('upload_files');

  const setQuery = (patch: Record<string, string | null>) => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(patch)) {
          if (value === null || value === '') next.delete(key);
          else next.set(key, value);
        }
        return next;
      },
      { replace: true },
    );
  };

  const query = { kind: kind ?? undefined, search: search || undefined, page, perPage: MEDIA_PER_PAGE };
  const list = useQuery({
    queryKey: [...MEDIA_QUERY_KEY, 'library', query],
    queryFn: ({ signal }) => api.get<MediaList>('/media', { query, signal }),
    placeholderData: keepPreviousData,
  });

  const open = (media: Pick<Media, 'id'>) => setQuery({ item: String(media.id) });
  const close = () => setQuery({ item: null });

  /** After an item leaves the list, focus goes to the heading instead of being lost with it. */
  const keepFocus = () => {
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active === null || active === document.body || !active.isConnected) headingRef.current?.focus();
    });
  };
  const askDelete = (media: Media) =>
    deleter.request(media, () => {
      if (openId === media.id) close();
      keepFocus();
    });

  const items = list.data?.items ?? [];
  const total = list.data?.total ?? 0;
  const filtered = kind !== null || search !== '';
  const toPage = (next: number) => setQuery({ page: next > 1 ? String(next) : null });
  useClampPage(page, MEDIA_PER_PAGE, list.data && !list.isPlaceholderData ? list.data.total : undefined, toPage);

  const columns: ListColumn<Media>[] = [
    {
      key: 'file',
      label: t('media.library.col_file'),
      primary: true,
      render: (media) => (
        <span className={styles.fileCell}>
          <MediaThumb media={media} className={styles.listThumb} />
          <span className={styles.fileNames}>
            <button type="button" className={styles.linkButton} onClick={() => open(media)}>
              {mediaName(media)}
            </button>
            {media.title.trim() !== '' && media.title.trim() !== media.originalName ? (
              <span className={styles.muted}>{media.originalName}</span>
            ) : null}
          </span>
        </span>
      ),
    },
    {
      key: 'type',
      label: t('media.library.col_type'),
      // i18n-keys: media.library.kind_one_image media.library.kind_one_video media.library.kind_one_audio
      // i18n-keys: media.library.kind_one_document media.library.kind_one_other
      render: (media) => fileExtension(media.originalName) || t(`media.library.kind_one_${media.kind}`),
    },
    { key: 'size', label: t('media.library.col_size'), render: (media) => formatBytes(media.filesize) },
    { key: 'date', label: t('media.library.col_date'), render: (media) => formatDate(media.createdAt, 'medium') },
  ];

  const rowActions = (media: Media): ListRowAction[] => {
    const out: ListRowAction[] = [
      { id: 'details', label: t('media.library.edit_details'), onSelect: () => open(media) },
      { id: 'view', label: t('media.library.view_file'), onSelect: () => void window.open(media.url, '_blank', 'noopener') },
    ];
    if (can('delete_media', { authorId: media.authorId })) {
      out.push({ id: 'delete', label: t('media.delete.button'), danger: true, onSelect: () => askDelete(media) });
    }
    return out;
  };

  const emptyLibrary = (
    <EmptyState
      title={t('media.library.empty')}
      action={
        canUpload ? <FileButton variant="primary" label={t('media.upload.select_files')} onFiles={uploads.add} /> : undefined
      }
    >
      <p>{t('media.library.empty_text')}</p>
    </EmptyState>
  );

  return (
    <div className={styles.screen}>
      <div className={styles.header}>
        <h1 ref={headingRef} tabIndex={-1} className={styles.heading}>
          {t('shell.screen.media')}
        </h1>
        {canUpload ? <FileButton variant="primary" label={t('media.library.add_new')} onFiles={uploads.add} /> : null}
      </div>
      {canUpload ? <p className={styles.dropHint}>{t('media.library.drop_hint')}</p> : null}

      <UploadList
        uploads={uploads}
        renderDone={(item) =>
          item.media ? (
            <Button size="small" variant="tertiary" onClick={() => item.media && open(item.media)}>
              {t('media.upload.edit_details', { name: item.name })}
            </Button>
          ) : null
        }
      />

      <div className={styles.toolbar}>
        <div className={styles.viewSwitch} role="group" aria-label={t('media.library.view_label')}>
          <Button
            size="small"
            variant="tertiary"
            className={styles.viewButton}
            aria-pressed={view === 'grid'}
            onClick={() => setQuery({ view: null })}
          >
            <LayoutGrid size={16} aria-hidden="true" focusable="false" />
            {t('media.library.view_grid')}
          </Button>
          <Button
            size="small"
            variant="tertiary"
            className={styles.viewButton}
            aria-pressed={view === 'list'}
            onClick={() => setQuery({ view: 'list' })}
          >
            <List size={16} aria-hidden="true" focusable="false" />
            {t('media.library.view_list')}
          </Button>
        </div>
        <Select
          aria-label={t('media.library.filter_kind')}
          value={kind ?? ''}
          placeholder={t('media.library.kind_all')}
          // i18n-keys: media.library.kind_image media.library.kind_video media.library.kind_audio media.library.kind_document
          options={FILTER_KINDS.map((k) => ({ value: k, label: t(`media.library.kind_${k}`) }))}
          onChange={(event) => setQuery({ kind: event.target.value, page: null })}
          className={styles.kindSelect}
        />
        <SearchBox label={t('media.library.search')} value={search} onChange={(next) => setQuery({ search: next, page: null })} />
      </div>

      {list.isError ? (
        <Notice level="error">
          <p>{errorText(list.error, t)}</p>
          <Button size="small" onClick={() => void list.refetch()}>
            {t('media.library.retry')}
          </Button>
        </Notice>
      ) : null}

      {view === 'list' ? (
        <ListTable<Media>
          caption={t('shell.screen.media')}
          columns={columns}
          rows={items}
          total={total}
          page={page}
          perPage={MEDIA_PER_PAGE}
          onPage={toPage}
          rowActions={rowActions}
          emptyText={filtered ? t('media.library.no_match') : t('media.library.empty')}
          loading={list.isFetching}
        />
      ) : list.isPending || (items.length === 0 && total > 0) ? (
        // Past the last page the list moves back to it (useClampPage); the library is not empty.
        <Spinner />
      ) : items.length === 0 ? (
        filtered ? (
          <EmptyState title={t('media.library.no_match')} />
        ) : (
          emptyLibrary
        )
      ) : (
        <section aria-labelledby="fo-media-grid-label" aria-busy={list.isFetching || undefined}>
          <h2 id="fo-media-grid-label" className="fo-visually-hidden">
            {t('media.library.items')}
          </h2>
          <ul className={styles.grid}>
            {items.map((media) => (
              <li key={media.id}>
                <button type="button" className={styles.gridButton} onClick={() => open(media)}>
                  <MediaThumb media={media} />
                  <span className={styles.gridName}>{mediaName(media)}</span>
                  {media.kind === 'image' && media.alt.trim() === '' ? (
                    <span className={styles.noAlt}>{t('media.library.no_alt')}</span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
          <Pagination page={page} perPage={MEDIA_PER_PAGE} total={total} onPage={toPage} label={t('media.library.pagination')} />
        </section>
      )}

      {dropping ? (
        <div className={styles.dropOverlay} aria-hidden="true">
          <p>{t('media.library.drop_now')}</p>
        </div>
      ) : null}

      {openId !== null ? <MediaDetails mediaId={openId} onClose={close} onDelete={askDelete} /> : null}
      {deleter.dialog}
    </div>
  );
}
