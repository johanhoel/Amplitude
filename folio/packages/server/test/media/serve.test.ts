// Rendering lookups and /uploads (PLAN 4.5, 4.7, 13.6, 14.7): mediaInfo, imageSources and the headers of the
// uploads handler, which app.ts mounts at step 6 of the pipeline (8.1).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MediaInfo } from '@folio/shared/render';
import { filteredImageSources, imageSources, mediaInfo, serveUploads } from '../../src/media/serve.js';
import { addFilter } from '../../src/runtime/hooks.js';
import { installSite, makeSite, signIn, type TestSite } from '../support.js';
import { png, upload } from './helpers.js';

const info: MediaInfo = {
  id: 7,
  url: '/uploads/2026/12/harbour-x7k2p9.jpg',
  mime: 'image/jpeg',
  width: 2400,
  height: 1600,
  alt: 'Harbour',
  focal: { x: 0.5, y: 0.5 },
  sizes: {
    thumbnail: { file: '2026/12/harbour-x7k2p9-300x300.jpg', width: 300, height: 300, filesize: 1 },
    medium: { file: '2026/12/harbour-x7k2p9-768x512.jpg', width: 768, height: 512, filesize: 1 },
    large: { file: '2026/12/harbour-x7k2p9-1280x853.jpg', width: 1280, height: 853, filesize: 1 },
    xlarge: { file: '2026/12/harbour-x7k2p9-1920x1280.jpg', width: 1920, height: 1280, filesize: 1 },
  },
  variants: {},
};

describe('imageSources', () => {
  it('gives the size as src with a srcset over every size of the same shape', () => {
    expect(imageSources(info, 'large')).toEqual({
      src: '/uploads/2026/12/harbour-x7k2p9-1280x853.jpg',
      srcset:
        '/uploads/2026/12/harbour-x7k2p9-768x512.jpg 768w, /uploads/2026/12/harbour-x7k2p9-1280x853.jpg 1280w, ' +
        '/uploads/2026/12/harbour-x7k2p9-1920x1280.jpg 1920w, /uploads/2026/12/harbour-x7k2p9.jpg 2400w',
      sizes: '(max-width: 1280px) 100vw, 1280px',
      width: 1280,
      height: 853,
      sources: [],
    });
  });

  it('uses the sizes attribute it is given', () => {
    expect(imageSources(info, 'medium', '(min-width: 60rem) 33vw, 100vw').sizes).toBe('(min-width: 60rem) 33vw, 100vw');
  });

  it('keeps the cropped thumbnail out of a wide srcset, and the wide sizes out of the thumbnail', () => {
    expect(imageSources(info, 'xlarge').srcset).not.toContain('300x300');
    expect(imageSources(info, 'thumbnail')).toMatchObject({
      src: '/uploads/2026/12/harbour-x7k2p9-300x300.jpg',
      srcset: '/uploads/2026/12/harbour-x7k2p9-300x300.jpg 300w',
      width: 300,
      height: 300,
    });
  });

  it('falls back to the original for full and for a size the original was too small for', () => {
    const small: MediaInfo = {
      ...info,
      url: '/uploads/2026/12/dot-abcdef.png',
      width: 640,
      height: 480,
      sizes: { thumbnail: { file: '2026/12/dot-abcdef-300x300.png', width: 300, height: 300, filesize: 1 } },
    };
    expect(imageSources(small, 'large')).toMatchObject({
      src: '/uploads/2026/12/dot-abcdef.png',
      srcset: '/uploads/2026/12/dot-abcdef.png 640w',
      width: 640,
      height: 480,
    });
    expect(imageSources(info, 'full')).toMatchObject({ src: info.url, width: 2400, height: 1600 });
  });

  it('gives a plain src for an image without dimensions', () => {
    const svg: MediaInfo = { ...info, mime: 'image/svg+xml', width: null, height: null, sizes: {} };
    expect(imageSources(svg, 'large')).toEqual({ src: info.url, srcset: '', sizes: '', width: 0, height: 0, sources: [] });
  });

  it('lets media.image_sources add picture sources', async () => {
    addFilter('media.image_sources', (value, ctx) => ({
      ...value,
      sources: [{ type: 'image/webp', srcset: `${ctx.media.url.replace(/\.jpg$/, '.webp')} 2400w` }],
    }));
    const out = await filteredImageSources(info, 'large');
    expect(out.sources).toEqual([{ type: 'image/webp', srcset: '/uploads/2026/12/harbour-x7k2p9.webp 2400w' }]);
    expect(out.src).toBe('/uploads/2026/12/harbour-x7k2p9-1280x853.jpg');
  });
});

describe('mediaInfo', () => {
  let site: TestSite;
  beforeEach(async () => {
    site = await makeSite();
    await installSite(site);
  });
  afterEach(() => site.close());

  it('reads a row with its sizes for RenderContext.media', async () => {
    const admin = await signIn(site);
    const res = await upload(admin, await png(1000, 500), 'banner.png', { alt: 'Banner' });
    const m = mediaInfo(res.body.id);
    expect(m).toMatchObject({ id: res.body.id, url: res.body.url, mime: 'image/png', width: 1000, height: 500, alt: 'Banner' });
    expect(m?.focal).toEqual({ x: 0.5, y: 0.5 });
    expect(m?.sizes['medium']).toMatchObject({ width: 768, height: 384 });
    expect(m?.sizes['medium']?.file).toMatch(/^\d{4}\/\d{2}\/banner-[a-z0-9]{6}-768x384\.png$/);
    expect(m?.variants).toEqual({});
    const sources = imageSources(m as MediaInfo, 'medium');
    expect(sources.srcset.split(', ')).toHaveLength(2);
    expect(mediaInfo(999)).toBeUndefined();
    expect(mediaInfo(-1)).toBeUndefined();
  });
});

describe('serveUploads', () => {
  let site: TestSite;
  let app: express.Express;

  beforeEach(async () => {
    site = await makeSite();
    const root = site.paths.uploads;
    mkdirSync(join(root, '2026', '12'), { recursive: true });
    writeFileSync(join(root, '2026', '12', 'harbour-x7k2p9.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
    writeFileSync(join(root, '2026', '12', 'harbour-x7k2p9-768x512.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
    writeFileSync(join(root, '2026', '12', 'menu-abc123.pdf'), '%PDF-1.4\n');
    writeFileSync(join(root, '2026', '12', 'notes-abc123.txt'), 'plain words');
    writeFileSync(join(root, '2026', '12', 'clip-abc123.mp4'), Buffer.alloc(16));
    writeFileSync(join(root, '2026', '12', 'odd-abc123.heic'), Buffer.alloc(16));
    writeFileSync(join(root, '2026', '12', '.hidden.part'), 'x');
    mkdirSync(join(site.paths.uploadsTrash, '2026', '12'), { recursive: true });
    writeFileSync(join(site.paths.uploadsTrash, '2026', '12', 'old-abc123.jpg'), Buffer.from([0xff, 0xd8, 0xff]));
    writeFileSync(join(site.dir, 'secret.txt'), 'outside');
    app = express();
    app.use('/uploads', serveUploads(root));
    app.use((err: { status?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      res.status(err.status ?? 500).send('error');
    });
  });
  afterEach(() => site.close());

  const SANDBOX = "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox";

  it('serves images inline with nosniff and the sandbox CSP; sizes cache for a year', async () => {
    const original = await request(app).get('/uploads/2026/12/harbour-x7k2p9.jpg');
    expect(original.status).toBe(200);
    expect(original.headers['content-type']).toBe('image/jpeg');
    expect(original.headers['x-content-type-options']).toBe('nosniff');
    expect(original.headers['content-security-policy']).toBe(SANDBOX);
    expect(original.headers['content-disposition']).toBeUndefined();
    expect(original.headers['cache-control']).toBe('public, max-age=86400');
    const size = await request(app).get('/uploads/2026/12/harbour-x7k2p9-768x512.jpg');
    expect(size.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    const video = await request(app).get('/uploads/2026/12/clip-abc123.mp4');
    expect(video.headers['content-type']).toBe('video/mp4');
    expect(video.headers['content-disposition']).toBeUndefined();
  });

  it('sends everything that is not image, video or audio as an attachment', async () => {
    for (const [path, type] of [
      ['/uploads/2026/12/menu-abc123.pdf', 'application/pdf'],
      ['/uploads/2026/12/notes-abc123.txt', 'text/plain; charset=utf-8'],
      ['/uploads/2026/12/odd-abc123.heic', 'application/octet-stream'],
    ] as const) {
      const res = await request(app).get(path);
      expect(res.status, path).toBe(200);
      expect(res.headers['content-type'], path).toBe(type);
      expect(res.headers['content-disposition'], path).toBe('attachment');
      expect(res.headers['content-security-policy'], path).toBe(SANDBOX);
      expect(res.headers['x-content-type-options'], path).toBe('nosniff');
    }
  });

  it('never serves the trash, dot-files, folders or anything outside uploads/', async () => {
    for (const path of [
      '/uploads/.trash/2026/12/old-abc123.jpg',
      '/uploads/2026/12/.hidden.part',
      '/uploads/%2etrash/2026/12/old-abc123.jpg',
      '/uploads/2026/12/',
      '/uploads/2026',
      '/uploads/..%2fsecret.txt',
      '/uploads/2026/..%2f..%2f..%2fsecret.txt',
      '/uploads/2026/12/nothing.jpg',
    ]) {
      const res = await request(app).get(path);
      expect(res.status, path).toBeGreaterThanOrEqual(400);
      expect(res.text, path).not.toContain('outside');
    }
  });

  it('answers only GET and HEAD', async () => {
    expect((await request(app).head('/uploads/2026/12/harbour-x7k2p9.jpg')).status).toBe(200);
    expect((await request(app).post('/uploads/2026/12/harbour-x7k2p9.jpg')).status).toBe(405);
  });
});
