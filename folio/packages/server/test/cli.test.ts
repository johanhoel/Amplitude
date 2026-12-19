import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runCli } from '../src/cli/run.js';
import { ensureSetupCode, formatSetupCode } from '../src/auth/setup-code.js';
import { lookupToken } from '../src/auth/reset.js';
import { verifyPassword } from '../src/auth/passwords.js';
import { installSite, makeSite, signIn, type TestSite } from './support.js';

let site: TestSite;

beforeEach(async () => {
  site = await makeSite();
});
afterEach(() => site.close());

async function cli(args: string[], stdin = ''): Promise<{ code: number; out: string; err: string }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCli(args, { out: (t) => out.push(t), err: (t) => err.push(t), readStdin: async () => stdin }, {
    FOLIO_DATA_DIR: site.dir,
  });
  return { code, out: out.join('\n'), err: err.join('\n') };
}

describe('folio CLI', () => {
  it('prints usage with exit 2 and refuses unknown commands', async () => {
    expect((await cli([])).code).toBe(2);
    const unknown = await cli(['launch']);
    expect(unknown.code).toBe(2);
    expect(unknown.err).toContain('unknown command "launch"');
    expect((await cli(['help'])).out).toContain('folio migrate --status');
  });

  it('prints the setup code until the site is installed', async () => {
    const code = ensureSetupCode(site.db, site.paths.setupCodeFile, { log: site.log, installUrl: 'http://localhost:8070/install' });
    const res = await cli(['setup-code']);
    expect(res).toEqual({ code: 0, out: formatSetupCode(code ?? ''), err: '' });
    await installSite(site);
    const after = await cli(['setup-code']);
    expect(after.code).toBe(1);
    expect(after.err).toContain('already set up');
  });

  it('lists migrations', async () => {
    const res = await cli(['migrate', '--status']);
    expect(res.code).toBe(0);
    expect(res.out).toContain('Core schema: 1 (this Folio has 1)');
    expect(res.out).toMatch(/0001_init {2}applied \d{4}-\d{2}-\d{2} \d{2}:\d{2} by Folio /);
    expect((await cli(['migrate'])).code).toBe(2);
  });

  it('prints a reset link valid for 24 hours', async () => {
    await installSite(site);
    const res = await cli(['reset-password', 'demo']);
    expect(res.code).toBe(0);
    const link = /^(\S+)$/m.exec(res.out)?.[1] ?? '';
    expect(link).toMatch(/^http:\/\/127\.0\.0\.1\/admin\/login\/reset\?token=[\w-]+$/);
    const token = new URL(link).searchParams.get('token') ?? '';
    const found = lookupToken(site.db, token);
    expect(found.status).toBe('ok');
    if (found.status === 'ok') expect(found.row.expires_at - Date.now()).toBeGreaterThan(23 * 3600_000);
  });

  it('sets a password from stdin and ends the sessions', async () => {
    await installSite(site);
    const { agent } = await signIn(site);
    const weak = await cli(['reset-password', 'demo', '--password-stdin'], 'short\n');
    expect(weak.code).toBe(1);
    expect(weak.err).toContain('too short');
    const res = await cli(['reset-password', 'demo', '--password-stdin'], 'a brand new passphrase\n');
    expect(res.code).toBe(0);
    expect(res.out).toContain('1 session(s) ended');
    const row = site.db.prepare("SELECT password_hash FROM users WHERE login = 'demo'").get() as { password_hash: string };
    expect(await verifyPassword('a brand new passphrase', row.password_hash)).toBe(true);
    expect((await agent.get('/api/v1/session')).body.user).toBeNull();
  });

  it('names the phase of commands that are not built yet', async () => {
    const res = await cli(['backup']);
    expect(res.code).toBe(1);
    expect(res.err).toBe('folio backup: not implemented until P2');
    expect((await cli(['plugins', 'list'])).err).toBe('folio plugins: not implemented until P3');
  });

  it('fails cleanly without a database', async () => {
    const out: string[] = [];
    const err: string[] = [];
    const code = await runCli(['setup-code'], { out: (t) => out.push(t), err: (t) => err.push(t), readStdin: async () => '' }, {
      FOLIO_DATA_DIR: `${site.dir}/missing`,
    });
    expect(code).toBe(1);
    expect(err.join()).toContain('Start Folio once first');
  });
});
