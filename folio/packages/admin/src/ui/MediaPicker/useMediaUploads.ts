// The upload queue of the library screen and the picker (PLAN 13.6): one file at a time (a Pi has little memory to
// spare for sharp), per-file progress, Cancel while the file is on its way, and the result announced in the live
// region (13.11). Once the whole file is sent the server is making the item and its image sizes; that cannot be
// called back, so the row says "Processing" and offers no Cancel.
import type { Media } from '@folio/shared/hooks';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { errorText } from '../../app/errors';
import { useI18n } from '../../app/i18n';
import { useAnnounce } from '../LiveRegion';
import { MEDIA_QUERY_KEY } from './media';
import { isAbortError, uploadMediaFile, type UploadedMedia } from './upload';

export type UploadStatus = 'queued' | 'uploading' | 'processing' | 'done' | 'failed';

export interface UploadItem {
  key: string;
  name: string;
  size: number;
  status: UploadStatus;
  /** 0 to 1. */
  progress: number;
  /** The server's message when the upload failed. */
  error: string | null;
  /** The new item once the upload is done. */
  media: Media | null;
  /** Warnings that came with the 201, such as `duplicate`. */
  warnings: string[];
}

export interface MediaUploadsOptions {
  /** The post the files belong to (`attachTo`). */
  attachTo?: number | null;
  /** Called for each finished upload, in the order they finish. */
  onUploaded?(media: Media): void;
}

export interface MediaUploads {
  items: readonly UploadItem[];
  /** Queues the files; uploads start at once. */
  add(files: Iterable<File>): void;
  /** Cancels a queued upload or one still sending its file, and drops it from the list. */
  cancel(key: string): void;
  /** Drops a finished or failed entry from the list. */
  dismiss(key: string): void;
  /** Drops every finished entry. */
  clearDone(): void;
  /** True while a file is queued or on its way. */
  busy: boolean;
}

interface Job {
  key: string;
  file: File;
  controller: AbortController;
  /** The whole file has gone to the server. */
  sent: boolean;
}

let nextKey = 1;

export function useMediaUploads(options: MediaUploadsOptions = {}): MediaUploads {
  const { t } = useI18n();
  const announce = useAnnounce();
  const queryClient = useQueryClient();
  const [items, setItems] = useState<UploadItem[]>([]);
  const queue = useRef<Job[]>([]);
  const current = useRef<Job | null>(null);
  const running = useRef(false);
  const latest = useRef({ options, t, announce, queryClient });
  useLayoutEffect(() => {
    latest.current = { options, t, announce, queryClient };
  });

  const update = useCallback((key: string, patch: Partial<UploadItem>) => {
    setItems((list) => list.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  }, []);

  const pump = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      for (let job = queue.current.shift(); job !== undefined; job = queue.current.shift()) {
        current.current = job;
        const { key, file, controller } = job;
        update(key, { status: 'uploading', progress: 0 });
        let lastShown = 0;
        try {
          const uploaded: UploadedMedia = await uploadMediaFile(file, {
            attachTo: latest.current.options.attachTo ?? null,
            signal: controller.signal,
            onProgress: (fraction) => {
              // A re-render per percent is enough.
              if (fraction >= 1) {
                job.sent = true;
                update(key, { status: 'processing', progress: 1 });
              } else if (fraction - lastShown >= 0.01) {
                lastShown = fraction;
                update(key, { progress: fraction });
              }
            },
          });
          const { warnings, ...media } = uploaded;
          update(key, {
            status: 'done',
            progress: 1,
            media,
            warnings: (warnings ?? []).map((w) => w.message).filter((m) => m !== ''),
          });
          latest.current.announce(latest.current.t('media.upload.done', { name: file.name }));
          void latest.current.queryClient.invalidateQueries({ queryKey: MEDIA_QUERY_KEY });
          latest.current.options.onUploaded?.(media);
        } catch (error) {
          if (isAbortError(error)) continue;
          const message = errorText(error, latest.current.t);
          update(key, { status: 'failed', error: message });
          latest.current.announce(latest.current.t('media.upload.failed', { name: file.name, error: message }), 'assertive');
        }
      }
    } finally {
      current.current = null;
      running.current = false;
    }
  }, [update]);

  const add = useCallback(
    (files: Iterable<File>) => {
      const list = Array.from(files);
      if (list.length === 0) return;
      const jobs = list.map<Job>((file) => ({ key: `upload-${nextKey++}`, file, controller: new AbortController(), sent: false }));
      queue.current.push(...jobs);
      setItems((all) => [
        ...all,
        ...jobs.map<UploadItem>((job) => ({
          key: job.key,
          name: job.file.name,
          size: job.file.size,
          status: 'queued',
          progress: 0,
          error: null,
          media: null,
          warnings: [],
        })),
      ]);
      latest.current.announce(latest.current.t('media.upload.started', { count: list.length }));
      void pump();
    },
    [pump],
  );

  const cancel = useCallback((key: string) => {
    const job = queue.current.find((j) => j.key === key) ?? (current.current?.key === key ? current.current : null);
    // A sent file becomes a media item whatever the browser does now, so it is not taken off the list.
    if (!job || job.sent) return;
    queue.current = queue.current.filter((j) => j.key !== key);
    job.controller.abort();
    setItems((list) => list.filter((i) => i.key !== key));
    latest.current.announce(latest.current.t('media.upload.canceled', { name: job.file.name }));
  }, []);

  const dismiss = useCallback((key: string) => setItems((list) => list.filter((i) => i.key !== key)), []);
  const clearDone = useCallback(() => setItems((list) => list.filter((i) => i.status !== 'done')), []);

  // Uploads still on their way stop when the screen or dialog that started them goes away.
  useEffect(
    () => () => {
      for (const job of queue.current) job.controller.abort();
      queue.current = [];
      current.current?.controller.abort();
    },
    [],
  );

  const busy = items.some((i) => i.status === 'queued' || i.status === 'uploading' || i.status === 'processing');
  return { items, add, cancel, dismiss, clearDone, busy };
}
