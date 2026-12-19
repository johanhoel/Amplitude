// core/heading (PLAN 4.5, 12.4): an <h1> to <h6> that is also the rich text field. The toolbar picks the level.
import type { HeadingAttrs } from '@folio/shared/blocks';
import { Heading1, Heading2, Heading3, Heading4, Heading5, Heading6, type LucideIcon } from 'lucide-react';
import { MenuButton, type MenuEntry } from '../ui';
import { defineModule, useAttrs, useRootProps } from './common';

const LEVELS = [1, 2, 3, 4, 5, 6] as const;
const ICONS: Record<number, LucideIcon> = { 1: Heading1, 2: Heading2, 3: Heading3, 4: Heading4, 5: Heading5, 6: Heading6 };

/** The level render() writes: 1 to 6. */
export function headingLevel(level: unknown): number {
  const n = typeof level === 'number' && Number.isFinite(level) ? Math.trunc(level) : 2;
  return Math.min(6, Math.max(1, n));
}

export const headingEdit = defineModule<HeadingAttrs>({
  type: 'core/heading',
  Edit(p) {
    const a = useAttrs(p);
    const root = useRootProps(p, a);
    const { RichText } = p;
    return <RichText attr="text" tag={`h${headingLevel(a.level)}`} rootProps={root} />;
  },
  Toolbar({ block, setAttrs, ctx }) {
    const level = headingLevel(block.attrs.level);
    const items: MenuEntry[] = LEVELS.map((n) => ({
      id: `h${n}`,
      label: ctx.t('blocks.heading.level', { level: n }),
      icon: ICONS[n],
      checked: n === level,
      onSelect: () => setAttrs({ level: n }),
    }));
    return <MenuButton label={ctx.t('blocks.heading.level_menu', { level })} icon={ICONS[level]} iconOnly size="small" items={items} />;
  },
});
