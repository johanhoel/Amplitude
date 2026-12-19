// @folio/shared/blocks: the 31 core blocks of PLAN 4.5, one file each, and the helpers the server, the editor and
// plugins share with them: attribute validation with document paths (4.9), the click-to-load embed markup
// (ctx.embedPlaceholder), the html block sanitizer hook and the responsive image helpers.
import * as paragraph from './paragraph.js';
import * as heading from './heading.js';
import * as list from './list.js';
import * as quote from './quote.js';
import * as code from './code.js';
import * as table from './table.js';
import * as html from './html.js';
import * as section from './section.js';
import * as group from './group.js';
import * as columns from './columns.js';
import * as column from './column.js';
import * as cover from './cover.js';
import * as buttons from './buttons.js';
import * as button from './button.js';
import * as spacer from './spacer.js';
import * as divider from './divider.js';
import * as image from './image.js';
import * as gallery from './gallery.js';
import * as video from './video.js';
import * as audio from './audio.js';
import * as file from './file.js';
import * as embed from './embed.js';
import * as postList from './post-list.js';
import * as siteTitle from './site-title.js';
import * as siteTagline from './site-tagline.js';
import * as siteLogo from './site-logo.js';
import * as navigation from './navigation.js';
import * as languageSwitcher from './language-switcher.js';
import * as search from './search.js';
import * as socialLinks from './social-links.js';
import * as patternRef from './pattern-ref.js';
import type { BlockRegistry } from '../registry/registry.js';

const coreBlocks = [
  paragraph,
  heading,
  list,
  quote,
  code,
  table,
  html,
  section,
  group,
  columns,
  column,
  cover,
  buttons,
  button,
  spacer,
  divider,
  image,
  gallery,
  video,
  audio,
  file,
  embed,
  postList,
  siteTitle,
  siteTagline,
  siteLogo,
  navigation,
  languageSwitcher,
  search,
  socialLinks,
  patternRef,
];

/** Type names of the 31 core blocks, in the order of PLAN 4.5. */
export const CORE_BLOCK_TYPES: readonly string[] = coreBlocks.map((block) => block.blockType);

/** Registers the 31 core blocks. */
export function registerCoreBlocks(registry: BlockRegistry): void {
  for (const block of coreBlocks) {
    if (block.definition !== null) registry.register(block.definition);
  }
}

export { validateBlockAttrs, type AttrIssue, type ValidateAttrsResult } from './validate.js';
export { embedPlaceholder, embedPlaceholderBody, isFrameSrc, type EmbedPlaceholderInput } from './embed.js';
export { setHtmlSanitizer, inlineScriptHashes } from './html.js';
export { slotFor, sizesFor, takeEager, imgMarkup, type ImageSlot } from './images.js';
export { homeUrl } from './common.js';
export { postListQuery } from './post-list.js';
export { RATIO_PRESETS, emptyColumn } from './columns.js';
export type { ParagraphAttrs } from './paragraph.js';
export type { HeadingAttrs } from './heading.js';
export type { ListAttrs } from './list.js';
export type { QuoteAttrs } from './quote.js';
export type { CodeAttrs } from './code.js';
export type { TableAttrs } from './table.js';
export type { HtmlAttrs } from './html.js';
export type { SectionAttrs } from './section.js';
export type { GroupAttrs } from './group.js';
export type { ColumnsAttrs } from './columns.js';
export type { ColumnAttrs } from './column.js';
export type { CoverAttrs } from './cover.js';
export type { ButtonsAttrs } from './buttons.js';
export type { ButtonAttrs } from './button.js';
export type { SpacerAttrs } from './spacer.js';
export type { DividerAttrs } from './divider.js';
export type { ImageAttrs } from './image.js';
export type { GalleryAttrs } from './gallery.js';
export type { VideoAttrs } from './video.js';
export type { AudioAttrs } from './audio.js';
export type { FileAttrs } from './file.js';
export type { EmbedAttrs } from './embed.js';
export type { PostListAttrs } from './post-list.js';
export type { SiteTitleAttrs } from './site-title.js';
export type { SiteTaglineAttrs } from './site-tagline.js';
export type { SiteLogoAttrs } from './site-logo.js';
export type { NavigationAttrs } from './navigation.js';
export type { LanguageSwitcherAttrs } from './language-switcher.js';
export type { SearchAttrs } from './search.js';
export type { SocialLinksAttrs } from './social-links.js';
export type { PatternRefAttrs } from './pattern-ref.js';
