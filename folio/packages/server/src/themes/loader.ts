// The theme loader (PLAN 8.6, 3.5): reads theme.json from the bundled and installed themes, merges a child over
// its parent and answers for the active theme. W6 builds it with the base theme in P1.
import type { FieldSchema } from '@folio/shared/fields';
import type { ThemeTokens } from '@folio/shared/render';
import { notImplementedError } from '../runtime/errors.js';

/** theme.json (8.6.2). Names, labels and descriptions are keys in the `theme.<id>` domain. */
export interface ThemeManifest {
  id: string;
  name: string;
  version: string;
  description: string;
  author: string;
  /** Child themes only; one level of inheritance. */
  parent?: string;
  /** A semver range. */
  requires: { folio: string };
  screenshot: string;
  tokens: ThemeTokens;
  settings: Record<string, FieldSchema & { output?: { cssVar?: string; bodyClass?: string } }>;
  /** Grouping on the Customize screen. */
  sections?: { id: string; title: string; fields: string[] }[];
  layouts: Record<string, { label: string; file: string; parts: Record<string, boolean>; postTypes?: string[] }>;
  /** The layout of archives, search and 404; default 'default'. */
  archiveLayout?: string;
  areas: Record<string, { label: string; default: string; tag?: 'header' | 'footer' | 'aside' | 'div' }>;
  /** Location to label key. */
  menus: Record<string, string>;
  /** Default 3. */
  menuDepth?: number;
  styles: { content: string[]; site: string[] };
  /** Progressive enhancement only. */
  scripts?: string[];
  editor?: { canvasBackground?: string };
}

/** A child's manifest merged over its parent's (8.6.3), and the folders its files are looked up in. */
export interface MergedTheme extends ThemeManifest {
  /** The child's folder first, then the parent's. */
  dirs: string[];
}

export function activeTheme(): MergedTheme {
  throw notImplementedError('P1', 'themes');
}

export function themeTokens(): ThemeTokens {
  throw notImplementedError('P1', 'themes');
}
