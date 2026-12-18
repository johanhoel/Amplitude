// `core/audio` (PLAN 4.5): a self-hosted audio file with the browser's controls.
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { attrs, EMPTY, html } from '../render/html.js';
import { blockAttrs } from '../render/style.js';
import { safeUrl } from '../render/url.js';
import { boolAttr, inlineAttr, mediaIdAttr, pickStyle, supportsOf } from './common.js';
import { figcaption } from './image.js';

/** The block type name. */
export const blockType = 'core/audio';

const STYLE = ['spacing', 'anchor', 'className', 'hideOn'] as const;

export const audioAttrs = z.strictObject({
  mediaId: mediaIdAttr,
  loop: boolAttr(false),
  caption: inlineAttr(),
  ...pickStyle(STYLE),
});

export type AudioAttrs = z.infer<typeof audioAttrs>;

/** The block definition. */
export const definition: BlockDef<AudioAttrs> = {
  type: blockType,
  title: 'blocks.audio.title',
  description: 'blocks.audio.description',
  category: 'media',
  icon: 'audio-lines',
  keywords: ['audio', 'sound', 'music', 'podcast', 'mp3'],
  version: 1,
  attrs: audioAttrs,
  defaults: () => audioAttrs.parse({}),
  supports: supportsOf(STYLE),
  richText: { caption: { kind: 'inline', placeholder: 'blocks.audio.caption_placeholder' } },
  translatable: ['caption'],
  render(block, ctx) {
    const a = block.attrs;
    const m = a.mediaId === null ? undefined : ctx.media(a.mediaId);
    if (m === undefined) return EMPTY;
    const audio = attrs({ src: safeUrl(m.url), controls: true, loop: a.loop, preload: 'metadata' });
    return html`<figure${blockAttrs(definition, a)}><audio${audio}></audio>${figcaption(a.caption, ctx)}</figure>`;
  },
};
