// Media blocks for files and library media (PLAN 12.4, 12.7): a file dropped from the desktop becomes an image,
// video, audio or file block by its type, uploads with POST /api/v1/media (attachTo: the post), and the block
// holds mediaId once the upload ends. useBlockUpload tells a media block's edit module that its file is still on
// its way, so it can show progress instead of the empty placeholder. A media block's empty placeholder registers
// itself as a drop target, so files dropped on it fill that block instead of becoming new blocks.
import type { MediaKind } from '@folio/shared/hooks';
import type { BlockRegistry } from '@folio/shared/registry';
import type { Block } from '@folio/shared/schema';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { api } from '../../app/api';
import { kindOfMime } from '../../ui/MediaPicker/media';
import { createBlock } from '../store/actions';

export type MediaBlockType = 'core/image' | 'core/video' | 'core/audio' | 'core/file';

/** The block that shows a file of this MIME type. */
export function mediaBlockType(mime: string): MediaBlockType {
  if (mime.startsWith('image/')) return 'core/image';
  if (mime.startsWith('video/')) return 'core/video';
  if (mime.startsWith('audio/')) return 'core/audio';
  return 'core/file';
}

/** A new media block for a media item, or with mediaId null while its file uploads. */
export function mediaBlock(registry: Pick<BlockRegistry, 'get'>, mediaId: number | null, mime: string): Block {
  return createBlock(registry, mediaBlockType(mime), { mediaId });
}

/** mediaBlock for a library item: an image block keeps the item's alt text. */
export function mediaBlockWithAlt(registry: Pick<BlockRegistry, 'get'>, mediaId: number, mime: string, alt: string | undefined): Block {
  const block = mediaBlock(registry, mediaId, mime);
  if (block.type === 'core/image' && alt !== undefined && alt.trim() !== '') block.attrs['alt'] = alt;
  return block;
}

/** The MIME types of the files in a drag; during dragover browsers give types but not files. */
export function fileTypesOf(data: Pick<DataTransfer, 'items' | 'files'> | null): string[] {
  if (data === null) return [];
  const fromItems = Array.from(data.items ?? [])
    .filter((item) => item.kind === 'file')
    .map((item) => item.type);
  if (fromItems.length > 0) return fromItems;
  return Array.from(data.files ?? []).map((file) => file.type);
}

/** What POST /api/v1/media answers that the editor uses (7.3 Media). */
export interface UploadedMedia {
  id: number;
  mime: string;
}

export type UploadFile = (file: File, opts: { attachTo: number | null }) => Promise<UploadedMedia>;

/** POST /api/v1/media with the file and the post it belongs to. */
export const uploadMedia: UploadFile = (file, { attachTo }) => {
  const form = new FormData();
  form.set('file', file);
  if (attachTo !== null) form.set('attachTo', String(attachTo));
  return api.post<UploadedMedia>('/media', form);
};

export interface BlockUpload {
  fileName: string;
  state: 'uploading' | 'failed';
}

/** Uploads in progress or failed, by the id of the block waiting for the file. */
export const uploads = createStore<Record<string, BlockUpload>>()(() => ({}));

export function setBlockUpload(blockId: string, upload: BlockUpload | null): void {
  uploads.setState((all) => {
    const next = { ...all };
    if (upload === null) delete next[blockId];
    else next[blockId] = upload;
    return next;
  }, true);
}

/** The upload a media block is waiting for, or null. */
export function useBlockUpload(blockId: string): BlockUpload | null {
  return useStore(uploads, (all) => all[blockId] ?? null);
}

/** The empty placeholder of a media block, which takes files dropped on it (`data-fo-media-placeholder`). */
export interface MediaDropTarget {
  /** The library kinds the block shows. */
  kinds: readonly MediaKind[];
  /** Whether it takes more than one file (a gallery). */
  multiple: boolean;
  /** Uploads the files into the block. */
  take(files: File[]): void;
}

const dropTargets = new Map<string, MediaDropTarget>();

/** Registers a placeholder for its block; the returned function removes it again. */
export function registerMediaDropTarget(blockId: string, target: MediaDropTarget): () => void {
  dropTargets.set(blockId, target);
  return () => {
    if (dropTargets.get(blockId) === target) dropTargets.delete(blockId);
  };
}

/**
 * The placeholder under `element` that takes files of these MIME types, or null: then the files become new blocks
 * as usual. A placeholder for one file does not take several, and none takes a file of a kind it cannot show.
 */
export function mediaDropTargetAt(element: EventTarget | null, types: readonly string[]): { blockId: string; target: MediaDropTarget } | null {
  if (!(element instanceof Element) || types.length === 0) return null;
  const blockId = element.closest('[data-fo-media-placeholder]')?.getAttribute('data-fo-media-placeholder');
  if (!blockId) return null;
  const target = dropTargets.get(blockId);
  if (target === undefined || (!target.multiple && types.length > 1)) return null;
  return types.every((mime) => target.kinds.includes(kindOfMime(mime))) ? { blockId, target } : null;
}

/** The block whose placeholder a file drag is over, so the placeholder can show that it takes the files. */
export const fileOverPlaceholder = createStore<{ blockId: string | null }>()(() => ({ blockId: null }));

export function setFileOverPlaceholder(blockId: string | null): void {
  if (fileOverPlaceholder.getState().blockId !== blockId) fileOverPlaceholder.setState({ blockId });
}

/** Whether a file drag is over this block's placeholder. */
export function useFileOverPlaceholder(blockId: string): boolean {
  return useStore(fileOverPlaceholder, (s) => s.blockId === blockId);
}
