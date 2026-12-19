// Edit modules of the 31 core blocks (PLAN 12.5). Phase 0 writes the full list as stubs, so a later pull request
// only edits its own block file.
import type { BlockEditModule } from '../editor/api';
import { paragraphEdit } from './paragraph';
import { headingEdit } from './heading';
import { listEdit } from './list';
import { quoteEdit } from './quote';
import { codeEdit } from './code';
import { tableEdit } from './table';
import { htmlEdit } from './html';
import { sectionEdit } from './section';
import { groupEdit } from './group';
import { columnsEdit } from './columns';
import { columnEdit } from './column';
import { coverEdit } from './cover';
import { buttonsEdit } from './buttons';
import { buttonEdit } from './button';
import { spacerEdit } from './spacer';
import { dividerEdit } from './divider';
import { imageEdit } from './image';
import { galleryEdit } from './gallery';
import { videoEdit } from './video';
import { audioEdit } from './audio';
import { fileEdit } from './file';
import { embedEdit } from './embed';
import { postListEdit } from './post-list';
import { siteTitleEdit } from './site-title';
import { siteTaglineEdit } from './site-tagline';
import { siteLogoEdit } from './site-logo';
import { navigationEdit } from './navigation';
import { languageSwitcherEdit } from './language-switcher';
import { searchEdit } from './search';
import { socialLinksEdit } from './social-links';
import { patternRefEdit } from './pattern-ref';

const modules: BlockEditModule[] = [
  paragraphEdit,
  headingEdit,
  listEdit,
  quoteEdit,
  codeEdit,
  tableEdit,
  htmlEdit,
  sectionEdit,
  groupEdit,
  columnsEdit,
  columnEdit,
  coverEdit,
  buttonsEdit,
  buttonEdit,
  spacerEdit,
  dividerEdit,
  imageEdit,
  galleryEdit,
  videoEdit,
  audioEdit,
  fileEdit,
  embedEdit,
  postListEdit,
  siteTitleEdit,
  siteTaglineEdit,
  siteLogoEdit,
  navigationEdit,
  languageSwitcherEdit,
  searchEdit,
  socialLinksEdit,
  patternRefEdit,
];

/** Core block type to its edit module. */
export const coreEditModules: Readonly<Record<string, BlockEditModule>> = Object.fromEntries(
  modules.map((module) => [module.type, module]),
);
