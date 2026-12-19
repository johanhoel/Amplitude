// core/cover (PLAN 4.5, 12.7): a background image under a color overlay, with child blocks in .fo-cover-inner.
// Without an image it is a block of overlay color. The toolbar picks, replaces or removes the background; the
// focal point, overlay, height and position are block settings.
import type { CoverAttrs } from '@folio/shared/blocks';
import { colorValue } from '@folio/shared/render';
import { ImageOff, ImagePlus, Replace } from 'lucide-react';
import { IconButton, useAnnounce } from '../ui';
import { defineModule, focalPercent, mod, useAttrs, useRootProps } from './common';
import { mediaUrl, ReplaceMediaButton, useMedia } from './media';

const TAGS = ['div', 'section', 'header'] as const;

export const coverEdit = defineModule<CoverAttrs>({
  type: 'core/cover',
  Edit(p) {
    const a = useAttrs(p);
    const root = useRootProps(p, a, {
      class: [mod('min-h', a.minHeight, 'auto'), mod('pos', a.contentPosition, 'center'), mod('text', a.textColor, 'light')],
      style: {
        '--fo-overlay': colorValue(a.overlay) ?? '#000000',
        '--fo-overlay-opacity': String(Math.min(100, Math.max(0, Math.round(a.overlayOpacity))) / 100),
      },
    });
    const entry = useMedia(a.mediaId);
    const media = entry?.status === 'ready' ? entry.media : null;
    const src = media === null ? null : mediaUrl(media, a.width === 'full' ? 'xlarge' : 'large');
    const focal = a.focal ?? media?.focal ?? { x: 0.5, y: 0.5 };
    const Tag = TAGS.includes(a.tag) ? a.tag : 'section';
    const { InnerBlocks } = p;
    return (
      <Tag {...root}>
        {src !== null ? (
          <img
            className="fo-cover-img"
            src={src.url}
            alt=""
            width={src.width ?? undefined}
            height={src.height ?? undefined}
            draggable={false}
            style={{ objectPosition: `${focalPercent(focal.x)}% ${focalPercent(focal.y)}%` }}
          />
        ) : null}
        <span className="fo-cover-overlay" aria-hidden="true" />
        <InnerBlocks className="fo-cover-inner" />
      </Tag>
    );
  },
  Toolbar(p) {
    const announce = useAnnounce();
    const { t } = p.ctx;
    const has = p.block.attrs.mediaId !== null && p.block.attrs.mediaId !== undefined;
    return (
      <>
        <ReplaceMediaButton
          label={t(has ? 'blocks.cover.background_replace' : 'blocks.cover.background_choose')}
          icon={has ? Replace : ImagePlus}
          kinds={['image']}
          onSelect={(media) => {
            const first = media[0];
            if (first === undefined) return;
            p.setAttrs({ mediaId: first.id, focal: null });
            announce(t('blocks.cover.background_set'));
          }}
        />
        {has ? (
          <IconButton
            icon={ImageOff}
            label={t('blocks.cover.background_remove')}
            onClick={() => {
              p.setAttrs({ mediaId: null, focal: null });
              announce(t('blocks.cover.background_removed'));
            }}
          />
        ) : null}
      </>
    );
  },
});
