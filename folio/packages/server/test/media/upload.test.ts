// The upload pipeline through POST /api/v1/media (PLAN 13.6, 14.7): type sniffing, SVG, polyglots, limits, EXIF,
// sizes, file names and the media row.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Media, UploadType } from '@folio/shared/hooks';
import { importFile } from '../../src/media/upload.js';
import { addFilter } from '../../src/runtime/hooks.js';
import { installSite, makeSite, signIn, type TestSite } from '../support.js';
import { SVG, addPost, animatedGif, jpegWithExif, makeUser, pixelBombPng, png, signInAs, upload, webp, type Agent } from './helpers.js';

let site: TestSite;
let admin: Agent;

async function setUp(env: Record<string, string> = {}): Promise<void> {
  site = await makeSite(env);
  await installSite(site);
  admin = await signIn(site);
}

afterEach(() => site?.close());

function uploadsPath(media: Pick<Media, 'url'>): string {
  return join(site.paths.uploads, decodeURIComponent(media.url.replace(/^\/uploads\//, '')));
}

function filesUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => join(d.parentPath, d.name));
}

describe('images', () => {
  beforeEach(() => setUp());

  it('stores a JPEG re-encoded, turned upright by its EXIF orientation, with the metadata removed', async () => {
    const res = await upload(admin, await jpegWithExif(1600, 1000), 'Harbour at Dusk.JPG', { alt: 'The harbour', title: '' });
    expect(res.status).toBe(201);
    const media = res.body as Media;
    expect(media).toMatchObject({ kind: 'image', mime: 'image/jpeg', width: 1000, height: 1600, alt: 'The harbour' });
    expect(media.title).toBe('Harbour at Dusk');
    expect(media.originalName).toBe('Harbour at Dusk.JPG');
    const now = new Date();
    const month = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    expect(media.url).toMatch(new RegExp(`^/uploads/${month}/harbour-at-dusk-[a-z0-9]{6}\\.jpg$`));

    const stored = readFileSync(uploadsPath(media));
    const meta = await sharp(stored).metadata();
    expect(meta).toMatchObject({ format: 'jpeg', width: 1000, height: 1600 });
    expect(meta.exif).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
    expect(stored.includes('Camera Owner')).toBe(false);
    expect(media.filesize).toBe(stored.length);

    const row = site.db.prepare('SELECT * FROM media WHERE id = ?').get(media.id) as Record<string, unknown>;
    expect(row['sha256']).toMatch(/^[0-9a-f]{64}$/);
    expect(row['author_id']).toBe(1);
    expect(row['file']).toBe(media.url.replace('/uploads/', ''));
  });

  it('cuts the sizes of D19 that are smaller than the original, in the same format', async () => {
    const res = await upload(admin, await jpegWithExif(1600, 1000, 1), 'wide.jpg');
    expect(res.status).toBe(201);
    const media = res.body as Media;
    expect(Object.keys(media.sizes).sort()).toEqual(['large', 'medium', 'thumbnail']);
    expect(media.sizes['thumbnail']).toMatchObject({ width: 300, height: 300 });
    expect(media.sizes['medium']).toMatchObject({ width: 768, height: 480 });
    expect(media.sizes['large']).toMatchObject({ width: 1280, height: 800 });
    const base = media.url.replace(/\.jpg$/, '');
    expect(media.sizes['medium']?.url).toBe(`${base}-768x480.jpg`);
    for (const size of Object.values(media.sizes)) {
      const meta = await sharp(readFileSync(uploadsPath(size))).metadata();
      expect(meta).toMatchObject({ format: 'jpeg', width: size.width, height: size.height });
      expect(meta.exif).toBeUndefined();
    }
  });

  it('scales an original past media_max_px down to it', async () => {
    site.db.prepare(`INSERT INTO options (name, value) VALUES ('media_max_px', '1000')`).run();
    const res = await upload(admin, await png(1600, 400), 'band.png');
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ mime: 'image/png', width: 1000, height: 250 });
    expect(Object.keys(res.body.sizes).sort()).toEqual(['medium', 'thumbnail']);
    expect(res.body.sizes.thumbnail).toMatchObject({ width: 300, height: 250 });
  });

  it('stores PNG and WebP in their own formats', async () => {
    const p = await upload(admin, await png(900, 600), 'chart.png');
    expect(p.status).toBe(201);
    expect(p.body).toMatchObject({ mime: 'image/png', width: 900, height: 600 });
    expect((await sharp(readFileSync(uploadsPath(p.body as Media))).metadata()).format).toBe('png');
    expect(p.body.sizes.medium).toMatchObject({ width: 768, height: 512 });

    const w = await upload(admin, await webp(800, 800), 'square.webp');
    expect(w.status).toBe(201);
    expect(w.body).toMatchObject({ mime: 'image/webp', width: 800, height: 800 });
    expect((await sharp(readFileSync(uploadsPath(w.body.sizes.thumbnail))).metadata()).format).toBe('webp');

    const avif = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#336699' } }).avif().toBuffer();
    const a = await upload(admin, avif, 'small.avif');
    expect(a.status).toBe(201);
    expect(a.body).toMatchObject({ mime: 'image/avif', width: 64, height: 48, sizes: {} });
  });

  it('keeps the frames of an animated GIF and makes no sizes for it', async () => {
    const res = await upload(admin, await animatedGif(), 'blink.gif');
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ mime: 'image/gif', width: 40, height: 30, sizes: {} });
    const meta = await sharp(readFileSync(uploadsPath(res.body as Media))).metadata();
    expect(meta.pages).toBe(2);
  });

  it('adds sizes from media.image_sizes and drops bad entries', async () => {
    addFilter('media.image_sizes', (sizes) => [
      ...sizes,
      { name: 'card', width: 400, height: 300, crop: true },
      { name: 'Bad Name', width: 10, crop: false },
      { name: 'zero', width: 0, crop: false },
    ]);
    const res = await upload(admin, await png(1200, 1200), 'tile.png');
    expect(res.status).toBe(201);
    expect(res.body.sizes.card).toMatchObject({ width: 400, height: 300 });
    expect(Object.keys(res.body.sizes).sort()).toEqual(['card', 'medium', 'thumbnail']);
  });

  it('applies media.encode_options', async () => {
    const seen: string[] = [];
    addFilter('media.encode_options', (opts, ctx) => {
      seen.push(ctx.mime);
      return { ...opts, maxPx: 500 };
    });
    const res = await upload(admin, await jpegWithExif(1000, 800, 1), 'small.jpg');
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ width: 500, height: 400 });
    expect(seen).toContain('image/jpeg');
  });

  it('warns about a duplicate and still stores it', async () => {
    const data = await png(50, 50);
    const first = await upload(admin, data, 'dot.png');
    const second = await upload(admin, data, 'dot.png');
    expect(second.status).toBe(201);
    expect(second.body.id).not.toBe(first.body.id);
    expect(second.body.url).not.toBe(first.body.url);
    expect(second.body.warnings).toEqual([
      { code: 'duplicate', message: `This file was uploaded before, as media item ${first.body.id}.`, mediaId: first.body.id },
    ]);
    expect(first.body.warnings).toBeUndefined();
  });

  it('fires media.uploaded and media.sizes_generated', async () => {
    const { addAction } = await import('../../src/runtime/hooks.js');
    const events: string[] = [];
    addAction('media.uploaded', (p) => {
      events.push(`uploaded:${p.media.id}:${p.user?.login ?? ''}`);
    });
    addAction('media.sizes_generated', (p) => {
      events.push(`sizes:${Object.keys(p.media.sizes).length}`);
    });
    const res = await upload(admin, await png(800, 400), 'wide.png');
    expect(events).toEqual([`uploaded:${res.body.id}:demo`, 'sizes:2']);
  });
});

describe('refused files', () => {
  beforeEach(() => setUp());

  async function expectRefused(data: Buffer, name: string, status: number, code: string, message?: string): Promise<void> {
    const res = await upload(admin, data, name);
    expect(res.status).toBe(status);
    expect(res.body.error.code).toBe(code);
    if (message !== undefined) expect(res.body.error.details?.[0]?.message).toBe(message);
    expect(filesUnder(site.paths.uploads)).toEqual([]);
    expect(filesUnder(site.paths.tmp)).toEqual([]);
    expect((site.db.prepare('SELECT COUNT(*) AS n FROM media').get() as { n: number }).n).toBe(0);
  }

  it('refuses SVG: it can carry scripts', async () => {
    await expectRefused(SVG, 'logo.svg', 415, 'unsupported_media_type', 'SVG files can carry scripts, so they cannot be uploaded.');
    await expectRefused(SVG, 'logo.txt', 415, 'unsupported_media_type', 'SVG files can carry scripts, so they cannot be uploaded.');
  });

  it('refuses HTML, scripts and executables whatever their extension', async () => {
    const html = Buffer.from('<!doctype html><html><body><script>alert(document.cookie)</script></body></html>');
    await expectRefused(html, 'photo.jpg', 415, 'unsupported_media_type', 'This type of file cannot be uploaded.');
    await expectRefused(html, 'page.html', 415, 'unsupported_media_type');
    await expectRefused(Buffer.from('alert(1)'), 'app.js', 415, 'unsupported_media_type');
    await expectRefused(Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]), 'setup.exe', 415, 'unsupported_media_type');
    await expectRefused(Buffer.from('#!/bin/sh\nrm -rf /\n'), 'notes', 415, 'unsupported_media_type');
  });

  it('refuses a file whose bytes disagree with its extension', async () => {
    await expectRefused(await png(20, 20), 'report.pdf', 415, 'unsupported_media_type', 'The file does not contain what its .pdf extension says.');
    await expectRefused(Buffer.from('%PDF-1.7\n%\u00e2\u00e3\n'), 'scan.png', 415, 'unsupported_media_type');
  });

  it('refuses an image sharp cannot read', async () => {
    const truncated = (await jpegWithExif(400, 300, 1)).subarray(0, 300);
    await expectRefused(truncated, 'broken.jpg', 415, 'unsupported_media_type', 'The image could not be read. The file may be damaged.');
  });

  it('refuses a 30,000 x 30,000 pixel image before decoding it', async () => {
    await expectRefused(pixelBombPng(), 'bomb.png', 422, 'image_too_large', 'The image is 30,000 x 30,000 pixels. The limit is 50,000,000 pixels in total.');
  });

  it('refuses a request without a file, and fields it does not know', async () => {
    const none = await admin.agent.post('/api/v1/media').set('X-Folio-CSRF', admin.csrf).field('title', 'x');
    expect(none.status).toBe(422);
    expect(none.body.error.details).toEqual([{ path: 'file', message: 'Required.' }]);
    const extra = await upload(admin, await png(10, 10), 'a.png', { owner: '2' });
    expect(extra.status).toBe(422);
    const two = await admin.agent
      .post('/api/v1/media')
      .set('X-Folio-CSRF', admin.csrf)
      .attach('file', await png(10, 10), 'a.png')
      .attach('file', await png(10, 10), 'b.png');
    expect(two.status).toBe(400);
    expect(filesUnder(site.paths.uploads)).toEqual([]);
    expect(filesUnder(site.paths.tmp)).toEqual([]);
  });

  it('needs the CSRF header on multipart uploads too', async () => {
    const res = await admin.agent.post('/api/v1/media').attach('file', await png(10, 10), 'a.png');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('csrf_failed');
  });
});

describe('a polyglot', () => {
  beforeEach(() => setUp());

  it('loses whatever trails the image when it is re-encoded', async () => {
    const jpeg = await jpegWithExif(300, 200, 1);
    const polyglot = Buffer.concat([jpeg, Buffer.from('<html><script>alert(document.domain)</script></html>')]);
    const res = await upload(admin, polyglot, 'innocent.jpg');
    expect(res.status).toBe(201);
    const stored = readFileSync(uploadsPath(res.body as Media));
    expect(stored.includes('<script>')).toBe(false);
    expect(stored.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
  });
});

describe('limits', () => {
  it('answers 413 past FOLIO_UPLOAD_MAX_MB and keeps nothing', async () => {
    await setUp({ FOLIO_UPLOAD_MAX_MB: '1' });
    const big = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(1024 * 1024 + 10, 0x20)]);
    const res = await upload(admin, big, 'big.pdf');
    expect(res.status).toBe(413);
    expect(res.body.error).toMatchObject({ code: 'payload_too_large' });
    expect(res.body.error.details[0].message).toBe('The file is too large. The limit is 1 MB.');
    expect(filesUnder(site.paths.uploads)).toEqual([]);
    expect(filesUnder(site.paths.tmp)).toEqual([]);
  });

  it('answers 422 image_too_large past FOLIO_IMAGE_MAX_PIXELS', async () => {
    await setUp({ FOLIO_IMAGE_MAX_PIXELS: '10000' });
    const res = await upload(admin, await png(200, 100), 'wide.png');
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('image_too_large');
    expect(filesUnder(site.paths.uploads)).toEqual([]);
  });

  it('answers 507 when the data volume is short of FOLIO_MIN_FREE_MB', async () => {
    await setUp({ FOLIO_MIN_FREE_MB: '10000000' });
    const res = await upload(admin, await png(10, 10), 'a.png');
    expect(res.status).toBe(507);
    expect(res.body.error.code).toBe('insufficient_storage');
    expect(filesUnder(site.paths.tmp)).toEqual([]);
  });
});

describe('other files', () => {
  beforeEach(() => setUp());

  it('keeps the bytes of a PDF and a text file', async () => {
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
    const res = await upload(admin, pdf, 'Menu (Summer).PDF');
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ kind: 'document', mime: 'application/pdf', width: null, height: null, sizes: {} });
    expect(res.body.url).toMatch(/\/menu-summer-[a-z0-9]{6}\.pdf$/);
    expect(readFileSync(uploadsPath(res.body as Media))).toEqual(pdf);

    const csv = await upload(admin, Buffer.from('name,count\nbread,3\n'), 'stock.csv');
    expect(csv.status).toBe(201);
    expect(csv.body).toMatchObject({ kind: 'document', mime: 'text/csv' });
  });

  it('stores an Ogg video as video, with the .ogv extension even when it came as .ogg', async () => {
    const page = (packet: string): Buffer => Buffer.concat([Buffer.from('OggS\0\x02'), Buffer.alloc(22), Buffer.from(packet, 'latin1')]);
    const video = await upload(admin, Buffer.concat([page('\x01vorbis'), page('\x80theora\x03\x02\x01')]), 'Morning bake.ogg');
    expect(video.status).toBe(201);
    expect(video.body).toMatchObject({ kind: 'video', mime: 'video/ogg' });
    expect(video.body.url).toMatch(/\/morning-bake-[a-z0-9]{6}\.ogv$/);

    const audio = await upload(admin, page('\x01vorbis\0\0\0\0'), 'bell.ogg');
    expect(audio.status).toBe(201);
    expect(audio.body).toMatchObject({ kind: 'audio', mime: 'audio/ogg' });
    expect(audio.body.url).toMatch(/\/bell-[a-z0-9]{6}\.ogg$/);
  });

  it('names a file with no usable letters "file"', async () => {
    const res = await upload(admin, await png(10, 10), '***.png');
    expect(res.status).toBe(201);
    expect(res.body.url).toMatch(/\/file-[a-z0-9]{6}\.png$/);
  });

  it('builds the stored name from an ASCII slug only, whatever the uploaded name holds', async () => {
    const xss = await upload(admin, await png(10, 10), '"><img src=x onerror=alert(1)>.png');
    expect(xss.status).toBe(201);
    expect(xss.body.url).toMatch(/^\/uploads\/\d{4}\/\d{2}\/img-src-x-onerror-alert-1-[a-z0-9]{6}\.png$/);
    expect(xss.body.originalName).toBe('"><img src=x onerror=alert(1)>.png');

    const climb = await upload(admin, await png(10, 10), '../../../etc/Smörgås bord.png');
    expect(climb.status).toBe(201);
    expect(climb.body.originalName).toBe('Smörgås bord.png');
    expect(climb.body.url).toMatch(/^\/uploads\/\d{4}\/\d{2}\/smorgas-bord-[a-z0-9]{6}\.png$/);

    const long = await upload(admin, await png(10, 10), `${'a'.repeat(100)}.png`);
    expect(long.body.url).toMatch(new RegExp(`/${'a'.repeat(60)}-[a-z0-9]{6}\\.png$`));
  });

  it('puts files straight under uploads/ when media_year_month_folders is off', async () => {
    site.db.prepare(`INSERT INTO options (name, value) VALUES ('media_year_month_folders', 'false')`).run();
    const res = await upload(admin, await png(400, 400), 'flat.png');
    expect(res.body.url).toMatch(/^\/uploads\/flat-[a-z0-9]{6}\.png$/);
    expect(res.body.sizes.thumbnail.url).toMatch(/^\/uploads\/flat-[a-z0-9]{6}-300x300\.png$/);
  });
});

describe('attachTo', () => {
  beforeEach(() => setUp());

  it('attaches to a post the user may edit, and refuses others', async () => {
    const author = await makeUser('ada', 'author');
    const editor = await makeUser('eli', 'editor');
    const own = addPost(site, { authorId: author.id });
    const editors = addPost(site, { authorId: editor.id });
    const trashed = addPost(site, { authorId: author.id, status: 'trash' });
    const a = await signInAs(site, 'ada');

    const ok = await upload(a, await png(10, 10), 'a.png', { attachTo: String(own) });
    expect(ok.status).toBe(201);
    expect(ok.body.attachedPostId).toBe(own);

    expect((await upload(a, await png(10, 10), 'a.png', { attachTo: String(editors) })).status).toBe(403);
    const gone = await upload(a, await png(10, 10), 'a.png', { attachTo: String(trashed) });
    expect(gone.status).toBe(422);
    expect(gone.body.error.details).toEqual([{ path: 'attachTo', message: 'That post does not exist or is in the trash.' }]);
    expect((await upload(a, await png(10, 10), 'a.png', { attachTo: '999999' })).status).toBe(422);
  });
});

describe('plugin upload types', () => {
  beforeEach(() => setUp());

  const svgType: UploadType = {
    ext: 'svg',
    mime: 'image/svg+xml',
    kind: 'image',
    sniff: (buf) => /<svg[\s>]/.test(Buffer.from(buf).toString('utf8', 0, 512)),
  };

  it('stores an SVG a plugin type accepts after its before_store cleans it, sized from the viewBox', async () => {
    addFilter('media.upload_types', (types) => [...types, svgType], { owner: 'image-optimizer' });
    addFilter(
      'media.before_store',
      (file) => ({ ...file, buffer: Buffer.from(Buffer.from(file.buffer).toString('utf8').replace(/<script>.*?<\/script>/g, '')) }),
      { owner: 'image-optimizer' },
    );
    const res = await upload(admin, SVG, 'logo.svg');
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ kind: 'image', mime: 'image/svg+xml', width: 120, height: 80, sizes: {} });
    expect(readFileSync(uploadsPath(res.body as Media), 'utf8')).not.toContain('<script>');
  });

  it('refuses a plugin type file when its before_store fails, so it is never stored as it came', async () => {
    addFilter('media.upload_types', (types) => [...types, svgType], { owner: 'image-optimizer' });
    addFilter(
      'media.before_store',
      () => {
        throw new Error('sanitizer crashed');
      },
      { owner: 'image-optimizer' },
    );
    const res = await upload(admin, SVG, 'logo.svg');
    expect(res.status).toBe(415);
    expect(filesUnder(site.paths.uploads)).toEqual([]);
  });

  it('never lets a plugin type loosen core types or add HTML', async () => {
    const loose: UploadType[] = [
      { ext: 'jpg', mime: 'image/jpeg', kind: 'image', sniff: () => true },
      { ext: 'html', mime: 'text/html', kind: 'document', sniff: () => true },
      { ext: 'page', mime: 'text/html', kind: 'document', sniff: () => true },
    ];
    addFilter('media.upload_types', (types) => [...types, ...loose]);
    const html = Buffer.from('<html><script>alert(1)</script></html>');
    expect((await upload(admin, html, 'x.jpg')).status).toBe(415);
    expect((await upload(admin, html, 'x.html')).status).toBe(415);
    expect((await upload(admin, html, 'x.page')).status).toBe(415);
  });

  it('rejects an upload with the HttpError a core-type before_store throws', async () => {
    const { HttpError } = await import('../../src/runtime/errors.js');
    addFilter('media.before_store', () => {
      throw new HttpError(422, 'validation_failed');
    });
    const res = await upload(admin, await png(10, 10), 'a.png');
    expect(res.status).toBe(422);
    expect(filesUnder(site.paths.uploads)).toEqual([]);
  });
});

describe('importFile', () => {
  beforeEach(() => setUp());

  it('runs a file on disk through the same pipeline and leaves the source in place', async () => {
    const source = join(site.dir, 'art.jpg');
    writeFileSync(source, await jpegWithExif(900, 600));
    const media = await importFile(source, { originalName: 'Art.jpg', alt: 'Shapes' }, null);
    expect(media).toMatchObject({ kind: 'image', width: 600, height: 900, alt: 'Shapes', title: 'Art', authorId: null });
    expect(existsSync(source)).toBe(true);
    expect(existsSync(uploadsPath(media))).toBe(true);
    expect((await sharp(readFileSync(uploadsPath(media))).metadata()).exif).toBeUndefined();
  });

  it('refuses what an upload refuses', async () => {
    const source = join(site.dir, 'logo.svg');
    writeFileSync(source, SVG);
    await expect(importFile(source, { originalName: 'logo.svg' }, null)).rejects.toMatchObject({ status: 415 });
  });
});
