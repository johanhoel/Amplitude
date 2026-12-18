// Mounts every API module (PLAN 3.1, 3.2, 7.4). Phase 0 writes the full list, so a later pull request only edits
// its own module. Each module exports register(router, deps) (PLAN 3.5); a module that is not built yet answers
// its routes with notImplemented(phase).
//
// Order matters where paths overlap: languages.ts before settings.ts (/settings/languages), translations.ts and
// revisions.ts before posts.ts (/posts/:id/...), commands.ts before ext.ts.
import type { RequestHandler, Router } from 'express';
import { type AppDeps, HttpError } from '../app.js';
import * as install from './install.js';
import * as auth from './auth.js';
import * as i18n from './i18n.js';
import * as languages from './languages.js';
import * as settings from './settings.js';
import * as users from './users.js';
import * as health from './health.js';
import * as jobs from './jobs.js';
import * as privacy from './privacy.js';
import * as webhooks from './webhooks.js';
import * as updates from './updates.js';
import * as translations from './translations.js';
import * as revisions from './revisions.js';
import * as posts from './posts.js';
import * as search from './search.js';
import * as embed from './embed.js';
import * as terms from './terms.js';
import * as importExport from './import.js';
import * as media from './media.js';
import * as comments from './comments.js';
import * as dashboard from './dashboard.js';
import * as menus from './menus.js';
import * as themes from './themes.js';
import * as customize from './customize.js';
import * as parts from './parts.js';
import * as templates from './templates.js';
import * as starters from './starters.js';
import * as plugins from './plugins.js';
import * as commands from './commands.js';
import * as ext from './ext.js';
import * as blocks from './blocks.js';
import * as editorActions from './editor-actions.js';

/** The delivery phases of PLAN 18.2. */
export type Phase = 'P0' | 'P1' | 'P2' | 'P3' | 'P4' | 'P5';

interface ApiModule {
  register(router: Router, deps: AppDeps): void;
}

const modules: readonly ApiModule[] = [
  install,
  auth,
  i18n,
  languages,
  settings,
  users,
  health,
  jobs,
  privacy,
  webhooks,
  updates,
  translations,
  revisions,
  posts,
  search,
  embed,
  terms,
  importExport,
  media,
  comments,
  dashboard,
  menus,
  themes,
  customize,
  parts,
  templates,
  starters,
  plugins,
  commands,
  ext,
  blocks,
  editorActions,
];

/** Registers every API module on the /api/v1 router, in the order above. */
export function registerApi(router: Router, deps: AppDeps): void {
  for (const module of modules) module.register(router, deps);
}

/**
 * Handler for the routes of a module that is not built yet: 501 `not_implemented` in the error shape of PLAN 7.2,
 * with the phase that builds it in the message variables (`server.errors.not_implemented`, {phase}).
 */
export function notImplemented(phase: Phase): RequestHandler {
  return (_req, _res, next) => {
    next(new HttpError(501, 'not_implemented', undefined, { phase }));
  };
}
