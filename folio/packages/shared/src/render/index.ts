// @folio/shared/render (PLAN 4.7 and 4.8): SafeHtml, html``, escaping, safeUrl, classes and custom properties,
// the RenderContext types, renderDocument and renderBlockStatic.
export {
  EMPTY,
  SafeHtml,
  attrs,
  classes,
  escapeAttr,
  escapeHtml,
  html,
  isSafeHtml,
  joinHtml,
  jsonScript,
  text,
  toSafeHtml,
  trustedHtml,
} from './html.js';
export type { Interp } from './html.js';
export { safeUrl } from './url.js';
export { blockAttrs, blockClass, colorValue, isSafeCssValue, spaceValue, styleVars } from './style.js';
export { renderBlockStatic, renderDocument } from './document.js';
export type {
  ArchiveView,
  AuthorView,
  DynamicData,
  HeadItem,
  ImageSizeName,
  ImageSources,
  ImageView,
  LanguageLinkView,
  MediaInfo,
  MenuItemView,
  PageKind,
  PostQuery,
  PostView,
  RenderContext,
  RenderError,
  RenderHooks,
  RenderMode,
  TermView,
  ThemeTokens,
} from './types.js';
