// core/video (PLAN 4.5, 12.4): a library video in a <figure> with its caption. It never plays by itself on the
// canvas; autoplay, loop, muted and the poster are block settings.
import type { VideoAttrs } from '@folio/shared/blocks';
import { Replace, Video } from 'lucide-react';
import { defineModule, isActive, useAttrs, useRootProps } from './common';
import { MediaPlaceholder, MediaState, mediaUrl, ReplaceMediaButton, useMedia } from './media';

export const videoEdit = defineModule<VideoAttrs>({
  type: 'core/video',
  needsPlaceholder: (block) => (block.attrs.mediaId ?? null) === null,
  Placeholder(p) {
    const a = useAttrs(p);
    const root = useRootProps(p, a);
    return (
      <MediaPlaceholder
        blockId={p.block.id}
        tag="figure"
        root={root}
        icon={Video}
        label="blocks.video.title"
        help="blocks.video.placeholder_help"
        kinds={['video']}
        onSelect={(media) => {
          const first = media[0];
          if (first !== undefined) p.setAttrs({ mediaId: first.id });
        }}
      />
    );
  },
  Edit(p) {
    const a = useAttrs(p);
    const root = useRootProps(p, a);
    const entry = useMedia(a.mediaId);
    const poster = useMedia(a.posterId);
    const { RichText } = p;
    const posterUrl = poster?.status === 'ready' ? mediaUrl(poster.media, 'large').url : undefined;
    return (
      <figure {...root}>
        {entry?.status === 'ready' ? (
          <video
            src={entry.media.url}
            controls
            preload="metadata"
            muted={a.muted || a.autoplay}
            loop={a.loop}
            poster={posterUrl}
            width={entry.media.width ?? undefined}
            height={entry.media.height ?? undefined}
          />
        ) : (
          <MediaState entry={entry} />
        )}
        {a.caption.length > 0 || isActive(p) ? <RichText attr="caption" tag="figcaption" /> : null}
      </figure>
    );
  },
  Toolbar(p) {
    return (
      <ReplaceMediaButton
        label={p.ctx.t('blocks.video.replace')}
        icon={Replace}
        kinds={['video']}
        onSelect={(media) => {
          const first = media[0];
          if (first !== undefined) p.setAttrs({ mediaId: first.id });
        }}
      />
    );
  },
});
