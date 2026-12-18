// The manifest schema and the `uses` list against PLAN 9.3, 9.12 and docs/plugins.md.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  API_PART_USES,
  PLUGIN_USES,
  RESERVED_PLUGIN_IDS,
  parsePluginManifest,
  type PluginManifest,
} from '@folio/plugin-api';

const folio = fileURLToPath(new URL('../../../', import.meta.url));
const plan = readFileSync(`${folio}docs/PLAN.md`, 'utf8');
const pluginsDoc = readFileSync(`${folio}docs/plugins.md`, 'utf8');

/** The section from `### <heading>` up to the next `### `. */
function section(markdown: string, heading: string): string {
  const start = markdown.indexOf(`\n### ${heading}`);
  if (start < 0) throw new Error(`no section ${heading}`);
  const end = markdown.indexOf('\n### ', start + 1);
  return markdown.slice(start, end < 0 ? undefined : end);
}

/** The params.code of custom issues, else the zod code, with the path. */
function issues(input: unknown): { code: string; path: string }[] {
  const r = parsePluginManifest(input);
  if (r.success) return [];
  return r.error.issues.map((i) => ({
    code: (i.code === 'custom' ? (i.params as { code?: string } | undefined)?.code : undefined) ?? i.code,
    path: i.path.map(String).join('.'),
  }));
}

const forms: PluginManifest = {
  id: 'forms',
  name: 'Forms',
  description: 'Form builder with a submissions inbox.',
  version: '1.0.0',
  author: 'Folio',
  requires: { folio: '>=1.0.0 <2.0.0' },
  main: 'dist/index.js',
  uses: ['blocks', 'routes.public', 'routes.api', 'resources', 'admin', 'db', 'mail', 'tasks', 'settings', 'assets',
    'privacy', 'webhooks'],
  capabilities: { forms_view_submissions: ['administrator', 'editor'] },
  settings: {
    retentionDays: { type: 'integer', label: 'settings.retentionDays', min: 0, max: 3650, default: 365 },
    spamRetentionDays: { type: 'integer', label: 'settings.spamRetentionDays', min: 1, max: 365, default: 30 },
  },
  settingsSections: [{ id: 'storage', title: 'sections.storage', fields: ['retentionDays', 'spamRetentionDays'] }],
  icon: 'assets/icon.svg',
};

const withChange = (patch: Record<string, unknown>): Record<string, unknown> => ({ ...forms, ...patch });

describe('PluginUse and the plan', () => {
  it('PLUGIN_USES is the PluginUse union of 9.3', () => {
    const m = /type PluginUse =([^;]+);/.exec(section(plan, '9.3 Manifest'));
    const planned = [...(m?.[1] ?? '').matchAll(/'([^']+)'/g)].map((x) => x[1]);
    expect(planned.length).toBeGreaterThan(20);
    expect([...PLUGIN_USES].sort()).toEqual(planned.sort());
  });

  it('RESERVED_PLUGIN_IDS is the reserved list of 9.3', () => {
    const m = /reserved: ([^\n]+)/.exec(section(plan, '9.3 Manifest'));
    expect([...RESERVED_PLUGIN_IDS].sort()).toEqual((m?.[1] ?? '').trim().split(/\s+/).sort());
  });

  it('every use has an API part, and every guarded part names a use', () => {
    expect(new Set(Object.values(API_PART_USES))).toEqual(new Set(PLUGIN_USES));
  });

  it('the uses column of the bundled plugins table (9.12) names only known uses', () => {
    const rows = section(plan, '9.12 The bundled plugins').split('\n').filter((l) => /^\| `[a-z-]+` \|/.test(l));
    expect(rows).toHaveLength(23);
    for (const row of rows) {
      const last = row.trim().replace(/\|$/, '').split('|').pop() ?? '';
      for (const use of last.split(',').map((s) => s.trim())) expect(PLUGIN_USES).toContain(use);
    }
  });

  it('every plugin manifest table in plugins.md names only known uses', () => {
    const rows = pluginsDoc.split('\n').filter((l) => l.startsWith('| `uses` |'));
    expect(rows).toHaveLength(23);
    for (const row of rows) {
      const list = /\| `uses` \| `([^`]+)`/.exec(row)?.[1] ?? '';
      for (const use of list.split(',').map((s) => s.trim())) expect(PLUGIN_USES).toContain(use);
    }
  });
});

describe('pluginManifestSchema', () => {
  it('accepts a full manifest', () => {
    expect(issues(forms)).toEqual([]);
  });

  it('accepts the smallest manifest', () => {
    const { capabilities: _c, settings: _s, settingsSections: _ss, icon: _i, ...min } = forms;
    expect(issues({ ...min, uses: [] })).toEqual([]);
  });

  it('refuses reserved and malformed ids', () => {
    expect(issues(withChange({ id: 'admin' }))).toContainEqual({ code: 'invalid_value', path: 'id' });
    for (const id of ['Forms', '-forms', 'f', 'forms_x', 'a'.repeat(65)]) {
      expect(issues(withChange({ id })).map((i) => i.path)).toContain('id');
    }
  });

  it('refuses unknown and repeated uses', () => {
    expect(issues(withChange({ uses: ['blocks', 'sockets'] })).map((i) => i.path)).toContain('uses.1');
    expect(issues(withChange({ uses: ['blocks', 'db', 'blocks'] }))).toContainEqual({
      code: 'duplicate_value',
      path: 'uses.2',
    });
  });

  it('keeps main and icon inside the plugin folder', () => {
    for (const main of ['../index.js', '/app/x.js', 'dist/../../x.js', 'dist\\index.js', 'index.ts']) {
      expect(issues(withChange({ main })).map((i) => i.path)).toContain('main');
    }
    expect(issues(withChange({ main: 'index.js' }))).toEqual([]);
    expect(issues(withChange({ icon: 'icon.svg' })).map((i) => i.path)).toContain('icon');
    expect(issues(withChange({ icon: 'assets/../x.svg' })).map((i) => i.path)).toContain('icon');
  });

  it('checks version, homepage and requires', () => {
    expect(issues(withChange({ version: '1.0' })).map((i) => i.path)).toContain('version');
    expect(issues(withChange({ version: '1.2.3-beta.1' }))).toEqual([]);
    expect(issues(withChange({ homepage: 'javascript:alert(1)' }))).toContainEqual({
      code: 'invalid_url',
      path: 'homepage',
    });
    expect(issues(withChange({ homepage: 'https://example.com/forms' }))).toEqual([]);
    expect(issues(withChange({ requires: { folio: '>=1.0.0', plugins: ['forms'] } }))).toContainEqual({
      code: 'invalid_value',
      path: 'requires.plugins.0',
    });
    expect(issues(withChange({ requires: { folio: '>=1.0.0', plugins: ['seo'] } }))).toEqual([]);
  });

  it('wants capability names that carry the plugin id (6.1)', () => {
    expect(issues(withChange({ capabilities: { view_submissions: ['editor'] } }))).toContainEqual({
      code: 'invalid_value',
      path: 'capabilities.view_submissions',
    });
    expect(issues(withChange({ capabilities: { manage_options: ['editor'] } }))).toContainEqual({
      code: 'invalid_value',
      path: 'capabilities.manage_options',
    });
    expect(issues(withChange({ capabilities: { use_forms: [] } }))).toEqual([]);
    expect(issues(withChange({ capabilities: { forms_view: ['owner'] } })).map((i) => i.path)).toContain(
      'capabilities.forms_view.0',
    );
  });

  it('checks settings fields and the sections that name them', () => {
    expect(issues(withChange({ settings: { x: { type: 'colour', label: 'settings.x' } } }))).toContainEqual({
      code: 'invalid_value',
      path: 'settings.x',
    });
    expect(
      issues(withChange({ settingsSections: [{ id: 'storage', title: 'sections.storage', fields: ['missing'] }] })),
    ).toContainEqual({ code: 'invalid_value', path: 'settingsSections.0.fields.0' });
  });

  it('refuses unknown keys', () => {
    expect(issues(withChange({ use: ['blocks'] })).map((i) => i.code)).toContain('unrecognized_keys');
  });

  it('accepts every bundled plugin.json', () => {
    const dir = `${folio}plugins`;
    const ids = existsSync(dir) ? readdirSync(dir).filter((id) => existsSync(`${dir}/${id}/plugin.json`)) : [];
    for (const id of ids) {
      const manifest: unknown = JSON.parse(readFileSync(`${dir}/${id}/plugin.json`, 'utf8'));
      expect({ id, issues: issues(manifest) }).toEqual({ id, issues: [] });
      expect((manifest as { id?: unknown }).id).toBe(id);
    }
  });
});
