// The media picker of the editor, the blocks and SchemaForm's media field (PLAN 12.4, 13.1, 13.6): a dialog with a
// Library tab (search, a kind filter, pages of items, one or many chosen) and an Upload tab (drop or choose files,
// with progress). It hands back the chosen items in the Media shape of 7.3.
import type { Media, MediaKind } from '@folio/shared/hooks';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { useId, useState } from 'react';
import { api } from '../../app/api';
import { errorText } from '../../app/errors';
import { useT } from '../../app/i18n';
import { Button } from '../Button';
import { EmptyState } from '../EmptyState';
import { Modal } from '../Modal';
import { Notice } from '../Notice';
import { Pagination } from '../Pagination';
import type { MediaPickerProps as FieldMediaPickerProps } from '../schema-form/services';
import { SearchBox } from '../SearchBox';
import { Select } from '../Select';
import { Spinner } from '../Spinner';
import { Tabs } from '../Tabs';
import { FILTER_KINDS, MEDIA_QUERY_KEY, mediaName, type MediaList } from './media';
import styles from './MediaPicker.module.css';
import { DropZone, MediaThumb, UploadList } from './parts';
import { useMediaUploads, type UploadItem } from './useMediaUploads';

/** Items per page of the Library tab. */
export const PICKER_PER_PAGE = 30;

export type MediaPickerTab = 'library' | 'upload';

/**
 * The props SchemaForm's media field passes (so the picker can be registered with FieldServicesProvider), plus
 * what the editor adds: the post new uploads belong to, and the tab to open on.
 */
export interface MediaPickerProps extends FieldMediaPickerProps {
  /** Uploads are attached to this post (`attachTo`). */
  attachTo?: number | null;
  /** Default 'library'. */
  initialTab?: MediaPickerTab;
}

function accepts(kinds: readonly MediaKind[] | undefined, media: Media): boolean {
  return !kinds || kinds.length === 0 || kinds.includes(media.kind);
}

interface LibraryProps {
  kinds: readonly MediaKind[] | undefined;
  multiple: boolean;
  picked: ReadonlyMap<number, Media>;
  onToggle(media: Media): void;
  onUpload(): void;
}

function Library({ kinds, multiple, picked, onToggle, onUpload }: LibraryProps) {
  const t = useT();
  const groupName = useId();
  const choices = kinds && kinds.length > 0 ? kinds.filter((k) => k !== 'other') : FILTER_KINDS;
  const [kind, setKind] = useState<string>(kinds?.length === 1 ? (kinds[0] ?? '') : '');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const kindQuery: readonly MediaKind[] | undefined = kind !== '' ? [kind as MediaKind] : kinds && kinds.length > 0 ? kinds : undefined;
  const list = useQuery({
    queryKey: [...MEDIA_QUERY_KEY, 'picker', { kind: kindQuery ?? null, search, page }],
    queryFn: ({ signal }) =>
      api.get<MediaList>('/media', {
        query: { kind: kindQuery, search: search || undefined, page, perPage: PICKER_PER_PAGE },
        signal,
      }),
    placeholderData: keepPreviousData,
  });

  return (
    <div className={styles.library}>
      <div className={styles.filters}>
        <SearchBox
          label={t('media.picker.search')}
          value={search}
          onChange={(next) => {
            setSearch(next);
            setPage(1);
          }}
        />
        {choices.length > 1 ? (
          <Select
            aria-label={t('media.library.filter_kind')}
            value={kind}
            placeholder={t('media.library.kind_all')}
            // i18n-keys: media.library.kind_image media.library.kind_video media.library.kind_audio media.library.kind_document
            options={choices.map((k) => ({ value: k, label: t(`media.library.kind_${k}`) }))}
            onChange={(event) => {
              setKind(event.target.value);
              setPage(1);
            }}
          />
        ) : null}
      </div>
      {list.isPending ? (
        <Spinner />
      ) : list.isError ? (
        <Notice level="error">{errorText(list.error, t)}</Notice>
      ) : list.data.items.length === 0 ? (
        search !== '' || kind !== '' ? (
          <EmptyState title={t('media.library.no_match')} headingLevel={3} />
        ) : (
          <EmptyState
            title={t('media.library.empty')}
            headingLevel={3}
            action={
              <Button variant="primary" onClick={onUpload}>
                {t('media.picker.go_upload')}
              </Button>
            }
          >
            <p>{t('media.library.empty_text')}</p>
          </EmptyState>
        )
      ) : (
        <>
          <fieldset className={styles.gridSet} aria-busy={list.isFetching || undefined}>
            <legend className="fo-visually-hidden">{multiple ? t('media.picker.choose_many') : t('media.picker.choose_one')}</legend>
            <ul className={styles.grid}>
              {list.data.items.map((media) => {
                const inputId = `${groupName}-${media.id}`;
                const isPicked = picked.has(media.id);
                return (
                  <li key={media.id} className={styles.gridItem}>
                    <input
                      id={inputId}
                      type={multiple ? 'checkbox' : 'radio'}
                      name={groupName}
                      className={styles.gridInput}
                      checked={isPicked}
                      onChange={() => onToggle(media)}
                      onClick={(event) => {
                        // A second click on the chosen radio clears it, as the checkbox does.
                        if (!multiple && isPicked) {
                          event.preventDefault();
                          onToggle(media);
                        }
                      }}
                    />
                    <label htmlFor={inputId} className={styles.gridLabel}>
                      <MediaThumb media={media} />
                      <span className={styles.gridName}>{mediaName(media)}</span>
                      {isPicked ? (
                        <span className={styles.pickedMark} aria-hidden="true">
                          <Check size={16} focusable="false" />
                        </span>
                      ) : null}
                    </label>
                  </li>
                );
              })}
            </ul>
          </fieldset>
          <Pagination
            page={page}
            perPage={PICKER_PER_PAGE}
            total={list.data.total}
            onPage={setPage}
            label={t('media.picker.pagination')}
          />
        </>
      )}
    </div>
  );
}

/**
 * The media picker dialog. A finished upload is chosen at once (added in multiple mode, the only choice
 * otherwise) when its kind is one the caller accepts.
 */
export function MediaPicker({
  open,
  onClose,
  onSelect,
  accept,
  multiple = false,
  title,
  attachTo = null,
  initialTab = 'library',
}: MediaPickerProps) {
  const t = useT();
  const [tab, setTab] = useState<MediaPickerTab>(initialTab);
  const [picked, setPicked] = useState<ReadonlyMap<number, Media>>(new Map());

  const toggle = (media: Media) => {
    setPicked((prev) => {
      const next = new Map(multiple ? prev : []);
      if (prev.has(media.id)) next.delete(media.id);
      else next.set(media.id, media);
      return next;
    });
  };

  const uploads = useMediaUploads({
    attachTo,
    onUploaded: (media) => {
      if (!accepts(accept, media)) return;
      setPicked((prev) => {
        const next = new Map(multiple ? prev : []);
        next.set(media.id, media);
        return next;
      });
    },
  });

  const renderDone = (item: UploadItem) => {
    const media = item.media;
    if (!media) return null;
    if (!accepts(accept, media)) return <p className={styles.uploadWarning}>{t('media.picker.wrong_kind')}</p>;
    return picked.has(media.id) ? (
      <p className={styles.uploadChosen}>
        <Check size={14} aria-hidden="true" focusable="false" /> {t('media.picker.uploaded_chosen')}
      </p>
    ) : null;
  };

  const count = picked.size;
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="large"
      closeOnBackdrop={!uploads.busy}
      title={title ? t('media.picker.title_for', { field: title }) : t('media.picker.title')}
      footer={
        <>
          <span className={styles.pickedCount}>
            {count > 0 ? t('media.picker.chosen', { count }) : null}
          </span>
          <Button onClick={onClose}>{t('shell.dialog.cancel')}</Button>
          <Button variant="primary" disabled={count === 0} onClick={() => onSelect([...picked.values()])}>
            {multiple ? t('media.picker.select_n', { count }) : t('media.picker.select')}
          </Button>
        </>
      }
    >
      <Tabs
        label={t('media.picker.tabs')}
        selected={tab}
        onSelect={(id) => setTab(id === 'upload' ? 'upload' : 'library')}
        tabs={[
          {
            id: 'library',
            label: t('media.picker.tab_library'),
            content: <Library kinds={accept} multiple={multiple} picked={picked} onToggle={toggle} onUpload={() => setTab('upload')} />,
          },
          {
            id: 'upload',
            label: t('media.picker.tab_upload'),
            content: (
              <div className={styles.uploadTab}>
                <DropZone onFiles={uploads.add} accept={accept} multiple={multiple} />
                <UploadList uploads={uploads} renderDone={renderDone} />
              </div>
            ),
          },
        ]}
      />
    </Modal>
  );
}
