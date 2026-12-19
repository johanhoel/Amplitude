// core/audio (PLAN 4.5, 12.4): a library audio file with the browser's player and a caption.
import type { AudioAttrs } from '@folio/shared/blocks';
import { AudioLines, Replace } from 'lucide-react';
import { defineModule, isActive, useAttrs, useRootProps } from './common';
import { MediaPlaceholder, MediaState, ReplaceMediaButton, useMedia } from './media';

export const audioEdit = defineModule<AudioAttrs>({
  type: 'core/audio',
  needsPlaceholder: (block) => (block.attrs.mediaId ?? null) === null,
  Placeholder(p) {
    const a = useAttrs(p);
    const root = useRootProps(p, a);
    return (
      <MediaPlaceholder
        blockId={p.block.id}
        tag="figure"
        root={root}
        icon={AudioLines}
        label="blocks.audio.title"
        help="blocks.audio.placeholder_help"
        kinds={['audio']}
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
    const { RichText } = p;
    return (
      <figure {...root}>
        {entry?.status === 'ready' ? <audio src={entry.media.url} controls preload="metadata" loop={a.loop} /> : <MediaState entry={entry} />}
        {a.caption.length > 0 || isActive(p) ? <RichText attr="caption" tag="figcaption" /> : null}
      </figure>
    );
  },
  Toolbar(p) {
    return (
      <ReplaceMediaButton
        label={p.ctx.t('blocks.audio.replace')}
        icon={Replace}
        kinds={['audio']}
        onSelect={(media) => {
          const first = media[0];
          if (first !== undefined) p.setAttrs({ mediaId: first.id });
        }}
      />
    );
  },
});
