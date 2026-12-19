// POST /api/v1/media with upload progress (PLAN 7.4, 13.6). fetch() cannot report how much of a request body has
// been sent, so uploads go through XMLHttpRequest; errors come back as the same ApiError the api client throws.
import type { Media } from '@folio/shared/hooks';
import { ApiError, apiUrl, CSRF_HEADER, getCsrfToken, type ApiErrorDetail } from '../../app/api';

/** A save warning next to a 201 (7.2): `duplicate` names the earlier upload of the same file. */
export interface UploadWarning {
  code: string;
  message: string;
  mediaId?: number;
}

/** What POST /api/v1/media answers: the new item, with warnings when there are any. */
export type UploadedMedia = Media & { warnings?: UploadWarning[] };

export interface UploadOptions {
  /** The post the file belongs to (`attachTo`). */
  attachTo?: number | null;
  title?: string;
  alt?: string;
  /** Called with the share of the file sent so far, 0 to 1. */
  onProgress?(fraction: number): void;
  signal?: AbortSignal;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function errorOf(status: number, text: string, retryAfterHeader: string | null): ApiError {
  const retry = Number(retryAfterHeader);
  const retryAfter = Number.isFinite(retry) && retry > 0 ? retry : null;
  const body = parseJson(text);
  if (typeof body === 'object' && body !== null && 'error' in body) {
    const error = (body as { error: unknown }).error;
    if (typeof error === 'object' && error !== null) {
      const e = error as { code?: unknown; message?: unknown; requestId?: unknown; details?: unknown };
      if (typeof e.code === 'string' && typeof e.message === 'string') {
        return new ApiError(status, e.code, e.message, {
          requestId: typeof e.requestId === 'string' ? e.requestId : null,
          details: Array.isArray(e.details) ? (e.details as ApiErrorDetail[]) : [],
          retryAfter,
        });
      }
    }
  }
  return new ApiError(status, 'bad_response', '', { retryAfter });
}

/** Uploads one file to the media library. Rejects with ApiError, or with an AbortError when `signal` aborts. */
export function uploadMediaFile(file: File, opts: UploadOptions = {}): Promise<UploadedMedia> {
  return new Promise<UploadedMedia>((resolve, reject) => {
    if (opts.signal?.aborted) {
      reject(new DOMException('The upload was canceled.', 'AbortError'));
      return;
    }
    const form = new FormData();
    if (opts.title !== undefined) form.set('title', opts.title);
    if (opts.alt !== undefined) form.set('alt', opts.alt);
    if (opts.attachTo !== undefined && opts.attachTo !== null) form.set('attachTo', String(opts.attachTo));
    // Text fields before the file, so they are in the body by the time multer meets the file.
    form.set('file', file, file.name);

    const xhr = new XMLHttpRequest();
    const onAbort = () => xhr.abort();
    const done = () => opts.signal?.removeEventListener('abort', onAbort);

    xhr.open('POST', apiUrl('/media'));
    xhr.setRequestHeader('Accept', 'application/json');
    const csrf = getCsrfToken();
    if (csrf !== null) xhr.setRequestHeader(CSRF_HEADER, csrf);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) opts.onProgress?.(Math.min(1, event.loaded / event.total));
    };
    xhr.onload = () => {
      done();
      if (xhr.status >= 200 && xhr.status < 300) {
        const body = parseJson(xhr.responseText);
        if (typeof body === 'object' && body !== null && typeof (body as { id?: unknown }).id === 'number') {
          opts.onProgress?.(1);
          resolve(body as UploadedMedia);
        } else {
          reject(new ApiError(xhr.status, 'bad_response', ''));
        }
        return;
      }
      reject(errorOf(xhr.status, xhr.responseText, xhr.getResponseHeader('Retry-After')));
    };
    xhr.onerror = () => {
      done();
      reject(new ApiError(0, 'network_error', ''));
    };
    xhr.onabort = () => {
      done();
      reject(new DOMException('The upload was canceled.', 'AbortError'));
    };
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    xhr.send(form);
  });
}

/** True for the rejection of a canceled upload. */
export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}
