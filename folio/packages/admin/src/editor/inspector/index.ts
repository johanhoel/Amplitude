// The inspector (PLAN 12.8): the Block tab, the core block inspectors, the style panels and SchemaInspector.
export { BlockInspector, firstMissingAltField, useInspectedBlock } from './BlockInspector';
export { INSPECTOR_ID, Inspector, type InspectorProps } from './Inspector';
export { NUMBER_CODEC, SchemaInspector, inspectorIdPrefix, type FieldCodec, type SchemaInspectorProps } from './SchemaInspector';
export { StylePanels, fontSizesOf, nextColor, nextHideOn, nextSpacing, paletteOf, type StylePanelsProps } from './StylePanels';
export { blocksMissingAlt, missingAltCount } from './alt-text';
export { BlockPanelScope, useEditContext, useEditProps } from './edit-props';
export { focusInspectorField, inspectorFieldId, inspectorFocusStore, takeFieldFocus, useFieldFocusRequest, useInspectorFocus } from './focus';
export * from './core';
