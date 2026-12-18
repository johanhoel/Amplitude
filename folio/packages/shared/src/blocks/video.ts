// `core/video` (PLAN 4.5): a self-hosted video file. `autoplay` forces `muted` (browsers block sound on autoplay)
// and adds `playsinline`; the editor never autoplays. The poster image comes from ctx.imageSources.
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { attrs, EMPTY, html } from '../render/html.js';
import { blockAttrs } from '../render/style.js';
import { safeUrl } from '../render/url.js';
import { boolAttr, inlineAttr, mediaIdAttr, pickStyle, supportsOf } from './common.js';
import { figcaption } from './image.js';

/** The block type name. */
export const blockType = 'core/video';

const STYLE = ['width', 'spacing', 'anchor', 'className', 'hideOn'] as const;

export const videoAttrs = z.strictObject({
  mediaId: mediaIdAttr,
  posterId: mediaIdAttr,
  autoplay: boolAttr(false),
  loop: boolAttr(false),
  muted: boolAttr(false),
  controls: boolAttr(true),
  caption: inlineAttr(),
  ...pickStyle(STYLE),
});

export type VideoAttrs = z.infer<typeof videoAttrs>;

/** The block definition. */
export const definition: BlockDef<VideoAttrs> = {
  type: blockType,
  title: 'blocks.video.title',
  description: 'blocks.video.description',
  category: 'media',
  icon: 'video',
  keywords: ['video', 'movie', 'mp4'],
  version: 1,
  attrs: videoAttrs,
  defaults: () => videoAttrs.parse({}),
  supports: supportsOf(STYLE),
  richText: { caption: { kind: 'inline', placeholder: 'blocks.video.caption_placeholder' } },
  translatable: ['caption'],
  render(block, ctx) {
    const a = block.attrs;
    const m = a.mediaId === null ? undefined : ctx.media(a.mediaId);
    if (m === undefined) return EMPTY;
    const poster = a.posterId === null ? undefined : ctx.media(a.posterId);
    const autoplay = a.autoplay && ctx.mode !== 'editor';
    const video = attrs({
      src: safeUrl(m.url),
      controls: a.controls || !autoplay,
      autoplay,
      muted: a.muted || a.autoplay,
      loop: a.loop,
      playsinline: autoplay,
      preload: 'metadata',
      poster: poster === undefined ? null : safeUrl(ctx.imageSources(poster, 'large').src),
      width: m.width ?? null,
      height: m.height ?? null,
    });
    return html`<figure${blockAttrs(definition, a)}><video${video}></video>${figcaption(a.caption, ctx)}</figure>`;
  },
};
