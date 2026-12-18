// @folio/shared/registry (PLAN 4.4): BlockDef, BlockRegistry, canInsert, supports to attributes, translatable paths
// and the definition check.
export { BlockRegistry, BlockRegistryError } from './registry.js';
export { BLOCK_CATEGORIES } from './types.js';
export type { BlockCategory, BlockDef, ContainerDef, Orientation, RichTextField } from './types.js';
export { supportedStyleKeys, supportsShape, withSupports } from './supports.js';
export { expandPath, setAtPath, translatableValues } from './paths.js';
export type { PathValue } from './paths.js';
export { containerOrientation } from './orientation.js';
export { checkBlockDef } from './check.js';
export type { BlockDefIssue, BlockDefIssueCode } from './check.js';
