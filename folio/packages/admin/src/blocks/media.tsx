// Media for the edit modules (PLAN 12.4, 12.8, 13.6): a cache of library items by id (one GET /api/v1/media?ids
// request for the ids asked for in the same tick), the media picker, uploads into a block, and the placeholder an
// image, gallery, video, audio or file block shows until it has media.
import type { Media, MediaKind } from '@folio/shared/hooks';
import type { LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { api } from '../app/api';
import { useT } from '../app/i18n';
import { registerMediaDropTarget, setBlockUpload, uploadMedia, useBlockUpload, useFileOverPlaceholder, type UploadedMedia } from '../editor/dnd/files';
import { useEditor } from '../editor/store/context';
import { Button, IconButton, MediaLibraryDialog, useAnnounce, useFieldServices, type MediaPickerProps } from '../ui';
import { acceptAttribute } from '../ui/MediaPicker/media';
import { FormContext, type FormContextValue } from '../ui/schema-form/context';
import styles from './Blocks.module.css';
import { cx, keepKeys, type RootProps } from './common';

export type MediaEntry = { status: 'loading' } | { status: 'ready'; media: Media } | { status: 'missing' } | { status: 'error' };

const LOADING: MediaEntry = Object.freeze({ status: 'loading' });
/** GET /api/v1/media takes at most this many ids per page. */
const BATCH = 100;

const cache = createStore<Record<number, MediaEntry>>()(() => ({}));
const queued = new Set<number>();
let flushing = false;

function setEntries(entries: Record<number, MediaEntry>): void {
  cache.setState((all) => ({ ...all, ...entries }), true);
}

async function load(ids: number[]): Promise<void> {
  try {
    const list = await api.get<{ items: Media[] }>('/media', { query: { ids, perPage: ids.length } });
    const found: Record<number, MediaEntry> = {};
    for (const id of ids) found[id] = { status: 'missing' };
    for (const media of list.items) found[media.id] = { status: 'ready', media };
    setEntries(found);
  } catch {
    const failed: Record<number, MediaEntry> = {};
    for (const id of ids) failed[id] = { status: 'error' };
    setEntries(failed);
  }
}

function flush(): void {
  flushing = false;
  const ids = [...queued];
  queued.clear();
  for (let i = 0; i < ids.length; i += BATCH) void load(ids.slice(i, i + BATCH));
}

/** Asks for media the cache does not hold yet. */
export function requestMedia(ids: readonly number[]): void {
  const all = cache.getState();
  let added = false;
  for (const id of ids) {
    const entry = all[id];
    if (entry !== undefined && entry.status !== 'error') continue;
    if (queued.has(id)) continue;
    queued.add(id);
    added = true;
  }
  if (!added) return;
  setEntries(Object.fromEntries([...queued].map((id) => [id, LOADING])));
  if (!flushing) {
    flushing = true;
    queueMicrotask(flush);
  }
}

/** Puts media the editor already holds (a picker choice, an upload answer) into the cache. */
export function primeMedia(items: readonly Media[]): void {
  setEntries(Object.fromEntries(items.map((m) => [m.id, { status: 'ready', media: m } satisfies MediaEntry])));
}

/**
 * Empties the cache. Each editor that opens starts from it, so an item trashed or edited on the Media screen since
 * the last editor shows as it is now (the missing notice, the new alt text) without a reload.
 */
export function clearMediaCache(): void {
  queued.clear();
  cache.setState({}, true);
}

/** One media item by id; null for no id. */
export function useMedia(id: number | null): MediaEntry | null {
  const entry = useStore(cache, (all) => (id === null ? null : (all[id] ?? null)));
  useEffect(() => {
    if (id !== null) requestMedia([id]);
  }, [id]);
  return id === null ? null : (entry ?? LOADING);
}

/** Several media items by id, in one request. */
export function useMediaMany(ids: readonly number[]): Readonly<Record<number, MediaEntry>> {
  const key = ids.join(',');
  const all = useStore(cache);
  useEffect(() => {
    if (key !== '') requestMedia(key.split(',').map(Number));
  }, [key]);
  return all;
}

/** The URL of a media size, else the original. */
export function mediaUrl(media: Media, size: string): { url: string; width: number | null; height: number | null } {
  const s = size === 'full' ? undefined : media.sizes[size];
  if (s !== undefined) return { url: s.url, width: s.width, height: s.height };
  return { url: media.url, width: media.width, height: media.height };
}

/** The name a person knows a media item by. */
export function mediaName(media: Media): string {
  return media.title.trim() || media.originalName;
}

/**
 * The media picker: the one the editor screen registers through FieldServicesProvider (W5's MediaPicker, with
 * Upload and Library tabs), else the UI kit's library dialog.
 */
export function MediaPickerDialog(props: MediaPickerProps): JSX.Element {
  const t = useT();
  const { MediaPicker } = useFieldServices();
  const form = useMemo<FormContextValue>(
    () => ({ t, adminT: t, lang: undefined, loadData: {}, disabled: false, idPrefix: 'fo-block-media', errors: {}, renderAssist: undefined }),
    [t],
  );
  if (MediaPicker !== undefined) return <MediaPicker {...props} />;
  return (
    <FormContext value={form}>
      <MediaLibraryDialog {...props} />
    </FormContext>
  );
}

/** A chosen or uploaded media item: what a block needs to point at it. */
export interface PickedMedia {
  id: number;
  mime?: string;
  alt?: string;
}

/**
 * Uploads files for one block (POST /api/v1/media with attachTo, 12.4): the block shows the upload while it runs
 * (useBlockUpload), and `onDone` gets the new media. A failed upload is announced and stays on the block.
 */
export function useUploadInto(blockId: string, onDone: (media: PickedMedia[]) => void): (files: File[]) => void {
  const editor = useEditor();
  const t = useT();
  const announce = useAnnounce();
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);
  return (files) => {
    const first = files[0];
    if (first === undefined) return;
    const attachTo = editor.doc.getState().postId;
    setBlockUpload(blockId, { fileName: first.name, state: 'uploading' });
    announce(t('blocks.media.uploading', { name: first.name }));
    Promise.all(files.map((file) => uploadMedia(file, { attachTo })))
      .then((uploaded) => {
        // The upload answers with the whole media row (7.4); the cache keeps it, so the block shows it at once.
        primeMedia(uploaded.filter((m): m is UploadedMedia & Media => typeof (m as Partial<Media>).url === 'string'));
        setBlockUpload(blockId, null);
        announce(t('blocks.media.uploaded', { count: uploaded.length }));
        done.current(
          uploaded.map((m) => {
            const alt = (m as Partial<Media>).alt;
            return typeof alt === 'string' ? { id: m.id, mime: m.mime, alt } : { id: m.id, mime: m.mime };
          }),
        );
      })
      .catch(() => {
        setBlockUpload(blockId, { fileName: first.name, state: 'failed' });
        announce(t('blocks.media.upload_failed', { name: first.name }), 'assertive');
      });
  };
}

export interface MediaPlaceholderProps {
  blockId: string;
  /** The root element: the block's own tag, so the placeholder sits where the block will. */
  tag: 'figure' | 'div';
  root: RootProps;
  icon: LucideIcon;
  /** i18n keys. */
  label: string;
  help: string;
  kinds: readonly MediaKind[];
  multiple?: boolean;
  onSelect(media: PickedMedia[]): void;
  /** Extra content under the buttons (the embed address form). */
  children?: JSX.Element | null;
}

/**
 * The empty state of a media block: Upload (a file input behind a button), Media library (the picker), and the
 * upload's progress or failure. The root carries `data-fo-media-placeholder`, the block id, and registers as a
 * drop target, so files dropped on it from the desktop fill this block (editor/dnd/file-drop.ts).
 */
export function MediaPlaceholder({ blockId: id, tag: Tag, root, icon: Icon, label, help, kinds, multiple = false, onSelect, children }: MediaPlaceholderProps) {
  const t = useT();
  const upload = useBlockUpload(id);
  const [open, setOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const uploadInto = useUploadInto(id, onSelect);
  const fileOver = useFileOverPlaceholder(id);
  const take = useRef(uploadInto);
  useEffect(() => {
    take.current = uploadInto;
  });
  const kindsKey = kinds.join(',');
  useEffect(
    () => registerMediaDropTarget(id, { kinds: kindsKey.split(',') as MediaKind[], multiple, take: (files) => take.current(files) }),
    [id, kindsKey, multiple],
  );
  const title = t(label);
  const helpId = `fo-block-${id}-media-help`;

  return (
    <Tag
      {...root}
      className={cx(root.className, styles.placeholder, fileOver && styles.placeholderFileOver)}
      data-fo-media-placeholder={id}
    >
      <span className={styles.placeholderIcon} aria-hidden="true">
        <Icon size={24} aria-hidden="true" focusable="false" />
      </span>
      <span className={styles.placeholderTitle}>{title}</span>
      <span id={helpId} className={styles.placeholderHelp}>
        {t(help)}
      </span>
      {upload !== null ? (
        <span className={styles.placeholderStatus} role="status">
          {upload.state === 'uploading' ? (
            <>
              <progress className={styles.progress} aria-label={t('blocks.media.uploading', { name: upload.fileName })} />
              {t('blocks.media.uploading', { name: upload.fileName })}
            </>
          ) : (
            t('blocks.media.upload_failed', { name: upload.fileName })
          )}
        </span>
      ) : null}
      <span className={styles.placeholderActions} onKeyDown={keepKeys}>
        <Button
          size="small"
          variant="primary"
          aria-describedby={helpId}
          disabled={upload?.state === 'uploading'}
          onClick={() => fileInput.current?.click()}
        >
          {t('blocks.media.upload')}
        </Button>
        <Button size="small" aria-describedby={helpId} onClick={() => setOpen(true)}>
          {t('blocks.media.library')}
        </Button>
        <input
          ref={fileInput}
          type="file"
          className={styles.fileInput}
          accept={acceptAttribute(kinds)}
          multiple={multiple}
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = '';
            if (files.length > 0) uploadInto(files);
          }}
        />
      </span>
      {children}
      {open ? (
        <MediaPickerDialog
          open={open}
          title={title}
          accept={kinds}
          multiple={multiple}
          onClose={() => setOpen(false)}
          onSelect={(media) => {
            setOpen(false);
            primeMedia(media);
            onSelect(media);
          }}
        />
      ) : null}
    </Tag>
  );
}

/** A toolbar button that opens the picker to replace or add media. */
export function ReplaceMediaButton({
  label,
  icon,
  kinds,
  multiple = false,
  onSelect,
}: {
  label: string;
  icon: LucideIcon;
  kinds: readonly MediaKind[];
  multiple?: boolean;
  onSelect(media: PickedMedia[]): void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton icon={icon} label={label} aria-haspopup="dialog" onClick={() => setOpen(true)} />
      {open ? (
        <MediaPickerDialog
          open={open}
          title={label}
          accept={kinds}
          multiple={multiple}
          onClose={() => setOpen(false)}
          onSelect={(media) => {
            setOpen(false);
            primeMedia(media);
            onSelect(media);
          }}
        />
      ) : null}
    </>
  );
}

/** The state line of a media block whose media is loading, gone or failed to load. */
export function MediaState({ entry }: { entry: MediaEntry | null }) {
  const t = useT();
  if (entry === null || entry.status === 'ready') return null;
  // i18n-keys: blocks.media.loading blocks.media.missing blocks.media.load_error
  const key = entry.status === 'loading' ? 'blocks.media.loading' : entry.status === 'missing' ? 'blocks.media.missing' : 'blocks.media.load_error';
  return (
    <span className={cx(styles.mediaState, entry.status !== 'loading' && styles.mediaStateProblem)} role={entry.status === 'loading' ? undefined : 'status'}>
      {t(key)}
    </span>
  );
}
