// @folio/shared/caps (PLAN 6): roles, the capability table, post type capability sets, mapMetaCap() and can().
export {
  ADMIN_ONLY_CAPS,
  CAPABILITY_TABLE,
  CORE_CAPABILITIES,
  FILE_MOD_CAPS,
  ROLES,
  ROLE_CAPABILITIES,
  UNFILTERED_HTML,
  capabilitySet,
  clampFilteredCapabilities,
  isPluginCapabilityName,
  isRole,
  roleAtLeast,
  roleCapabilities,
} from './table.js';
export type { CapabilitySet, Role, RoleCapabilityOptions } from './table.js';
export { DO_NOT_ALLOW, META_CAPS, can, isMetaCap, mapMetaCap } from './meta.js';
export type { CapComment, CapMedia, CapPost, CapTerm, CapUser, CapUserTarget, MetaCap, MetaCapObjects } from './meta.js';
