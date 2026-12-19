// Pieces the picker and the library screen share (PLAN 13.6): the thumbnail, the file button, the drop zone and
// the list of uploads with their progress.
import type { Media, MediaKind } from '@folio/shared/hooks';
import { File as FileIcon, FileAudio, FileImage, FileText, FileVideo, Upload, X } from 'lucide-react';
import { useCallback, useId, useRef, useState, type ComponentType, type DragEvent, type ReactNode } from 'react';
import { useI18n, useT } from '../../app/i18n';
import { Button, type ButtonProps } from '../Button';
import { IconButton, type IconComponentProps } from '../IconButton';
import { acceptAttribute, byteUnit, thumbnailUrl } from './media';
import styles from './MediaPicker.module.css';
import type { MediaUploads, UploadItem } from './useMediaUploads';

/** Formats a byte count in the admin language ("1.2 MB"). */
export function useFormatBytes(): (bytes: number) => string {
  const { formatNumber } = useI18n();
  return useCallback(
    (bytes: number) => {
      const { value, unit } = byteUnit(bytes);
      // "91 bytes", "1.2 MB": the short form of "byte" has no plural in English.
      return unit === 'byte'
        ? formatNumber(value, { style: 'unit', unit, unitDisplay: 'long', maximumFractionDigits: 0 })
        : formatNumber(value, { style: 'unit', unit, unitDisplay: 'short', maximumFractionDigits: 1 });
    },
    [formatNumber],
  );
}

const KIND_ICONS: Record<MediaKind, ComponentType<IconComponentProps>> = {
  image: FileImage,
  video: FileVideo,
  audio: FileAudio,
  document: FileText,
  other: FileIcon,
};

export interface MediaThumbProps {
  media: Pick<Media, 'kind' | 'url' | 'sizes' | 'alt'>;
  className?: string;
}

/** A square preview: the image's thumbnail, or an icon for the kind. Decorative: the name is next to it. */
export function MediaThumb({ media, className }: MediaThumbProps) {
  const src = thumbnailUrl(media);
  const Icon = KIND_ICONS[media.kind];
  return (
    <span className={[styles.thumb, className].filter(Boolean).join(' ')}>
      {src ? (
        <img src={src} alt="" loading="lazy" decoding="async" />
      ) : (
        <Icon size={32} aria-hidden="true" focusable="false" />
      )}
    </span>
  );
}

export interface FileButtonProps extends Omit<ButtonProps, 'onClick' | 'children'> {
  label: string;
  accept?: readonly MediaKind[];
  multiple?: boolean;
  onFiles(files: File[]): void;
}

/** A button that opens the system file dialog; the input itself stays out of the tab order. */
export function FileButton({ label, accept, multiple = true, onFiles, ...rest }: FileButtonProps) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button {...rest} onClick={() => input.current?.click()}>
        <Upload size={16} aria-hidden="true" focusable="false" />
        {label}
      </Button>
      <input
        ref={input}
        type="file"
        className={styles.fileInput}
        tabIndex={-1}
        aria-hidden="true"
        accept={acceptAttribute(accept)}
        multiple={multiple}
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          if (files.length > 0) onFiles(files);
        }}
      />
    </>
  );
}

/** True when a drag carries files from the desktop (not text or a link from the page). */
export function dragHasFiles(event: Pick<DragEvent, 'dataTransfer'> | { dataTransfer: DataTransfer | null }): boolean {
  const types = event.dataTransfer?.types;
  return types !== undefined && Array.from(types).includes('Files');
}

export interface DropZoneProps {
  onFiles(files: File[]): void;
  accept?: readonly MediaKind[];
  multiple?: boolean;
  children?: ReactNode;
}

/** A box files can be dropped on, with the same choice through a button for people who do not drag (13.11). */
export function DropZone({ onFiles, accept, multiple = true, children }: DropZoneProps) {
  const t = useT();
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  const hintId = useId();
  return (
    <div
      className={[styles.dropZone, over ? styles.dropOver : ''].filter(Boolean).join(' ')}
      onDragEnter={(event) => {
        if (!dragHasFiles(event)) return;
        event.preventDefault();
        depth.current += 1;
        setOver(true);
      }}
      onDragOver={(event) => {
        if (!dragHasFiles(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setOver(false);
      }}
      onDrop={(event) => {
        if (!dragHasFiles(event)) return;
        event.preventDefault();
        depth.current = 0;
        setOver(false);
        const files = Array.from(event.dataTransfer.files);
        if (files.length > 0) onFiles(multiple ? files : files.slice(0, 1));
      }}
    >
      <Upload size={32} aria-hidden="true" focusable="false" className={styles.dropIcon} />
      <p id={hintId} className={styles.dropText}>
        {multiple ? t('media.upload.drop_here') : t('media.upload.drop_here_one')}
      </p>
      <FileButton
        variant="primary"
        label={multiple ? t('media.upload.select_files') : t('media.upload.select_file')}
        accept={accept}
        multiple={multiple}
        onFiles={onFiles}
        aria-describedby={hintId}
      />
      {children}
    </div>
  );
}

function UploadRow({ item, uploads, renderDone }: { item: UploadItem; uploads: MediaUploads; renderDone?(item: UploadItem): ReactNode }) {
  const { t, formatNumber } = useI18n();
  const formatBytes = useFormatBytes();
  const nameId = useId();
  const percent = formatNumber(item.progress, { style: 'percent', maximumFractionDigits: 0 });
  // i18n-keys: media.upload.status_queued media.upload.status_uploading media.upload.status_processing media.upload.status_done media.upload.status_failed
  const status = t(`media.upload.status_${item.status}`, { percent });
  return (
    <li className={[styles.uploadRow, item.status === 'failed' ? styles.uploadFailed : ''].filter(Boolean).join(' ')}>
      <div className={styles.uploadHead}>
        <span id={nameId} className={styles.uploadName}>
          {item.name}
        </span>
        <span className={styles.uploadSize}>{formatBytes(item.size)}</span>
        {item.status === 'queued' || item.status === 'uploading' ? (
          <IconButton icon={X} iconSize={16} label={t('media.upload.cancel', { name: item.name })} onClick={() => uploads.cancel(item.key)} />
        ) : item.status === 'processing' ? null : (
          <IconButton icon={X} iconSize={16} label={t('media.upload.dismiss', { name: item.name })} onClick={() => uploads.dismiss(item.key)} />
        )}
      </div>
      {item.status === 'uploading' || item.status === 'queued' ? (
        <progress className={styles.progress} max={1} value={item.status === 'queued' ? 0 : item.progress} aria-labelledby={nameId} />
      ) : item.status === 'processing' ? (
        // No value: the server gives no progress while it makes the image sizes.
        <progress className={styles.progress} aria-labelledby={nameId} />
      ) : null}
      <p className={styles.uploadStatus}>{item.status === 'failed' && item.error ? t('media.upload.failed_reason', { error: item.error }) : status}</p>
      {item.warnings.map((warning) => (
        <p key={warning} className={styles.uploadWarning}>
          {warning}
        </p>
      ))}
      {item.status === 'done' && renderDone ? renderDone(item) : null}
    </li>
  );
}

export interface UploadListProps {
  uploads: MediaUploads;
  /** Extra content under a finished upload (the picker's "Selected" note, the library's "Edit details"). */
  renderDone?(item: UploadItem): ReactNode;
  className?: string;
}

/** The files of this session's uploads, newest last, with a progress bar each. */
export function UploadList({ uploads, renderDone, className }: UploadListProps) {
  const t = useT();
  if (uploads.items.length === 0) return null;
  const anyDone = uploads.items.some((i) => i.status === 'done');
  return (
    <section className={[styles.uploads, className].filter(Boolean).join(' ')} aria-label={t('media.upload.list')}>
      <ul className={styles.uploadList}>
        {uploads.items.map((item) => (
          <UploadRow key={item.key} item={item} uploads={uploads} renderDone={renderDone} />
        ))}
      </ul>
      {anyDone ? (
        <Button size="small" variant="tertiary" onClick={uploads.clearDone}>
          {t('media.upload.clear_done')}
        </Button>
      ) : null}
    </section>
  );
}
