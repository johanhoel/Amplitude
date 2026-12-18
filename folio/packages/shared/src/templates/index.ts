// @folio/shared/templates (PLAN 10): the file types of page templates, patterns, template parts and starter
// sites, their zod schemas and limits, template ids, and the marker resolver.

export type {
  TextMarker, Marker, MediaMarker, LinkMarker, DateMarker, TemplateBlock,
  TemplateScope, TemplateSource, TemplateSummary, Template, PageTemplateCategory, PageTemplateFile,
  TemplateFileEntry, TemplateFile,
  PatternCategory, PatternFile, Pattern, PatternSummary,
  PartFile,
  StarterOptionName, StarterPage, StarterPost, StarterMenuItem, StarterFile,
} from './types.js';
export { TEMPLATE_LIMITS } from './limits.js';
export { TEMPLATE_SLUG_RE, parseTemplateId, isBuiltinTemplateId } from './ids.js';
export type { TemplateIdParts } from './ids.js';
export {
  PAGE_TEMPLATE_CATEGORIES, PATTERN_CATEGORIES,
  textMarkerSchema, markerSchema, mediaMarkerSchema, linkMarkerSchema, dateMarkerSchema,
  isTextMarker, isMediaMarker, isLinkMarker, isDateMarker,
  templateBlockSchema, templateBlocksSchema,
  pageTemplateFileSchema, patternFileSchema, partFileSchema, starterMenuItemSchema, starterFileSchema,
  templateFileEntrySchema, templateFileSchema,
} from './schemas.js';
export { resolveTemplate } from './resolve.js';
export type { ResolveMode, ResolveTemplateOptions } from './resolve.js';
