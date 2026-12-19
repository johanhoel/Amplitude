// Small helpers over the Media shape of PLAN 7.3, shared by the picker and the library screen (13.6).
import type { Media, MediaKind } from '@folio/shared/hooks';

/** `{items, total, page, perPage}` of GET /api/v1/media (7.1). */
export interface MediaList {
  items: Media[];
  total: number;
  page: number;
  perPage: number;
}

/** The kinds a person can filter by; `other` is only reached through "All media types". */
export const FILTER_KINDS: readonly MediaKind[] = ['image', 'video', 'audio', 'document'];

/** The query key prefix of every media query, so an upload or an edit refreshes them all. */
export const MEDIA_QUERY_KEY = ['media'] as const;

/** The name to show: the title, else the file name the item was uploaded with. */
export function mediaName(media: Pick<Media, 'title' | 'originalName'>): string {
  return media.title.trim() || media.originalName;
}

/** A small image for a grid cell: the thumbnail size, else medium, else the image itself; null for other kinds. */
export function thumbnailUrl(media: Pick<Media, 'kind' | 'url' | 'sizes'>): string | null {
  const small = media.sizes['thumbnail'] ?? media.sizes['medium'];
  if (small) return small.url;
  return media.kind === 'image' ? media.url : null;
}

/** A larger image for the details view: large, else medium, else the image itself. */
export function previewUrl(media: Pick<Media, 'kind' | 'url' | 'sizes'>): string | null {
  if (media.kind !== 'image') return null;
  return (media.sizes['large'] ?? media.sizes['medium'])?.url ?? media.url;
}

/** The upper-case extension of the original file name ("PDF"), or '' without one. */
export function fileExtension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toUpperCase() : '';
}

/** The kind a browser File will most likely get on the server, by its MIME type (13.6 sniffs the real one). */
export function kindOfMime(mime: string): MediaKind {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'audio';
  if (mime === '') return 'other';
  return 'document';
}

/** Document types the upload pipeline accepts (13.6 step 2). */
const DOCUMENT_ACCEPT = ['.pdf', '.txt', '.csv', '.docx', '.xlsx', '.pptx', '.odt', '.ods', '.zip'];

/** The `accept` attribute of a file input for these kinds; undefined accepts anything the server takes. */
export function acceptAttribute(kinds: readonly MediaKind[] | undefined): string | undefined {
  if (!kinds || kinds.length === 0 || kinds.includes('other')) return undefined;
  const parts: string[] = [];
  for (const kind of kinds) {
    if (kind === 'image') parts.push('image/*');
    else if (kind === 'video') parts.push('video/*');
    else if (kind === 'audio') parts.push('audio/*');
    else if (kind === 'document') parts.push(...DOCUMENT_ACCEPT);
  }
  return parts.join(',');
}

/** Splits a byte count into a value and an Intl unit, for formatNumber with style 'unit'. */
export function byteUnit(bytes: number): { value: number; unit: 'byte' | 'kilobyte' | 'megabyte' | 'gigabyte' } {
  if (bytes < 1024) return { value: bytes, unit: 'byte' };
  if (bytes < 1024 * 1024) return { value: bytes / 1024, unit: 'kilobyte' };
  if (bytes < 1024 * 1024 * 1024) return { value: bytes / (1024 * 1024), unit: 'megabyte' };
  return { value: bytes / (1024 * 1024 * 1024), unit: 'gigabyte' };
}
