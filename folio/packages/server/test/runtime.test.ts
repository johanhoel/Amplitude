import { existsSync, mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SentMailMessage } from '@folio/shared/hooks';
import { createUser } from '../src/auth/invites.js';
import { exporters, registerExporter, resetPrivacyRegistry, unregisterOwner } from '../src/privacy/registry.js';
import { addFilter } from '../src/runtime/hooks.js';
import { registerTransport, sendCoreMail } from '../src/runtime/mail.js';
import { runDueTasks, taskStates } from '../src/runtime/tasks.js';
import { buildCsp } from '../src/security/csp.js';
import { sanitize } from '../src/security/sanitize.js';
import { sniff, sniffWithExtension } from '../src/security/sniff.js';
import { emitEvent, registerEvent, webhookEvents } from '../src/webhooks/events.js';
import { signPayload, verifySignature } from '../src/webhooks/sign.js';
import { installSite, makeSite, type TestSite } from './support.js';

let site: TestSite;
let sent: SentMailMessage[];

beforeEach(async () => {
  site = await makeSite();
  await installSite(site);
  sent = [];
});
afterEach(() => site.close());

function fakeTransport(): void {
  registerTransport(
    {
      id: 'test',
      label: 'Test',
      send: async (msg) => {
        sent.push(msg);
        return { messageId: `m${sent.length}` };
      },
    },
    'smtp',
  );
}

describe('mail', () => {
  it('reports not_configured without a transport', async () => {
    expect(await sendCoreMail('reset', 'someone@example.com', { link: 'http://127.0.0.1/x', login: 'x' })).toEqual({ status: 'not_configured' });
  });

  it('sends a core mail in the admin language with the site as sender name, through mail.message', async () => {
    fakeTransport();
    addFilter('mail.message', (msg) => ({ ...msg, subject: `${msg.subject}!` }), { owner: 'smtp' });
    const result = await sendCoreMail('reset', 'reader@example.com', { link: 'http://127.0.0.1/admin/login/reset?token=t', login: 'reader' });
    expect(result).toEqual({ status: 'sent', messageId: 'm1' });
    expect(sent[0]).toMatchObject({
      to: 'reader@example.com',
      subject: '[Demo Site] Reset your password!',
      purpose: 'password-reset',
      lang: 'en',
      from: '"Demo Site" <demo@example.com>',
    });
    expect(sent[0]?.text).toContain('http://127.0.0.1/admin/login/reset?token=t');
  });
});

describe('createUser', () => {
  it('creates an invite and returns the link when no transport is active', async () => {
    const result = await createUser({ login: 'writer', email: 'writer@example.com', role: 'author' }, null);
    expect(result.user).toMatchObject({ login: 'writer', role: 'author' });
    expect(result.user.invitedAt).not.toBeNull();
    expect(result.link).toMatch(/^http:\/\/127\.0\.0\.1\/admin\/login\/invite\?token=[\w-]+$/);
  });

  it('mails the invite when a transport is active', async () => {
    fakeTransport();
    const result = await createUser({ login: 'editor1', email: 'editor1@example.com', role: 'editor', displayName: 'Ed' }, null);
    expect(result.link).toBeUndefined();
    expect(sent[0]).toMatchObject({ to: 'editor1@example.com', subject: '[Demo Site] You are invited', purpose: 'invite' });
    expect(sent[0]?.text).toContain('Hello Ed');
  });

  it('refuses a taken login and a bad password with the 7.2 codes', async () => {
    await expect(createUser({ login: 'demo', email: 'other@example.com', role: 'author', password: 'a fine passphrase' }, null)).rejects.toMatchObject({
      status: 409,
      code: 'exists',
    });
    await expect(createUser({ login: 'new1', email: 'new1@example.com', role: 'author', password: 'short' }, null)).rejects.toMatchObject({
      status: 422,
      code: 'validation_failed',
    });
  });
});

describe('webhooks and privacy registries', () => {
  it('signs payloads as sha256=<hex> and verifies them', () => {
    const header = signPayload('{"a":1}', 'secret');
    expect(header).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(verifySignature('{"a":1}', 'secret', header)).toBe(true);
    expect(verifySignature('{"a":2}', 'secret', header)).toBe(false);
  });

  it('registers plugin events under their owner and refuses unknown events', () => {
    registerEvent({ name: 'forms.submitted', label: 'plugin.forms.event', owner: 'forms' });
    expect(webhookEvents().map((e) => e.name)).toContain('forms.submitted');
    expect(() => registerEvent({ name: 'other.thing', label: 'x', owner: 'forms' })).toThrow();
    expect(() => emitEvent('post.published', { id: 1 })).not.toThrow();
    expect(() => emitEvent('nobody.event', {})).toThrow(/Unknown webhook event/);
  });

  it('keeps privacy exporters per owner', () => {
    resetPrivacyRegistry();
    registerExporter({ id: 'forms.entries', label: 'plugin.forms.privacy', owner: 'forms', exporter: async () => ({ groups: [], done: true }) });
    expect(exporters().map((e) => e.id)).toEqual(['forms.entries']);
    expect(() => registerExporter({ id: 'entries', label: 'x', owner: 'forms', exporter: async () => ({ groups: [], done: true }) })).toThrow();
    unregisterOwner('forms');
    expect(exporters()).toEqual([]);
  });
});

describe('security helpers', () => {
  it('builds the install CSP without scripts and adds only safe values', () => {
    expect(buildCsp('install')).toContain("script-src 'none'");
    // Images come from the site (4.5); a plugin names any other image host through csp.directives.
    for (const area of ['site', 'preview'] as const) expect(buildCsp(area)).toContain("img-src 'self' data:;");
    const site = buildCsp('site', { scriptHashes: ["'sha256-abc='", "'unsafe-eval'"], directives: { 'img-src': ['https://cdn.example.com', '*'] } });
    expect(site).toContain("script-src 'self' 'sha256-abc='");
    expect(site).not.toContain('unsafe-eval');
    expect(site).toContain('https://cdn.example.com');
    expect(site).not.toMatch(/img-src[^;]*\*/);
  });

  it('sanitizes post HTML', () => {
    const out = sanitize('<p onclick="x()">Hi <script>alert(1)</script><a href="javascript:x" target="_blank">l</a></p>');
    expect(out).not.toContain('onclick');
    expect(out).not.toContain('<script');
    expect(out).not.toContain('javascript:');
  });

  it('keeps only images with a path on this site in post HTML (4.5, 4.8)', () => {
    expect(sanitize('<img src="/uploads/2026/01/a.jpg" alt="A" onerror="x()">')).toBe('<img src="/uploads/2026/01/a.jpg" alt="A" />');
    for (const src of [
      'https://tracker.example.com/p.gif',
      'HTTP://cdn.example.com/a.jpg',
      '//cdn.example.com/a.jpg',
      '/\\cdn.example.com/a.jpg',
      '/&#9;/cdn.example.com/a.jpg',
      ' //cdn.example.com/a.jpg',
      'data:image/gif;base64,R0lGODlhAQABAAAAACw=',
      'javascript:alert(1)',
      'uploads/a.jpg',
    ]) {
      expect(sanitize(`<p>a<img src="${src}" alt="x">b</p>`), src).toBe('<p>ab</p>');
    }
    expect(sanitize('<img alt="no source">')).toBe('');
    expect(sanitize('<a href="https://example.com/">a link still works</a>')).toBe('<a href="https://example.com/">a link still works</a>');
  });

  it('recognizes files by their first bytes', () => {
    expect(sniff(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]))?.mime).toBe('image/png');
    expect(sniff(Buffer.from('%PDF-1.7\n'))?.mime).toBe('application/pdf');
    expect(sniff(Buffer.from([0x00, 0x01, 0x02, 0x03]))).toBeNull();
  });

  it('tells Ogg video from Ogg audio by the streams in its first pages', () => {
    const page = (packet: string): Buffer => Buffer.concat([Buffer.from('OggS\0\x02'), Buffer.alloc(22), Buffer.from(packet, 'latin1')]);
    const theora = sniffWithExtension(page('\x80theora\x03\x02\x01'), 'ogv');
    expect(theora).toMatchObject({ mime: 'video/ogg', kind: 'video' });
    // A video with a Vorbis sound track whose first page is the audio stream's.
    expect(sniff(Buffer.concat([page('\x01vorbis'), page('\x80theora')]))?.kind).toBe('video');
    expect(sniffWithExtension(page('OVP80\x01\x01'), 'ogg')).toMatchObject({ mime: 'video/ogg', kind: 'video' });
    expect(sniffWithExtension(page('\x01vorbis\0\0\0\0'), 'ogg')).toMatchObject({ mime: 'audio/ogg', kind: 'audio' });
    expect(sniffWithExtension(page('OpusHead'), 'oga')).toMatchObject({ mime: 'audio/ogg', kind: 'audio' });
    // An .ogv that holds only sound is not what its name says.
    expect(sniffWithExtension(page('\x01vorbis'), 'ogv')).toBeNull();
  });
});

describe('core tasks', () => {
  it('registers the phase 0 cleanup tasks and runs them without errors', async () => {
    const names = taskStates().map((t) => t.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'core.sessions_cleanup',
        'core.reset_tokens_cleanup',
        'core.preview_tokens_cleanup',
        'core.webhook_deliveries_purge',
        'core.import_cleanup',
        'core.tmp_cleanup',
        'core.wal_checkpoint',
        'core.optimize',
      ]),
    );
    site.db.prepare('INSERT INTO sessions (id_hash, user_id, csrf_token, created_at, last_seen_at, expires_at) VALUES (?, 1, ?, 0, 0, 1)').run(Buffer.alloc(32), 'x');
    await runDueTasks(Date.now() + 8 * 24 * 3600_000);
    expect(taskStates().map((t) => t.lastStatus)).toEqual(names.map(() => 'ok'));
    expect(site.db.prepare('SELECT COUNT(*) AS n FROM sessions').get()).toEqual({ n: 0 });
  });

  it('deletes files in /data/tmp that are more than a day old', async () => {
    const stale = join(site.paths.tmp, 'a1b2c3d4e5f6');
    const fresh = join(site.paths.tmp, 'f6e5d4c3b2a1');
    const folder = join(site.paths.tmp, 'demo-x');
    writeFileSync(stale, 'part of an aborted upload');
    writeFileSync(fresh, 'an upload in progress');
    mkdirSync(folder);
    writeFileSync(join(folder, 'art.jpg'), 'x');
    const twoDaysAgo = (Date.now() - 2 * 24 * 3600_000) / 1000;
    utimesSync(stale, twoDaysAgo, twoDaysAgo);
    utimesSync(folder, twoDaysAgo, twoDaysAgo);
    await runDueTasks(Date.now() + 3600_000 + 1000);
    expect(existsSync(stale)).toBe(false);
    expect(existsSync(folder)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
  });
});
