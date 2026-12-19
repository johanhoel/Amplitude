// core/image (PLAN 4.5, 12.4, 12.8): an image from the library in a <figure>, with its caption shown while the
// block is selected or when it has text. Until it has an image it shows the upload and library placeholder. Images
// come from the media library only: a block saved with an outside address (`externalUrl`) before that rule renders
// nothing on the site and cannot be saved, so it shows a notice with Replace and Remove instead.
import type { ImageAttrs } from '@folio/shared/blocks';
import { ImagePlus, Replace } from 'lucide-react';
import { useState } from 'react';
import type { BlockEditProps } from '../editor/api';
import { removeAndSelectNeighbor } from '../editor/canvas/BlockShell';
import { useEditor } from '../editor/store/context';
import { Button } from '../ui';
import styles from './Blocks.module.css';
import { cx, defineModule, focalPercent, isActive, keepKeys, mod, useAttrs, useRootProps, type RootExtra } from './common';
import { MediaPickerDialog, MediaPlaceholder, MediaState, mediaUrl, primeMedia, ReplaceMediaButton, useMedia, type PickedMedia } from './media';

function rootExtra(a: ImageAttrs): RootExtra {
  return {
    class: [mod('align', a.align, 'none'), a.aspect === 'auto' ? null : 'fo-has-aspect', a.rounded ? 'fo-rounded' : null],
    style: a.aspect === 'auto' ? {} : { '--fo-aspect': a.aspect },
  };
}

/** The patch for a picked or uploaded image: the library's alt text fills an empty one, and an old outside address goes. */
export function imagePatch(a: Pick<ImageAttrs, 'alt'>, media: PickedMedia): Partial<ImageAttrs> {
  const patch: Partial<ImageAttrs> = { mediaId: media.id, externalUrl: '' };
  if (a.alt === '' && typeof media.alt === 'string' && media.alt !== '') patch.alt = media.alt;
  return patch;
}

/** True for a block saved with an outside address and no library image (4.5): it needs a new image or removing. */
export function hasOutsideAddress(attrs: Partial<ImageAttrs>): boolean {
  return (attrs.mediaId ?? null) === null && typeof attrs.externalUrl === 'string' && attrs.externalUrl !== '';
}

/** The notice of a block with an outside address: Replace opens the media picker, Remove removes the block. */
function OutsideAddressNotice({ p }: { p: BlockEditProps<ImageAttrs> }) {
  const [open, setOpen] = useState(false);
  const editor = useEditor();
  const { t } = p.ctx;
  const a = useAttrs(p);
  const textId = `fo-block-${p.block.id}-outside`;
  return (
    <span className={cx(styles.note, styles.noteWarning)} data-fo-outside-image={p.block.id}>
      <span id={textId}>{t('blocks.image.external')}</span>
      <span className={styles.noteActions} onKeyDown={keepKeys}>
        <Button size="small" variant="primary" aria-describedby={textId} aria-haspopup="dialog" onClick={() => setOpen(true)}>
          {t('blocks.image.replace')}
        </Button>
        <Button size="small" aria-describedby={textId} onClick={() => removeAndSelectNeighbor(editor, [p.block.id])}>
          {t('blocks.image.remove')}
        </Button>
      </span>
      {open ? (
        <MediaPickerDialog
          open={open}
          title={t('blocks.image.title')}
          accept={['image']}
          onClose={() => setOpen(false)}
          onSelect={(media) => {
            setOpen(false);
            primeMedia(media);
            const first = media[0];
            if (first !== undefined) p.setAttrs(imagePatch(a, first));
          }}
        />
      ) : null}
    </span>
  );
}

export const imageEdit = defineModule<ImageAttrs>({
  type: 'core/image',
  needsPlaceholder: (block) => (block.attrs.mediaId ?? null) === null && !hasOutsideAddress(block.attrs),
  Placeholder(p) {
    const a = useAttrs(p);
    const root = useRootProps(p, a, rootExtra(a));
    return (
      <MediaPlaceholder
        blockId={p.block.id}
        tag="figure"
        root={root}
        icon={ImagePlus}
        label="blocks.image.title"
        help="blocks.image.placeholder_help"
        kinds={['image']}
        onSelect={(media) => {
          const first = media[0];
          if (first !== undefined) p.setAttrs(imagePatch(a, first));
        }}
      />
    );
  },
  Edit(p) {
    const a = useAttrs(p);
    const root = useRootProps(p, a, rootExtra(a));
    const entry = useMedia(a.mediaId);
    const { RichText } = p;
    let body;
    if (a.mediaId === null) {
      body = <OutsideAddressNotice p={p} />;
    } else if (entry?.status === 'ready') {
      const media = entry.media;
      const src = mediaUrl(media, a.size);
      body = (
        <img
          src={src.url}
          alt={a.decorative ? '' : a.alt !== '' ? a.alt : media.alt}
          width={src.width ?? undefined}
          height={src.height ?? undefined}
          draggable={false}
          {...(a.aspect === 'auto' ? {} : { style: { objectPosition: `${focalPercent(media.focal.x)}% ${focalPercent(media.focal.y)}%` } })}
        />
      );
    } else {
      body = <MediaState entry={entry} />;
    }
    return (
      <figure {...root}>
        {body}
        {a.caption.length > 0 || isActive(p) ? <RichText attr="caption" tag="figcaption" /> : null}
      </figure>
    );
  },
  Toolbar(p) {
    const a = useAttrs(p);
    return (
      <ReplaceMediaButton
        label={p.ctx.t('blocks.image.replace')}
        icon={Replace}
        kinds={['image']}
        onSelect={(media) => {
          const first = media[0];
          if (first !== undefined) p.setAttrs(imagePatch(a, first));
        }}
      />
    );
  },
});
