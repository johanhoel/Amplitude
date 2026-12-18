// @folio/shared/blocks: the 31 core blocks of PLAN 4.5, one file each. Phase 0 writes the full list, so a later
// pull request only edits its own block file (PLAN 3.2).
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

/** Registers every core block that has a definition. Before P1 no block has one, so this registers nothing. */
export function registerCoreBlocks(registry: BlockRegistry): void {
  for (const block of coreBlocks) {
    if (block.definition !== null) registry.register(block.definition);
  }
}
