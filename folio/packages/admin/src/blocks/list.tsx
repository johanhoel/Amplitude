// core/list (PLAN 4.5, 12.4): a <ul> or <ol> that is also the rich text field; Tab and Shift+Tab nest items. The
// toolbar switches between bullets and numbers; the first number is a block setting.
import type { ListAttrs } from '@folio/shared/blocks';
import { List, ListOrdered } from 'lucide-react';
import { withListType } from '../editor/inspector/core';
import { IconButton } from '../ui';
import { defineModule, useAttrs, useRootProps } from './common';

export const listEdit = defineModule<ListAttrs>({
  type: 'core/list',
  Edit(p) {
    const a = useAttrs(p);
    const root = useRootProps(p, a);
    const { RichText } = p;
    return <RichText attr="items" tag={a.items.type === 'orderedList' ? 'ol' : 'ul'} rootProps={root} />;
  },
  Toolbar(p) {
    const a = useAttrs(p);
    const ordered = a.items.type === 'orderedList';
    const set = (type: 'bulletList' | 'orderedList') => {
      if ((type === 'orderedList') !== ordered) p.setAttrs({ items: withListType(a.items, type) });
    };
    return (
      <>
        <IconButton icon={List} label={p.ctx.t('blocks.list.bulleted')} aria-pressed={!ordered} onClick={() => set('bulletList')} />
        <IconButton icon={ListOrdered} label={p.ctx.t('blocks.list.numbered')} aria-pressed={ordered} onClick={() => set('orderedList')} />
      </>
    );
  },
});
