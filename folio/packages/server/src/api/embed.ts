// Embed URL resolution for the editor (PLAN 7.4, 4.5, 14.9): a pasted link, or the src of a pasted <iframe> map
// snippet, becomes a provider, an id, the frame src and a suggested aspect. Nothing is fetched. Owner: W4.
import type { Router } from 'express';
import { z } from 'zod';
import { extractIframeSrc, parseEmbedUrl } from '@folio/shared/util';
import type { AppDeps } from '../app.js';
import { requireCap } from '../auth/guard.js';
import { HttpError, parseWith } from '../runtime/errors.js';

const resolveQuery = z.object({ url: z.string().min(1).max(20_000) }).strict();

export function register(router: Router, _deps: AppDeps): void {
  router.get('/embed/resolve', async (req, res) => {
    await requireCap(res, 'edit_posts');
    const { url } = parseWith(resolveQuery, req.query);
    const text = url.trim();
    const src = text.startsWith('<') ? extractIframeSrc(text) : text;
    const info = src === null ? null : parseEmbedUrl(src);
    if (!info) {
      // i18n-keys: content.validation.embed_provider_not_allowed
      throw new HttpError(422, 'embed_provider_not_allowed', undefined, {}, {
        details: [{ path: 'url', key: 'content.validation.embed_provider_not_allowed' }],
      });
    }
    res.json({ provider: info.provider, embedId: info.embedId, src: info.src, aspect: info.aspect });
  });
}
