// core/columns (PLAN 4.5, 12.7): two to four core/column children in a grid of `ratios`. The columns render
// straight into the grid; the toolbar sets the layout in one step (count and widths), and the block settings hold
// the count, the widths, the gap and the stacking.
import { RATIO_PRESETS, type ColumnsAttrs } from '@folio/shared/blocks';
import { spaceValue } from '@folio/shared/render';
import { Columns3 } from 'lucide-react';
import { ratioPercentages, ratioValue } from '../editor/inspector/core';
import { useEditor } from '../editor/store/context';
import { getChildren, useChildren } from '../editor/store/selectors';
import { MenuButton, useAnnounce, type MenuEntry } from '../ui';
import { defineModule, useAttrs, useRootProps } from './common';

/** The grid template render() writes: one `<n>fr` per column. */
export function columnTemplate(ratios: readonly number[]): string {
  return ratios.map((r) => `${Math.min(12, Math.max(1, Math.trunc(r)))}fr`).join(' ');
}

export const columnsEdit = defineModule<ColumnsAttrs>({
  type: 'core/columns',
  Edit(p) {
    const a = useAttrs(p);
    const cls = [`fo-stack-${a.stackBelow}`, `fo-valign-${a.vAlign}`, a.reverseOnStack ? 'fo-reverse-on-stack' : null];
    const root = useRootProps(p, a, { class: cls, style: { '--fo-cols': columnTemplate(a.ratios), '--fo-gap': spaceValue(a.gap) ?? '0' } });
    const { InnerBlocks } = p;
    return (
      <div {...root}>
        <InnerBlocks orientation="horizontal" renderAppender={false} />
      </div>
    );
  },
  Toolbar(p) {
    const editor = useEditor();
    const announce = useAnnounce();
    const count = useChildren(p.block.id).length;
    const { t } = p.ctx;
    const current = ratioValue(Array.isArray(p.block.attrs.ratios) && p.block.attrs.ratios.length === count ? p.block.attrs.ratios : []);
    const items: MenuEntry[] = RATIO_PRESETS.map((preset) => ({
      id: ratioValue(preset),
      label: t('blocks.columns.preset', { count: preset.length, widths: ratioPercentages(preset) }),
      checked: ratioValue(preset) === current,
      onSelect: () => {
        const id = p.block.id;
        editor.transaction(() => {
          editor.actions.setColumnsCount(id, preset.length);
          editor.actions.updateAttrs(id, { ratios: [...preset] });
        });
        const after = getChildren(editor.doc.getState(), id).length;
        announce(t('blocks.columns.layout_changed', { count: after, widths: ratioPercentages(preset) }));
      },
    }));
    return <MenuButton label={t('blocks.columns.layout')} icon={Columns3} iconOnly size="small" items={items} />;
  },
});
