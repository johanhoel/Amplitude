// core/post-list (PLAN 4.5, 12.6): the list as the server renders it (POST /api/v1/blocks/render, in a sandboxed
// frame), inside the block's own root. The text shown when no posts match is edited in place while the block is
// selected; the query, layout and fields are block settings.
import type { PostListAttrs } from '@folio/shared/blocks';
import { ServerPreview } from '../editor/canvas/ServerPreview';
import { defineModule, isActive, mod, useAttrs, useRootProps } from './common';

export const postListEdit = defineModule<PostListAttrs>({
  type: 'core/post-list',
  Edit(p) {
    const a = useAttrs(p);
    const root = useRootProps(p, a, {
      class: [mod('layout', a.layout, 'grid')],
      style: { '--fo-post-cols': String(a.columns), '--fo-aspect': a.imageAspect },
    });
    const { RichText } = p;
    return (
      <div {...root}>
        <ServerPreview block={p.block} />
        {isActive(p) ? <RichText attr="emptyText" tag="p" className="fo-post-list-empty" /> : null}
      </div>
    );
  },
});
