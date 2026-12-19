// core/spacer (PLAN 4.5): empty space of a spacing step or a pixel height. On the canvas it keeps the shell's
// role and name, so it can be selected and announced; the site writes aria-hidden on it.
import type { SpacerAttrs } from '@folio/shared/blocks';
import { spaceValue } from '@folio/shared/render';
import { defineModule, useAttrs, useRootProps } from './common';

/** The height render() writes into --fo-spacer. */
export function spacerHeight(height: SpacerAttrs['height']): string {
  if (typeof height === 'number') return `${Math.min(400, Math.max(8, Math.trunc(height)))}px`;
  return spaceValue(height) ?? '0';
}

export const spacerEdit = defineModule<SpacerAttrs>({
  type: 'core/spacer',
  Edit(p) {
    const a = useAttrs(p);
    const root = useRootProps(p, a, { style: { '--fo-spacer': spacerHeight(a.height) } });
    return <div {...root} />;
  },
});
