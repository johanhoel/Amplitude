// scripts/i18n-check.mjs (PLAN 11.1, 11.13 `check-script`): a clean tree passes, a broken one fails with file:line.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { makeTree } from './helpers.js';

const script = fileURLToPath(new URL('../../../../scripts/i18n-check.mjs', import.meta.url));
const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function check(files: Record<string, unknown>, ...args: string[]): { status: number | null; lines: string[] } {
  const { root, cleanup } = makeTree(files);
  cleanups.push(cleanup);
  const result = spawnSync(process.execPath, [script, '--root', root, ...args], { encoding: 'utf8' });
  return { status: result.status, lines: `${result.stdout}${result.stderr}`.trim().split('\n') };
}

const CLEAN: Record<string, unknown> = {
  'locales/admin/shell/en.json': {
    'shell.title': 'Dashboard',
    'shell.comments': { one: '{count} comment', other: '{count} comments' },
    'shell.status.draft': 'Draft',
    'shell.status.published': 'Published',
  },
  'locales/admin/shell/sv.json': {
    'shell.title': 'Översikt',
    'shell.comments': { one: 'en kommentar', other: '{count} kommentarer' },
    'shell.status.draft': 'Utkast',
    'shell.status.published': 'Publicerad',
  },
  'locales/admin/server/en.json': { 'server.errors.not_found': 'Not found.' },
  'locales/site/en.json': { read_more: 'Read more', 'search.label': 'Search' },
  'locales/templates/common/en.json': { 'common.privacy.slug': 'privacy', 'common.name.1': 'Anna' },
  'locales/templates/common/sv.json': { 'common.privacy.slug': 'integritet', 'common.name.1': 'Anna' },
  'locales/templates/page-about/en.json': { 'tpl.about.name': 'About us' },
  'packages/admin/src/app.tsx': [
    "import { useT } from './i18n';",
    'export function App({ status }: { status: string }) {',
    '  const t = useT();',
    "  // t('shell.commented_out') is not a call",
    "  /* t('shell.block_comment') */",
    '  // i18n-keys: shell.status.draft shell.status.published',
    "  const label = t(`shell.status.${status}`);",
    "  const re = /it's/;",
    "  return <h1 title={label}>{t('shell.title')} {t('shell.comments', { count: 2 })} {re.source}</h1>;",
    '}',
    '',
  ].join('\n'),
  'packages/admin/test/app.test.tsx': "t('not.checked.in.tests');\n",
  'packages/server/src/errors.ts': "export const m = (lang: string) => t('admin', lang, 'server.errors.not_found');\n",
  'packages/server/src/site/view.ts': "export const v = (ctx: Ctx) => ctx.t('read_more');\n",
  'packages/shared/src/blocks/search.ts': "export const s = (ctx: Ctx) => ctx.t('search.label');\n",
  'plugins/forms/plugin.json': {
    id: 'forms',
    name: 'Forms',
    description: 'Contact forms',
    settings: {
      to: { type: 'email', label: 'settings.to', help: 'settings.to.help' },
      mode: { type: 'select', label: 'settings.mode', options: [{ value: 'a', label: 'settings.mode.a' }] },
      note: { type: 'text', label: '=Typed by a person' },
    },
    settingsSections: [{ id: 'main', title: 'sections.main' }],
  },
  'plugins/forms/i18n/en.json': {
    'manifest.name': 'Forms',
    'manifest.description': 'Contact forms',
    'settings.to': 'Send to',
    'settings.to.help': 'One address',
    'settings.mode': 'Mode',
    'settings.mode.a': 'A',
    'sections.main': 'Main',
    'fields.email': 'Email',
  },
  'plugins/forms/src/index.ts': "api.t('fields.email');\napi.t('read_more');\n",
  'plugins/forms/templates/contact.json': { blocks: [{ type: 'core/paragraph', attrs: { text: { $t: 'fields.email' } } }] },
  'themes/base/theme.json': {
    id: 'base',
    name: 'manifest.name',
    description: 'manifest.description',
    tokens: { palette: [{ slug: 'base', name: 'palette.base', color: '#ffffff' }] },
    menus: { primary: 'menus.primary' },
    areas: { header: { label: 'areas.header', default: 'header' } },
    layouts: { default: { label: 'layouts.default', file: 'layouts/default.njk', parts: {} } },
    settings: { radius: { type: 'select', label: 'settings.radius', options: [{ value: '0', label: 'settings.radius.0' }] } },
    sections: [{ id: 'layout', title: 'sections.layout' }],
  },
  'themes/base/i18n/en.json': {
    'manifest.name': 'Base',
    'manifest.description': 'A theme',
    'palette.base': 'Base',
    'menus.primary': 'Main menu',
    'areas.header': 'Header',
    'layouts.default': 'Default',
    'settings.radius': 'Corners',
    'settings.radius.0': 'Square',
    'sections.layout': 'Layout',
  },
  'themes/base/views/index.njk': "{{ t('read_more') }} {# t('nope.in_a_comment') #}\n",
  'themes/fjord/theme.json': { id: 'fjord', parent: 'base', name: 'manifest.name', description: 'manifest.description' },
  'themes/fjord/i18n/en.json': { 'manifest.name': 'Fjord', 'manifest.description': 'A child theme' },
  'themes/fjord/views/single.njk': "<nav aria-label=\"{{ t('menus.primary') }}\"></nav>\n",
  'themes/fjord/parts/header.json': { v: 1, blocks: [{ type: 'core/paragraph', attrs: { text: { $t: 'areas.header' } } }] },
  'templates/pages/about.json': {
    name: { $t: 'tpl.about.name' },
    blocks: [{ type: 'core/paragraph', attrs: { text: { $t: 'common.name.1' } } }],
  },
};

describe('npm run i18n:check', () => {
  it('passes a clean tree', () => {
    const { status, lines } = check(CLEAN);
    expect(lines.at(-1)).toMatch(/^i18n-check: ok \(/);
    expect(status).toBe(0);
  });

  it('fails a broken tree, each problem with file:line', () => {
    const { status, lines } = check({
      ...CLEAN,
      'packages/admin/src/broken.tsx': [
        'export function Broken() {',
        '  const t = useT();',
        "  return <p>{t('shell.nope')}</p>;",
        '  // i18n-keys: shell.declared_missing',
        '}',
        '',
      ].join('\n'),
      'packages/server/src/mail.ts': "\nexport const m = (lang: string) => t('site', lang, 'site.nope');\n",
      'locales/admin/shell/extra/en.json': { 'shell.title': 'Again' },
      'locales/admin/server/fi.json': '{\n  "server.errors.not_found": "Ei",\n  "server.errors.not_found": "Ei löytynyt"\n}\n',
      'locales/admin/shell/sv.json': {
        'shell.title': 'Översikt',
        'shell.comments': { one: 'en kommentar', other: 'kommentarer' },
        'shell.status.draft': 'Utkast',
        'shell.extra': 'Extra',
      },
      'locales/admin/shell/pl.json': {
        'shell.title': 'Pulpit',
        'shell.comments': { one: '{count} komentarz', other: '{count} komentarzy' },
        'shell.status.draft': 'Szkic',
        'shell.status.published': 'Opublikowany',
      },
      'locales/admin/editor/en.json': { 'shell.wrong_area': 'Wrong area' },
      'locales/admin/tools/sv.json': { 'tools.title': 'Verktyg' },
      'locales/templates/common/sv.json': { 'common.privacy.slug': 'tjänster', 'common.name.1': 'Anna' },
      'templates/pages/about.json': {
        name: { $t: 'tpl.about.name' },
        blocks: [{ type: 'core/heading', attrs: { text: { $t: 'tpl.about.hero.title' } } }],
      },
      'plugins/forms/i18n/en.json': { 'manifest.name': 'Forms', 'fields.email': 'Email', 'settings.to': 'To',
        'settings.to.help': 'Help', 'settings.mode': 'Mode', 'settings.mode.a': 'A', 'sections.main': 'Main' },
    });
    expect(status).toBe(1);
    const expected = [
      'locales/admin/editor/en.json:2 key "shell.wrong_area" must start with "editor." in this folder',
      'locales/admin/server/fi.json:3 key "server.errors.not_found" is defined twice (first at line 2)',
      'locales/admin/shell/extra/en.json:2 key "shell.title" is defined twice (also in locales/admin/shell/en.json:2)',
      'locales/admin/shell/pl.json:3 key "shell.comments" lacks plural categories "few", "many" (Intl.PluralRules("pl-PL"))',
      'locales/admin/shell/sv.json:1 missing key "shell.status.published" (locales/admin/shell/en.json:8)',
      'locales/admin/shell/sv.json:3 key "shell.comments" lacks the placeholder {count} that locales/admin/shell/en.json has',
      'locales/admin/shell/sv.json:8 key "shell.extra" is not in locales/admin/shell/en.json',
      'locales/admin/tools/sv.json:1 no en.json next to it in locales/admin/tools/',
      'locales/templates/common/sv.json:2 key "common.privacy.slug" is "tjänster", but slugify gives "tjanster"',
      'packages/admin/src/broken.tsx:3 missing key "shell.nope" in admin/shell/en.json',
      'packages/admin/src/broken.tsx:4 missing key "shell.declared_missing" in admin/shell/en.json',
      'packages/server/src/mail.ts:2 missing key "site.nope" in site/en.json',
      'plugins/forms/plugin.json:4 missing key "manifest.description" in plugins/forms/i18n/en.json',
      'templates/pages/about.json:10 missing key "tpl.about.hero.title" in templates/page-about/en.json',
    ];
    for (const line of expected) expect(lines).toContain(line);
    expect(lines.at(-1)).toMatch(new RegExp(`^i18n-check: ${expected.length} problems \\(`));
    expect(lines.join('\n')).not.toContain('commented_out');
    expect(lines.join('\n')).not.toContain('not.checked.in.tests');
    expect(lines.join('\n')).not.toContain('nope.in_a_comment');
  });

  it('with --complete, asks for all five language files next to each English file', () => {
    const { status, lines } = check(CLEAN, '--complete');
    expect(status).toBe(1);
    expect(lines).toContain('locales/admin/shell/en.json:1 locales/admin/shell/nb.json is missing (every shipped language has every file)');
    expect(lines).not.toContain('locales/admin/shell/en.json:1 locales/admin/shell/sv.json is missing (every shipped language has every file)');
  });

  it('reports a key used in a plugin or theme against its own catalog', () => {
    const { lines } = check({
      ...CLEAN,
      'plugins/forms/src/index.ts': "api.t('fields.nope');\n",
      'themes/fjord/views/single.njk': "{{ t('menus.nope') }}\n",
      'themes/base/theme.json': { id: 'base', name: 'manifest.name', menus: { footer: 'menus.footer' } },
    });
    expect(lines).toContain('plugins/forms/src/index.ts:1 missing key "fields.nope" in plugins/forms/i18n/en.json');
    expect(lines).toContain('themes/fjord/views/single.njk:1 missing key "menus.nope" in themes/fjord/i18n/en.json');
    expect(lines).toContain('themes/base/theme.json:5 missing key "menus.footer" in themes/base/i18n/en.json');
  });

  it('refuses unknown arguments', () => {
    const { status, lines } = check(CLEAN, '--fix');
    expect(status).toBe(2);
    expect(lines[0]).toBe('i18n-check: unknown argument --fix');
  });
});
