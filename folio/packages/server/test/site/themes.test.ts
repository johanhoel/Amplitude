// Themes (PLAN 8.6, 14.2, templates.md 2.5 and 3): manifest checks and the child merge, tokens CSS, the nunjucks
// rules, and static checks of the base theme's files, strings, parts and colors.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { registerCoreBlocks } from '@folio/shared/blocks';
import { BlockRegistry } from '@folio/shared/registry';
import { html } from '@folio/shared/render';
import { partFileSchema, resolveTemplate } from '@folio/shared/templates';
import { appPaths } from '../../src/paths.js';
import { renderTemplate, safeString, themeEnvironment, toTemplateValue } from '../../src/themes/engine.js';
import {
  initThemes,
  isThemeCssValue,
  listThemes,
  missingRequired,
  readManifest,
  themeById,
  themeError,
  type MergedTheme,
  type ThemeManifest,
} from '../../src/themes/loader.js';
import { buildThemeCss } from '../../src/themes/tokens.js';
import { settingBodyClasses } from '../../src/themes/settings.js';

const BASE_DIR = join(appPaths.themes, 'base');
const temps: string[] = [];

function temp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'folio-theme-'));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
  initThemes();
});

function files(dir: string, ext: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...files(path, ext));
    else if (entry.name.endsWith(ext)) out.push(path);
  }
  return out;
}

/** A selector list split at its top-level commas (not those inside :where() or :is()). */
function topLevel(selector: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < selector.length; i++) {
    const c = selector[i];
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === ',' && depth === 0) {
      out.push(selector.slice(start, i));
      start = i + 1;
    }
  }
  out.push(selector.slice(start));
  return out;
}

function baseManifest(): ThemeManifest {
  const { manifest, error } = readManifest(BASE_DIR, 'base');
  if (!manifest) throw new Error(error ?? 'no manifest');
  return manifest;
}

function base(): MergedTheme {
  const theme = themeById('base');
  if (!theme) throw new Error(themeError('base') ?? 'base theme not usable');
  return theme;
}

describe('the manifest (8.6.2)', () => {
  it('reads the base theme with every required token and setting', () => {
    const m = baseManifest();
    expect(missingRequired(m)).toBeNull();
    expect(m.id).toBe('base');
    expect(Object.keys(m.layouts)).toEqual(expect.arrayContaining(['default', 'full-width', 'narrow', 'sidebar', 'landing']));
  });

  it('refuses a manifest whose id is not the folder name, or that misses required tokens', () => {
    const dir = temp();
    const m = JSON.parse(readFileSync(join(BASE_DIR, 'theme.json'), 'utf8')) as Record<string, unknown>;
    writeFileSync(join(dir, 'theme.json'), JSON.stringify(m));
    expect(readManifest(dir, 'other').manifest).toBeNull();
    const tokens = m['tokens'] as { palette: { slug: string }[] };
    const without = { ...m, tokens: { ...tokens, palette: tokens.palette.filter((p) => p.slug !== 'muted') } };
    const parsed = (() => {
      writeFileSync(join(dir, 'theme.json'), JSON.stringify(without));
      return readManifest(dir, 'base');
    })();
    expect(parsed.manifest === null || missingRequired(parsed.manifest) !== null).toBe(true);
  });

  it('refuses CSS values that could break out of a declaration', () => {
    for (const ok of ['#1c1f24', '42rem', 'var(--fo-font-system-sans)', 'clamp(1rem, 2vw + 1rem, 3rem)', '"Iowan Old Style", serif']) {
      expect(isThemeCssValue(ok.replace(/"/g, ''))).toBe(true);
    }
    for (const bad of ['red;}body{display:none', 'url(https://cdn.test/x.woff2)', 'expression(alert(1))', 'calc(1rem', '1rem /* x */', 'javascript:x', '</style>']) {
      expect(isThemeCssValue(bad)).toBe(false);
    }
  });

  it('refuses a cssVar setting with a free text value', () => {
    const dir = temp();
    const m = JSON.parse(readFileSync(join(BASE_DIR, 'theme.json'), 'utf8')) as { settings: Record<string, unknown> };
    m.settings['radius'] = { type: 'text', label: 'settings.radius', default: '8px', output: { cssVar: '--fo-radius' } };
    writeFileSync(join(dir, 'theme.json'), JSON.stringify(m));
    expect(readManifest(dir, 'base').manifest).toBeNull();
  });
});

describe('child themes (8.6.3)', () => {
  function installChild(dataDir: string, manifest: Record<string, unknown>, extra: Record<string, string> = {}): void {
    const dir = join(dataDir, 'themes', String(manifest['id']));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'theme.json'), JSON.stringify(manifest));
    for (const [rel, text] of Object.entries(extra)) {
      mkdirSync(join(dir, rel, '..'), { recursive: true });
      writeFileSync(join(dir, rel), text);
    }
  }

  it('merges tokens by slug, styles parent first, and finds files in the child first', () => {
    const dataDir = temp();
    installChild(
      dataDir,
      {
        id: 'quayside',
        name: 'manifest.name',
        version: '1.0.0',
        description: 'manifest.description',
        author: 'Folio',
        parent: 'base',
        requires: { folio: '>=0.0.0' },
        screenshot: 'screenshot.jpg',
        tokens: { palette: [{ slug: 'accent', name: 'palette.accent', color: '#7a1f5c' }] },
        styles: { content: [], site: ['assets/quayside.css'] },
      },
      { 'assets/quayside.css': '.site-main{}', 'views/home.njk': '{% extends layoutFile %}{% block content %}child home{% endblock %}' },
    );
    initThemes({ dataDir, version: '1.0.0' });
    const child = themeById('quayside');
    expect(themeError('quayside')).toBeNull();
    expect(child?.tokens.palette.find((p) => p.slug === 'accent')?.color).toBe('#7a1f5c');
    expect(child?.tokens.palette.find((p) => p.slug === 'base')?.color).toBe('#ffffff');
    expect(child?.styles.site).toEqual(['assets/site.css', 'assets/quayside.css']);
    expect(child?.dirs[0]).toContain('quayside');
    expect(listThemes().find((t) => t.id === 'quayside')?.origin).toBe('installed');
  });

  it('refuses an installed theme that takes a bundled id, and a child of a child', () => {
    const dataDir = temp();
    const manifest = JSON.parse(readFileSync(join(BASE_DIR, 'theme.json'), 'utf8')) as Record<string, unknown>;
    installChild(dataDir, { ...manifest, name: 'manifest.name' });
    installChild(dataDir, { ...manifest, id: 'one', parent: 'base' });
    installChild(dataDir, { ...manifest, id: 'two', parent: 'one' });
    initThemes({ dataDir, version: '1.0.0' });
    expect(listThemes().filter((t) => t.id === 'base')).toHaveLength(1);
    expect(listThemes().find((t) => t.id === 'base')?.origin).toBe('bundled');
    expect(themeById('two')).toBeNull();
    expect(themeError('two')).toMatch(/cannot be a parent/);
  });
});

describe('tokens CSS (8.6.4)', () => {
  it('writes the custom properties, the setting values and the font size classes', () => {
    const theme = base();
    const css = buildThemeCss(theme, { radius: '16px', colorAccent: '#aa3300', colorBase: '', fontBody: 'var(--fo-font-system-serif)' });
    expect(css).toContain(':root{');
    expect(css).toContain('--fo-color-base:#ffffff');
    expect(css).toContain('--fo-space-m:');
    expect(css).toContain('--fo-content-width:42rem');
    expect(css).toContain('--fo-wide-width:72rem');
    expect(css).toContain('--fo-radius:16px');
    expect(css).toContain('--fo-color-accent:#aa3300');
    expect(css).toContain('--fo-font-body:var(--fo-font-system-serif)');
    expect(css).toContain('.fo-content .fo-fs-huge{font-size:var(--fo-size-huge)}');
    expect(css).not.toMatch(/url\(|@import|https?:/);
  });

  it('ignores setting values outside the field rules', () => {
    const css = buildThemeCss(base(), { radius: '3px;}body{display:none', colorAccent: 'red;}' });
    expect(css).not.toContain('display:none');
    expect(css).not.toContain('red;}');
  });

  it('adds body classes from settings, booleans only when true', () => {
    const classes = settingBodyClasses(base(), { headerLayout: 'split', headerSticky: false, sidebarPosition: 'start' });
    expect(classes).toEqual(expect.arrayContaining(['fo-header-split', 'fo-sidebar-start']));
    expect(classes).not.toContain('fo-header-sticky');
  });
});

describe('the nunjucks rules (8.6.7, 14.2)', () => {
  function themeWith(views: Record<string, string>): MergedTheme {
    const dir = temp();
    for (const [name, text] of Object.entries(views)) {
      mkdirSync(join(dir, 'views'), { recursive: true });
      writeFileSync(join(dir, 'views', name), text);
    }
    return { ...base(), id: `t${temps.length}`, dirs: [dir] };
  }

  it('escapes every string, and | safe does not turn escaping off', () => {
    const theme = themeWith({ 'a.njk': '{{ v }}|{{ v | safe }}|{{ s }}|{{ s | safe }}' });
    const out = renderTemplate(theme, 'a.njk', { v: '<b>x</b>', s: safeString(html`<i>${'<y>'}</i>`) });
    expect(out).toBe('&lt;b&gt;x&lt;/b&gt;|&lt;b&gt;x&lt;/b&gt;|<i>&lt;y&gt;</i>|<i>&lt;y&gt;</i>');
  });

  it('turns SafeHtml into SafeString at any depth, and nothing else', () => {
    const theme = themeWith({ 'b.njk': '{{ ext.a.h }}{{ ext.a.list[0] }}{{ ext.a.t }}' });
    const value = toTemplateValue({ ext: { a: { h: html`<b>ok</b>`, list: [html`<i>k</i>`], t: '<u>no</u>' } } }) as Record<string, unknown>;
    expect(renderTemplate(theme, 'b.njk', value)).toBe('<b>ok</b><i>k</i>&lt;u&gt;no&lt;/u&gt;');
  });

  it('json_script and safe_url follow the shared rules', () => {
    const theme = themeWith({ 'c.njk': '{{ d | json_script }}|{{ u | safe_url }}' });
    expect(renderTemplate(theme, 'c.njk', { d: { a: '</script>' }, u: 'javascript:alert(1)' })).toBe('{"a":"\\u003c/script\\u003e"}|#');
  });

  it('does not load templates outside the theme folders', () => {
    const theme = themeWith({ 'd.njk': '{% include "../../../etc/passwd" %}' });
    expect(() => renderTemplate(theme, 'd.njk', {})).toThrow();
    expect(themeEnvironment(theme)).toBe(themeEnvironment(theme));
  });
});

describe('the base theme files', () => {
  const templates = [...files(join(BASE_DIR, 'views'), '.njk'), ...files(join(BASE_DIR, 'layouts'), '.njk')];

  it('has every view of templates.md 3.3 and the layout files theme.json names', () => {
    const names = templates.map((p) => relative(BASE_DIR, p));
    for (const view of ['index', 'home', 'single', 'singular', 'page', 'archive', 'search', '404']) expect(names).toContain(`views/${view}.njk`);
    for (const layout of Object.values(baseManifest().layouts)) expect(names).toContain(layout.file);
    expect(names).toContain('layouts/document.njk');
  });

  it('uses no | safe, no autoescape switch and no inline script (8.6.7)', () => {
    for (const path of templates) {
      const text = readFileSync(path, 'utf8');
      expect(text, path).not.toMatch(/\|\s*safe\b(?!_url)/);
      expect(text, path).not.toMatch(/autoescape/);
      expect(text, path).not.toMatch(/<script\b/i);
      expect(text, path).not.toMatch(/\son[a-z]+\s*=/i);
    }
  });

  it('names only strings that exist in the site or theme catalogs', () => {
    const site = JSON.parse(readFileSync(join(appPaths.locales, 'site', 'en.json'), 'utf8')) as Record<string, unknown>;
    const theme = JSON.parse(readFileSync(join(BASE_DIR, 'i18n', 'en.json'), 'utf8')) as Record<string, unknown>;
    const has = (key: string): boolean => key in site || key in theme;
    for (const path of templates) {
      for (const m of readFileSync(path, 'utf8').matchAll(/\bt\('([a-z0-9_.-]+)'/g)) expect(has(m[1] ?? ''), `${path}: ${m[1]}`).toBe(true);
    }
    for (const path of files(join(BASE_DIR, 'parts'), '.json')) {
      for (const m of readFileSync(path, 'utf8').matchAll(/"\$t":\s*"([a-z0-9_.-]+)"/g)) expect(has(m[1] ?? ''), `${path}: ${m[1]}`).toBe(true);
    }
  });

  it('has part files that validate and resolve to registered blocks', async () => {
    const registry = new BlockRegistry();
    registerCoreBlocks(registry);
    for (const area of Object.keys(baseManifest().areas)) {
      const file = partFileSchema.parse(JSON.parse(readFileSync(join(BASE_DIR, 'parts', `${area}.json`), 'utf8')));
      const blocks = await resolveTemplate(file.blocks, {
        lang: 'en',
        domain: 'theme.base',
        mode: 'part-default',
        t: (key) => key,
        isRegistered: (type) => registry.get(type) !== undefined,
        media: () => Promise.resolve(0),
        timeZone: 'UTC',
        part: { theme: 'base', area },
      });
      const walk = (list: typeof blocks): void => {
        for (const b of list) {
          expect(registry.get(b.type), `${area}: ${b.type}`).toBeDefined();
          if (b.inner) walk(b.inner);
        }
      };
      expect(blocks.length).toBeGreaterThan(0);
      walk(blocks);
    }
  });

  it('keeps its CSS to the rules of templates.md 2.5 and 8.6', () => {
    const content = readFileSync(join(BASE_DIR, 'assets', 'content.css'), 'utf8');
    const site = readFileSync(join(BASE_DIR, 'assets', 'site.css'), 'utf8');
    for (const css of [content, site]) {
      expect(css).not.toMatch(/@import|url\(\s*["']?https?:/);
      expect(css).not.toMatch(/—/);
      // Focus outlines go away only where :focus-visible keeps them for keyboard users.
      for (const m of css.matchAll(/([^{}]+)\{[^}]*outline:\s*(?:none|0)\b[^}]*\}/g)) {
        expect(m[1]?.trim()).toMatch(/:focus:not\(:focus-visible\)$/);
      }
    }
    // Every content.css rule applies under .fo-content (8.6.1); a body class may come first.
    const selectors = [...content.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(?:^|})\s*([^{}@]+)\{/g)].map((m) => m[1]?.trim() ?? '');
    for (const sel of selectors.filter((s) => s !== '' && !/^(from|to|\d+%)$/.test(s))) {
      for (const part of topLevel(sel)) expect(part.trim(), sel).toMatch(/(^|\s)\.fo-content\b|^:root\b|^html\b/);
    }
    // Form controls draw their edge in muted or contrast, never border (WCAG 1.4.11).
    for (const css of [content, site]) {
      for (const m of css.matchAll(/([^{}]*(?:input|select|textarea)[^{}]*)\{([^}]*)\}/g)) {
        expect(m[2], m[1]).not.toMatch(/border[^;]*var\(--fo-color-border\)/);
      }
    }
    // The embed placeholder keeps its text readable at any height (4.5).
    for (const m of content.matchAll(/\.fo-embed-ph[^{]*\{([^}]*)\}/g)) {
      expect(m[1]).not.toMatch(/overflow:\s*hidden/);
      expect(m[1]).not.toMatch(/(?<!min-)(?<!max-)(?:block-size|height):/);
    }
  });

  it('meets the contrast rules with its palette', () => {
    const palette = Object.fromEntries(baseManifest().tokens.palette.map((p) => [p.slug, p.color]));
    const lum = (hex: string): number => {
      const n = hex.replace('#', '');
      const c = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * (c[0] ?? 0) + 0.7152 * (c[1] ?? 0) + 0.0722 * (c[2] ?? 0);
    };
    const ratio = (a: string, b: string): number => {
      const [x, y] = [lum(palette[a] ?? ''), lum(palette[b] ?? '')].sort((p, q) => q - p);
      return ((x ?? 0) + 0.05) / ((y ?? 0) + 0.05);
    };
    // The pairs of templates.md 2.3; accent-2 is decoration only and has no text pair.
    const text: [string, string][] = [
      ['contrast', 'base'],
      ['contrast', 'surface'],
      ['muted', 'base'],
      ['muted', 'surface'],
      ['accent', 'base'],
      ['accent', 'surface'],
      ['accent-contrast', 'accent'],
      ['base', 'contrast'],
      ['border', 'contrast'],
    ];
    for (const [fg, bg] of text) expect(ratio(fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    for (const fg of ['accent', 'muted']) {
      for (const bg of ['base', 'surface']) expect(ratio(fg, bg), `${fg} edge on ${bg}`).toBeGreaterThanOrEqual(3);
    }
  });

  it('copies cleanly as a child folder (no absolute paths in the manifest)', () => {
    const dir = temp();
    cpSync(BASE_DIR, join(dir, 'base'), { recursive: true });
    const text = readFileSync(join(dir, 'base', 'theme.json'), 'utf8');
    expect(text).not.toMatch(/"\/(?!\/)/);
    expect(readManifest(join(dir, 'base'), 'base').manifest).not.toBeNull();
  });
});
