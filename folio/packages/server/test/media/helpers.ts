// Fixtures for the media tests: images made with sharp at run time, users of each role and plain posts rows.
import { randomUUID } from 'node:crypto';
import { deflateSync } from 'node:zlib';
import type { Role } from '@folio/shared/caps';
import type { User } from '@folio/shared/hooks';
import sharp from 'sharp';
import { createUser } from '../../src/auth/invites.js';
import { signIn, type TestSite } from '../support.js';

export const USER_PASSWORD = 'a long and quiet harbour evening';

export async function makeUser(login: string, role: Role): Promise<User> {
  const { user } = await createUser(
    { login, email: `${login}@example.com`, role, displayName: login, password: USER_PASSWORD },
    null,
    { mail: false },
  );
  return user;
}

export interface Agent {
  agent: Awaited<ReturnType<typeof signIn>>['agent'];
  csrf: string;
}

export async function signInAs(site: TestSite, login: string): Promise<Agent> {
  return signIn(site, login, USER_PASSWORD);
}

export function addPost(site: TestSite, opts: { authorId: number | null; title?: string; status?: string; type?: string }): number {
  const now = Date.now();
  const result = site.db
    .prepare(
      `INSERT INTO posts (type, status, lang, translation_group, author_id, title, created_at, updated_at)
       VALUES (?, ?, 'en', ?, ?, ?, ?, ?)`,
    )
    .run(opts.type ?? 'post', opts.status ?? 'draft', randomUUID(), opts.authorId, opts.title ?? 'A post', now, now);
  return Number(result.lastInsertRowid);
}

/** A JPEG with an EXIF orientation (6: the camera was turned) and an Artist and Copyright that must not survive. */
export async function jpegWithExif(width: number, height: number, orientation = 6): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: { r: 200, g: 120, b: 40 } } })
    .jpeg({ quality: 90 })
    .withMetadata({ orientation, exif: { IFD0: { Artist: 'Ada', Copyright: 'Camera Owner' } } })
    .toBuffer();
}

export async function png(width: number, height: number): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 4, background: { r: 20, g: 90, b: 160, alpha: 1 } } })
    .png()
    .toBuffer();
}

export async function webp(width: number, height: number): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: { r: 40, g: 160, b: 90 } } })
    .webp({ quality: 80 })
    .toBuffer();
}

export async function animatedGif(): Promise<Buffer> {
  const frame = (r: number) =>
    sharp({ create: { width: 40, height: 30, channels: 4, background: { r, g: 0, b: 0, alpha: 1 } } })
      .png()
      .toBuffer();
  return sharp([await frame(250), await frame(20)], { join: { animated: true } })
    .gif()
    .toBuffer();
}

export const SVG = Buffer.from(
  '<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80" width="12" height="8">' +
    '<script>alert(1)</script><rect width="120" height="80" fill="#1f5fa8"/></svg>',
);

/** A PNG header that claims 30,000 x 30,000 pixels, with a tiny image body: a decompression bomb's front. */
export function pixelBombPng(): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer): number => {
    let c = 0xffffffff;
    for (const b of buf) c = (crcTable[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(30_000, 0);
  ihdr.writeUInt32BE(30_000, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.alloc(1024))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** POST /api/v1/media with one file and optional fields. */
export function upload(a: Agent, data: Buffer, filename: string, fields: Record<string, string> = {}) {
  let req = a.agent.post('/api/v1/media').set('X-Folio-CSRF', a.csrf);
  for (const [name, value] of Object.entries(fields)) req = req.field(name, value);
  return req.attach('file', data, filename);
}
