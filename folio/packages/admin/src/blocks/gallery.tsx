// core/gallery (PLAN 4.5, 12.8): library images in a grid, each with its own caption field. While the gallery is
// selected each image has buttons to move it and remove it, and an image without alt text has a badge that opens
// its alt field in the block settings. "Add images" opens the picker for more.
import type { GalleryAttrs } from '@folio/shared/blocks';
import { spaceValue } from '@folio/shared/render';
import { ChevronLeft, ChevronRight, Images, ImagePlus, TriangleAlert, X } from 'lucide-react';
import type { BlockEditProps } from '../editor/api';
import { focusInspectorField } from '../editor/inspector/focus';
import { useEditor } from '../editor/store/context';
import { IconButton, useAnnounce } from '../ui';
import styles from './Blocks.module.css';
import { cx, defineModule, focalPercent, isActive, keepKeys, useAttrs, useRootProps, type RootExtra } from './common';
import { MediaPlaceholder, MediaState, mediaUrl, ReplaceMediaButton, useMediaMany, type PickedMedia } from './media';

export const GALLERY_MAX_ITEMS = 100;

type Item = GalleryAttrs['items'][number];

function rootExtra(a: GalleryAttrs): RootExtra {
  return {
    class: [a.crop ? 'fo-crop' : null],
    style: {
      '--fo-gallery-cols': String(a.columns),
      '--fo-gallery-cols-tablet': String(Math.min(a.columns, 3)),
      '--fo-gallery-cols-mobile': String(a.columns >= 4 ? 2 : 1),
      '--fo-gap': spaceValue(a.gap) ?? '0',
    },
  };
}

/** The items with new media added at the end (library alt text copied in), up to the limit. */
export function addItems(items: readonly Item[], media: readonly PickedMedia[]): Item[] {
  const added = media.map((m) => ({ mediaId: m.id, alt: typeof m.alt === 'string' ? m.alt : '', caption: [] }));
  return [...items, ...added].slice(0, GALLERY_MAX_ITEMS);
}

/** The items with one moved by `by` places. */
export function moveItem(items: readonly Item[], index: number, by: number): Item[] {
  const to = index + by;
  if (index < 0 || index >= items.length || to < 0 || to >= items.length) return [...items];
  const next = [...items];
  const [item] = next.splice(index, 1);
  next.splice(to, 0, item as Item);
  return next;
}

function ItemTools({ p, index, count, missingAlt }: { p: BlockEditProps<GalleryAttrs>; index: number; count: number; missingAlt: boolean }) {
  const editor = useEditor();
  const announce = useAnnounce();
  const a = useAttrs(p);
  const { t } = p.ctx;
  const n = index + 1;
  return (
    <>
      <span className={styles.itemTools} onKeyDown={keepKeys}>
        <IconButton
          icon={ChevronLeft}
          iconSize={16}
          label={t('blocks.gallery.move_earlier', { n })}
          disabled={index === 0}
          onClick={() => {
            p.setAttrs({ items: moveItem(a.items, index, -1) });
            announce(t('blocks.gallery.moved', { n, to: n - 1 }));
          }}
        />
        <IconButton
          icon={ChevronRight}
          iconSize={16}
          label={t('blocks.gallery.move_later', { n })}
          disabled={index === count - 1}
          onClick={() => {
            p.setAttrs({ items: moveItem(a.items, index, 1) });
            announce(t('blocks.gallery.moved', { n, to: n + 1 }));
          }}
        />
        <IconButton
          icon={X}
          iconSize={16}
          label={t('blocks.gallery.remove', { n })}
          onClick={() => {
            p.setAttrs({ items: a.items.filter((_item, i) => i !== index) });
            announce(t('blocks.gallery.removed', { n }));
          }}
        />
      </span>
      {missingAlt ? (
        <button type="button" className={styles.altBadge} onKeyDown={keepKeys} onClick={() => focusInspectorField(editor, p.block.id, `items.${index}.alt`)}>
          <TriangleAlert size={14} aria-hidden="true" focusable="false" />
          {t('blocks.gallery.alt_missing', { n })}
        </button>
      ) : null}
    </>
  );
}

export const galleryEdit = defineModule<GalleryAttrs>({
  type: 'core/gallery',
  needsPlaceholder: (block) => !Array.isArray(block.attrs.items) || block.attrs.items.length === 0,
  Placeholder(p) {
    const a = useAttrs(p);
    const root = useRootProps(p, a, rootExtra(a));
    return (
      <MediaPlaceholder
        blockId={p.block.id}
        tag="figure"
        root={root}
        icon={Images}
        label="blocks.gallery.title"
        help="blocks.gallery.placeholder_help"
        kinds={['image']}
        multiple
        onSelect={(media) => p.setAttrs({ items: addItems(a.items, media) })}
      />
    );
  },
  Edit(p) {
    const a = useAttrs(p);
    const root = useRootProps(p, a, rootExtra(a));
    const media = useMediaMany(a.items.map((item) => item.mediaId));
    const { RichText } = p;
    const active = isActive(p);
    return (
      <figure {...root}>
        <ul className="fo-gallery-items">
          {a.items.map((item, i) => {
            const entry = media[item.mediaId] ?? { status: 'loading' as const };
            let img;
            if (entry.status === 'ready') {
              const src = mediaUrl(entry.media, a.size);
              img = (
                <img
                  src={src.url}
                  alt={item.alt !== '' ? item.alt : entry.media.alt}
                  width={src.width ?? undefined}
                  height={src.height ?? undefined}
                  draggable={false}
                  {...(a.crop ? { style: { objectPosition: `${focalPercent(entry.media.focal.x)}% ${focalPercent(entry.media.focal.y)}%` } } : {})}
                />
              );
            } else {
              img = <MediaState entry={entry} />;
            }
            return (
              <li key={`${i}:${item.mediaId}`} className={cx('fo-gallery-item', styles.galleryItem)}>
                <figure>
                  {img}
                  {item.caption.length > 0 || active ? (
                    <RichText attr={`items.${i}.caption` as keyof GalleryAttrs & string} tag="figcaption" placeholder="blocks.gallery.item_caption_placeholder" />
                  ) : null}
                </figure>
                {p.isSelected ? <ItemTools p={p} index={i} count={a.items.length} missingAlt={item.alt.trim() === ''} /> : null}
              </li>
            );
          })}
        </ul>
        {a.caption.length > 0 || active ? <RichText attr="caption" tag="figcaption" className="fo-gallery-caption" /> : null}
      </figure>
    );
  },
  Toolbar(p) {
    const a = useAttrs(p);
    const announce = useAnnounce();
    const { t } = p.ctx;
    return (
      <ReplaceMediaButton
        label={t('blocks.gallery.add')}
        icon={ImagePlus}
        kinds={['image']}
        multiple
        onSelect={(media) => {
          const items = addItems(a.items, media);
          p.setAttrs({ items });
          announce(t('blocks.gallery.added', { count: items.length - a.items.length }));
        }}
      />
    );
  },
});
