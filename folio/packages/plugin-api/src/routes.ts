// Plugin routes and middleware (PLAN 9.10). API routes live under /api/v1/ext/<plugin> with the normal CSRF check;
// public routes under /x/<plugin> and /<prefix>/x/<plugin> take no-JS form posts and check an api.antiforgery
// token. Errors use the format of 7.2: `throw new api.HttpError(404, 'not_found')`.
import type { UploadedFile } from '@folio/shared/fields';
import type { User } from '@folio/shared/hooks';
import type { SafeHtml } from '@folio/shared/render';
import type { Request as ExpressRequest, Response as ExpressResponse } from 'express';
import type { z } from 'zod';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface RateLimit {
  windowS: number;
  max: number;
}

export interface RouteCtx {
  user: User | null;
  ip: string;
  /** The upload of a route with `upload`, written to /data/tmp. */
  file?: UploadedFile;
  can(cap: string, o?: unknown): boolean;
  /**
   * Public routes: the page language from the path prefix. API routes: the `?lang` query when given, else the
   * default content language.
   */
  lang: string;
  /** The user's admin language (11.1); Accept-Language without a session. */
  adminLang: string;
}

export interface RenderPageOptions {
  title: string;
  html: SafeHtml;
  status?: number;
  noindex?: boolean;
}

export interface PublicRouteCtx extends RouteCtx {
  /** Renders a page through the active theme and ends the response. */
  renderPage(p: RenderPageOptions): Promise<void>;
}

export interface ApiRouteDef {
  method: HttpMethod;
  /** An Express 5 path under /api/v1/ext/<plugin>. */
  path: string;
  capability: string | 'public';
  body?: z.ZodType;
  query?: z.ZodType;
  rateLimit?: RateLimit;
  /** Multipart to /data/tmp; the file arrives as ctx.file. */
  upload?: { field: string; maxMb: number; accept?: string[] };
  /** Needs a recent POST /auth/confirm-password (5 min). */
  confirmPassword?: boolean;
  /** The handler writes to res itself (downloads). */
  stream?: boolean;
  /** A returned value is sent as JSON. */
  handler(req: ExpressRequest, res: ExpressResponse, ctx: RouteCtx): unknown;
}

export interface PublicRouteDef {
  method: 'GET' | 'POST';
  /** Mounted at /x/<plugin><path> and /<prefix>/x/<plugin><path>. */
  path: string;
  rateLimit?: RateLimit;
  /** urlencoded or JSON. */
  body?: z.ZodType;
  handler(req: ExpressRequest, res: ExpressResponse, ctx: PublicRouteCtx): unknown;
}

export type MiddlewarePhase = 'early' | 'after_session';
export type MiddlewareArea = 'site' | 'api' | 'admin' | 'preview' | 'plugin-public' | 'uploads';

/** `renderPage` in middleware also takes a layout and response headers. */
export interface MiddlewareRenderPageOptions extends RenderPageOptions {
  layout?: string;
  headers?: Record<string, string>;
}

export interface MiddlewareRenderPostOptions {
  status?: number;
  noindex?: boolean;
  headers?: Record<string, string>;
}

/**
 * What a middleware handler gets besides req, res and next. In `early` the user is always null. `renderPage` and
 * `renderPost` exist in `after_session` for the `site` area only; they render through the active theme in the
 * request's language, apply the page hooks of 8.3, end the response and are never cacheable.
 */
export interface MiddlewareContext {
  area: string;
  lang: string | null;
  ip: string;
  hasSessionCookie: boolean;
  user: User | null;
  renderPage?(p: MiddlewareRenderPageOptions): Promise<void>;
  /** That post in its own layout, read regardless of its status. */
  renderPost?(id: number, o?: MiddlewareRenderPostOptions): Promise<void>;
}

/**
 * A middleware may end the response (cache hit, redirect, 503); one that answers sets
 * `res.locals.folioServedBy = '<plugin id>'`. One that lets through a request other visitors would be refused sets
 * `res.locals.folioPrivate = true`, so core reports the page as not cacheable.
 */
export interface MiddlewareDef {
  phase: MiddlewarePhase;
  /** Default ['site']. */
  areas?: MiddlewareArea[];
  priority?: number;
  handler(req: ExpressRequest, res: ExpressResponse, next: () => void, ctx: MiddlewareContext): unknown;
}
