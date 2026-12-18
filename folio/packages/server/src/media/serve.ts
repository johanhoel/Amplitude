// Media lookups for rendering (PLAN 3.5, 4.7, 13.6): what RenderContext.media and imageSources call. W5 builds
// them with the generated sizes in P1.
import type { ImageSizeName, ImageSources, MediaInfo } from '@folio/shared/render';
import { notImplementedError } from '../runtime/errors.js';

export function mediaInfo(_id: number): MediaInfo | undefined {
  throw notImplementedError('P1', 'media');
}

/** The image tag sources of a size, with srcset over the generated sizes (4.5, 13.6). */
export function imageSources(_m: MediaInfo, _size: ImageSizeName, _sizesAttr?: string): ImageSources {
  throw notImplementedError('P1', 'media');
}
