// The core block inspectors (PLAN 12.2): controls drawn above the type's fields where a field schema cannot say
// it (column count, the embed address, the list type, a cover's focal point).
import type { ComponentType } from 'react';
import { ColumnsInspector } from './ColumnsInspector';
import { CoverInspector } from './CoverInspector';
import { EmbedInspector } from './EmbedInspector';
import { ListInspector } from './ListInspector';

export { CORE_FIELDS, coreLabelKeys, optionKey, type CoreFieldSet } from './fields';
export { ColumnsInspector, RATIO_PRESETS, ratioPercentages, ratioValue } from './ColumnsInspector';
export { CoverInspector, focalUnit } from './CoverInspector';
export { EmbedInspector, embedUrlOf, resolveEmbed, type EmbedResolved } from './EmbedInspector';
export { ListInspector, withListStart, withListType } from './ListInspector';

export const CORE_CONTROLS: Readonly<Record<string, ComponentType<{ blockId: string }>>> = {
  'core/columns': ColumnsInspector,
  'core/cover': CoverInspector,
  'core/embed': EmbedInspector,
  'core/list': ListInspector,
};
