// Public icons and social service icons (PLAN 4.5, D52): inline SVG in currentColor, decorative unless labelled,
// one for every PublicIcon and SocialService; ICON_KEYS names Lucide icons without duplicates.
import { describe, expect, it } from 'vitest';
import { ICON_KEYS, MENU_ICONS, PUBLIC_ICONS, SOCIAL_SERVICES, iconSvg } from '@folio/shared/icons';
import { xssProblems, XSS_STRINGS } from '../fixtures/xss.js';

describe('iconSvg', () => {
  it('draws every public icon with strokes', () => {
    for (const name of PUBLIC_ICONS) {
      const svg = iconSvg(name).value;
      expect(svg, name).toMatch(new RegExp(`^<svg class="fo-icon fo-icon-${name}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor"`));
      expect(svg, name).toMatch(/aria-hidden="true" focusable="false">(<(path|circle|rect|line|polyline|polygon|ellipse) [^<>]*\/>)+<\/svg>$/);
    }
  });

  it('draws every social service, the brands filled', () => {
    for (const name of SOCIAL_SERVICES) {
      const svg = iconSvg(name, { set: 'social' }).value;
      expect(svg, name).toContain(`class="fo-icon fo-icon-${name}"`);
      expect(svg, name).toMatch(/<(path|circle|rect)\b/);
      const brand = !['email', 'rss', 'link', 'linkedin'].includes(name);
      expect(svg.includes('fill="currentColor"'), name).toBe(brand);
    }
  });

  it('tells the public close icon from the X logo', () => {
    expect(iconSvg('x').value).toContain('stroke="currentColor"');
    expect(iconSvg('x', { set: 'social' }).value).toContain('fill="currentColor"');
    expect(iconSvg('github').value).toContain('fill="currentColor"');
  });

  it('labels an icon when asked, escaping the label', () => {
    expect(iconSvg('heart', { label: 'Favourite' }).value).toContain(' role="img" aria-label="Favourite">');
    for (const s of XSS_STRINGS) expect(xssProblems(iconSvg('star', { label: s }).value)).toEqual([]);
  });

  it('sizes icons between 8 and 512 pixels and draws nothing for unknown names', () => {
    expect(iconSvg('star', { size: 40 }).value).toContain('width="40" height="40"');
    expect(iconSvg('star', { size: 2 }).value).toContain('width="8" height="8"');
    expect(iconSvg('star', { size: Number.NaN }).value).toContain('width="24" height="24"');
    expect(iconSvg('not-an-icon').value).toBe('');
    expect(iconSvg('"><script>').value).toBe('');
  });
});

describe('icon keys', () => {
  it('have no duplicates and include the menu icons and the plugin keys of docs/plugins.md', () => {
    expect(new Set(ICON_KEYS).size).toBe(ICON_KEYS.length);
    const keys = new Set<string>(ICON_KEYS);
    for (const k of MENU_ICONS) expect(keys.has(k), k).toBe(true);
    const plugins = `activity archive badge-dollar-sign boxes chart-line chevrons-right clipboard-list code construction cookie
      file-text gauge hash heading image image-down images inbox key-round languages layout-grid layout-list list-checks
      list-collapse list-tree mail mail-plus map panel-top pencil-line quote repeat rows-3 scissors search send share-2
      shield-alert shield-check signpost smile sparkles spell-check square-dashed table text-cursor-input timer
      triangle-alert user-round`.split(/\s+/);
    for (const k of plugins) expect(keys.has(k), k).toBe(true);
  });
});
