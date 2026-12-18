// `core/file` (PLAN 4.5): a link to a file from the media library and, with `showButton`, a download button.
// An empty label shows the file name (MediaInfo carries no title).
import { z } from 'zod';
import type { BlockDef } from '../registry/types.js';
import { EMPTY, html } from '../render/html.js';
import { blockAttrs } from '../render/style.js';
import type { MediaInfo } from '../render/types.js';
import { safeUrl } from '../render/url.js';
import { renderInline } from '../richtext/render.js';
import { boolAttr, inlineAttr, mediaIdAttr, pickStyle, supportsOf } from './common.js';

/** The block type name. */
export const blockType = 'core/file';

const STYLE = ['spacing', 'anchor', 'className', 'hideOn'] as const;

export const fileAttrs = z.strictObject({
  mediaId: mediaIdAttr,
  label: inlineAttr(),
  showButton: boolAttr(true),
  ...pickStyle(STYLE),
});

export type FileAttrs = z.infer<typeof fileAttrs>;

/** The last path segment of a media URL, decoded: `report-2026.pdf`. */
export function fileName(m: Pick<MediaInfo, 'url'>): string {
  const path = m.url.split(/[?#]/)[0] ?? '';
  const last = path.split('/').filter(Boolean).pop() ?? '';
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

/** The block definition. */
export const definition: BlockDef<FileAttrs> = {
  type: blockType,
  title: 'blocks.file.title',
  description: 'blocks.file.description',
  category: 'media',
  icon: 'file',
  keywords: ['file', 'download', 'pdf', 'document', 'attachment'],
  version: 1,
  attrs: fileAttrs,
  defaults: () => fileAttrs.parse({}),
  supports: supportsOf(STYLE),
  richText: { label: { kind: 'inline', placeholder: 'blocks.file.placeholder' } },
  translatable: ['label'],
  render(block, ctx) {
    const a = block.attrs;
    const m = a.mediaId === null ? undefined : ctx.media(a.mediaId);
    if (m === undefined) return EMPTY;
    const href = safeUrl(m.url);
    const label = a.label.length > 0 ? renderInline(a.label, ctx) : fileName(m);
    const button = a.showButton
      ? html` <a class="fo-file-button" href="${href}" download>${ctx.t('file.download')}</a>`
      : EMPTY;
    return html`<div${blockAttrs(definition, a)}><a class="fo-file-link" href="${href}">${label}</a>${button}</div>`;
  },
};
