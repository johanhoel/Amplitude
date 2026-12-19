// The media field of 9.5: media ids, chosen in the media picker. The picker is the screen's own (W5 registers it
// through FieldServicesProvider) or the small library dialog below.
import type { Media, MediaKind } from '@folio/shared/hooks';
import { useQuery } from '@tanstack/react-query';
import { File, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { api } from '../../app/api';
import { Button } from '../Button';
import { EmptyState } from '../EmptyState';
import { FieldSet } from '../Field';
import { IconButton } from '../IconButton';
import { Modal } from '../Modal';
import { Notice } from '../Notice';
import { Pagination } from '../Pagination';
import { SearchBox } from '../SearchBox';
import { Select } from '../Select';
import { Spinner } from '../Spinner';
import { useFormContext } from './context';
import styles from './SchemaForm.module.css';
import { useFieldServices, type MediaPickerProps } from './services';

const LIBRARY_PER_PAGE = 24;
const KINDS: readonly MediaKind[] = ['image', 'video', 'audio', 'document'];

interface MediaList {
  items: Media[];
  total: number;
  page: number;
  perPage: number;
}

function idsOf(value: unknown): number[] {
  if (Array.isArray(value)) return value.filter((v): v is number => typeof v === 'number' && Number.isInteger(v));
  return typeof value === 'number' && Number.isInteger(value) ? [value] : [];
}

function thumbnailOf(media: Media): string | null {
  const small = media.sizes['thumbnail'] ?? media.sizes['medium'];
  if (small) return small.url;
  return media.kind === 'image' ? media.url : null;
}

function nameOf(media: Media): string {
  return media.title.trim() || media.originalName;
}

function MediaThumb({ media }: { media: Media }) {
  const src = thumbnailOf(media);
  return src ? (
    <img className={styles.mediaThumb} src={src} alt="" loading="lazy" decoding="async" />
  ) : (
    <span className={styles.mediaThumb}>
      <File size={24} aria-hidden="true" focusable="false" />
    </span>
  );
}

export interface MediaFieldProps {
  id: string;
  label: ReactNode;
  help: string | undefined;
  error: string | null;
  required: boolean;
  accept: readonly MediaKind[] | undefined;
  multiple: boolean;
  value: unknown;
  disabled: boolean;
  onChange(value: number | number[] | null): void;
}

export function MediaField({ id, label, help, error, required, accept, multiple, value, disabled, onChange }: MediaFieldProps) {
  const { adminT: t } = useFormContext();
  const services = useFieldServices();
  const Picker = services.MediaPicker ?? MediaLibraryDialog;
  const [open, setOpen] = useState(false);
  const ids = idsOf(value);
  const chosen = useQuery({
    queryKey: ['media', 'ids', ids],
    queryFn: ({ signal }) => api.get<MediaList>('/media', { query: { ids, perPage: ids.length }, signal }),
    enabled: ids.length > 0,
  });
  const byId = new Map((chosen.data?.items ?? []).map((m) => [m.id, m]));

  const remove = (mediaId: number) => {
    if (!multiple) onChange(null);
    else onChange(ids.filter((v) => v !== mediaId));
  };

  return (
    <FieldSet legend={label} help={help} error={error} required={required} id={`${id}-group`}>
      {ids.length > 0 ? (
        <ul className={styles.mediaChosen}>
          {ids.map((mediaId) => {
            const media = byId.get(mediaId);
            const name = media ? nameOf(media) : chosen.isPending ? t('shell.loading') : t('shell.media.missing', { id: mediaId });
            return (
              <li key={mediaId} className={styles.mediaItem}>
                {media ? <MediaThumb media={media} /> : <span className={styles.mediaThumb} />}
                <span className={styles.mediaName}>{name}</span>
                {disabled ? null : (
                  <IconButton icon={X} iconSize={16} label={t('shell.media.remove', { name })} onClick={() => remove(mediaId)} />
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className={styles.mediaNone}>{t('shell.media.none')}</p>
      )}
      <div>
        <Button id={id} disabled={disabled} onClick={() => setOpen(true)}>
          {ids.length > 0 && !multiple ? t('shell.media.change') : multiple && ids.length > 0 ? t('shell.media.add') : t('shell.media.choose')}
        </Button>
      </div>
      {open ? (
        <Picker
          open={open}
          onClose={() => setOpen(false)}
          accept={accept}
          multiple={multiple}
          title={typeof label === 'string' ? label : undefined}
          onSelect={(media) => {
            setOpen(false);
            const picked = media.map((m) => m.id);
            if (!multiple) onChange(picked[0] ?? null);
            else onChange([...ids, ...picked.filter((p) => !ids.includes(p))]);
          }}
        />
      ) : null}
    </FieldSet>
  );
}

/** The small library dialog: search, a kind filter, pages of items, and one or more chosen. */
export function MediaLibraryDialog({ open, onClose, onSelect, accept, multiple = false, title }: MediaPickerProps) {
  const { adminT: t } = useFormContext();
  const kinds = accept && accept.length > 0 ? accept : KINDS;
  const [kind, setKind] = useState<string>(kinds.length === 1 ? (kinds[0] ?? '') : '');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [picked, setPicked] = useState<Map<number, Media>>(new Map());
  const list = useQuery({
    queryKey: ['media', 'library', { kind: kind || kinds, search, page }],
    queryFn: ({ signal }) =>
      api.get<MediaList>('/media', {
        query: { kind: kind || (accept ? kinds : undefined), search: search || undefined, page, perPage: LIBRARY_PER_PAGE },
        signal,
      }),
    enabled: open,
  });

  const toggle = (media: Media) => {
    setPicked((prev) => {
      const next = new Map(multiple ? prev : []);
      if (prev.has(media.id)) next.delete(media.id);
      else next.set(media.id, media);
      return next;
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="large"
      title={title ? t('shell.media.choose_for', { field: title }) : t('shell.media.choose_title')}
      footer={
        <>
          <Button onClick={onClose}>{t('shell.dialog.cancel')}</Button>
          <Button variant="primary" disabled={picked.size === 0} onClick={() => onSelect([...picked.values()])}>
            {multiple ? t('shell.media.select_n', { count: picked.size }) : t('shell.media.select')}
          </Button>
        </>
      }
    >
      <div className={styles.libraryFilters}>
        <SearchBox
          label={t('shell.media.search')}
          value={search}
          onChange={(next) => {
            setSearch(next);
            setPage(1);
          }}
        />
        {kinds.length > 1 ? (
          <Select
            aria-label={t('shell.media.kind')}
            value={kind}
            placeholder={t('shell.media.kind_all')}
            // i18n-keys: shell.media.kind_image shell.media.kind_video shell.media.kind_audio shell.media.kind_document
            options={kinds.map((k) => ({ value: k, label: t(`shell.media.kind_${k}`) }))}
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
        <Notice level="error">{t('shell.media.load_error')}</Notice>
      ) : list.data.items.length === 0 ? (
        <EmptyState title={t('shell.media.empty')} headingLevel={3} />
      ) : (
        <>
          <ul className={styles.library} aria-label={t('shell.media.items')}>
            {list.data.items.map((media) => {
              const inputId = `fo-media-${media.id}`;
              return (
                <li key={media.id} className={styles.libraryItem}>
                  <input
                    id={inputId}
                    type={multiple ? 'checkbox' : 'radio'}
                    name="fo-media-library"
                    className={styles.libraryInput}
                    checked={picked.has(media.id)}
                    onChange={() => toggle(media)}
                  />
                  <label htmlFor={inputId} className={styles.libraryLabel}>
                    <MediaThumb media={media} />
                    <span className={styles.mediaName}>{nameOf(media)}</span>
                  </label>
                </li>
              );
            })}
          </ul>
          <Pagination page={page} perPage={LIBRARY_PER_PAGE} total={list.data.total} onPage={setPage} />
        </>
      )}
    </Modal>
  );
}
