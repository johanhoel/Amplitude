// The URL slug of the document panel (PLAN 12.9, 11.5): the live permalink and the check against
// GET /api/v1/slugs/check, which says whether the slug is free and suggests one that is.
import { useEffect, useState } from 'react';
import { api } from '../../app/api';

/** Wait after the last keystroke before the slug is checked. */
export const SLUG_CHECK_MS = 500;

/**
 * The post's address with `slug` in place of the slug it was saved with: the last path segment of `link` when it
 * is that slug. A link without it (a draft's `/?p=12`) comes back as it is.
 */
export function permalinkPreview(link: string, savedSlug: string, slug: string): string {
  if (link === '' || savedSlug === '' || slug === '' || slug === savedSlug) return link;
  let url: URL;
  try {
    url = new URL(link, 'http://folio.invalid');
  } catch {
    return link;
  }
  const parts = url.pathname.split('/');
  const last = parts[parts.length - 1] === '' ? parts.length - 2 : parts.length - 1;
  if (last < 0 || parts[last] !== savedSlug) return link;
  parts[last] = slug;
  url.pathname = parts.join('/');
  const absolute = /^[a-z][a-z0-9+.-]*:/i.test(link);
  return absolute ? url.toString() : `${url.pathname}${url.search}${url.hash}`;
}

export type SlugCheck =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'free' }
  | { state: 'taken'; suggestion: string }
  | { state: 'failed' };

export interface SlugCheckQuery {
  type: string;
  lang: string;
  slug: string;
  parentId: number | null;
  postId: number | null;
  /** The slug the post was saved with: it is always the post's own, so it is not checked. */
  savedSlug: string;
}

/** GET /api/v1/slugs/check for the slug being typed, 500 ms after the last change. */
export function useSlugCheck({ type, lang, slug, parentId, postId, savedSlug }: SlugCheckQuery): SlugCheck {
  const [result, setResult] = useState<{ key: string; check: SlugCheck } | null>(null);
  const skip = slug === '' || slug === savedSlug;
  const key = JSON.stringify([type, lang, slug, parentId, postId]);

  useEffect(() => {
    if (skip) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api
        .get<{ available: boolean; suggestion: string }>('/slugs/check', {
          query: { type, lang, slug, parentId: parentId ?? undefined, exclude: postId ?? undefined },
          signal: controller.signal,
        })
        .then((answer) => {
          setResult({ key, check: answer.available ? { state: 'free' } : { state: 'taken', suggestion: answer.suggestion } });
        })
        .catch(() => {
          if (!controller.signal.aborted) setResult({ key, check: { state: 'failed' } });
        });
    }, SLUG_CHECK_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [skip, key, type, lang, slug, parentId, postId]);

  if (skip) return { state: 'idle' };
  return result?.key === key ? result.check : { state: 'checking' };
}
