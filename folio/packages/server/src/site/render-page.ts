// Rendering a page of the public site (PLAN 8.3, 3.5): query, template hierarchy, layout, the post's blocks,
// template parts, head items and the page CSP. W6 builds it with the site router in P1.
import type { Request, Response } from 'express';
import type { Post } from '@folio/shared/hooks';
import type { PostQuery, RenderContext } from '@folio/shared/render';
import { notImplementedError } from '../runtime/errors.js';

/** What the site router (8.2) resolved a request to: the template hierarchy request (8.5) and its query. */
export interface ResolvedView {
  kind:
    | 'front-page'
    | 'home'
    | 'single'
    | 'page'
    | 'category'
    | 'tag'
    | 'taxonomy'
    | 'post-type-archive'
    | 'author'
    | 'date'
    | 'search'
    | '404';
  query: PostQuery;
  lang: string;
}

export interface RenderContextOptions {
  mode: 'site' | 'preview' | 'editor';
  lang: string;
  post?: Post;
}

export function createRenderContext(_req: Request, _opts: RenderContextOptions): RenderContext {
  throw notImplementedError('P1', 'the public site');
}

export async function renderSitePage(_req: Request, _res: Response, _view: ResolvedView): Promise<void> {
  throw notImplementedError('P1', 'the public site');
}
