/// <reference types="node" />
// PLAN 13.17 and 16.2: every token pair the admin draws reaches 4.5:1 for text and 3:1 for UI parts and the focus
// ring, in the light and the dark set. The test reads ui/tokens.css itself, so it checks what ships.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(import.meta.dirname, '../../src/ui/tokens.css'), 'utf8');

/** The custom properties of the first rule whose selector is `selector`. */
function tokens(source: string, selector: string): Map<string, string> {
  const start = source.indexOf(`${selector} {`);
  if (start === -1) throw new Error(`no rule for ${selector}`);
  const open = source.indexOf('{', start);
  const close = source.indexOf('}', open);
  const map = new Map<string, string>();
  for (const m of source.slice(open + 1, close).matchAll(/(--fo-[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    if (m[1] && m[2]) map.set(m[1], m[2].trim());
  }
  return map;
}

function mediaBlock(source: string): string {
  const start = source.indexOf('@media (prefers-color-scheme: dark)');
  if (start === -1) throw new Error('no prefers-color-scheme block');
  return source.slice(start);
}

function luminance(hex: string): number {
  const digits = /^#([0-9a-f]{6})$/i.exec(hex)?.[1];
  if (!digits) throw new Error(`not a #rrggbb color: ${hex}`);
  const channels = [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [
    number,
    number,
    number,
  ];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** [foreground, background]: text at 4.5:1. */
const TEXT_PAIRS: [string, string][] = [
  ['--fo-text', '--fo-bg'],
  ['--fo-text', '--fo-surface'],
  ['--fo-text-muted', '--fo-bg'],
  ['--fo-text-muted', '--fo-surface'],
  ['--fo-link', '--fo-bg'],
  ['--fo-link', '--fo-surface'],
  ['--fo-primary', '--fo-surface'],
  ['--fo-primary-hover', '--fo-surface'],
  ['--fo-on-primary', '--fo-primary'],
  ['--fo-on-primary', '--fo-primary-hover'],
  ['--fo-danger', '--fo-surface'],
  ['--fo-on-danger', '--fo-danger'],
  ['--fo-bar-text', '--fo-bar-bg'],
  ['--fo-menu-current-text', '--fo-menu-current-bg'],
  ['--fo-text', '--fo-notice-info-bg'],
  ['--fo-text', '--fo-notice-success-bg'],
  ['--fo-text', '--fo-notice-warning-bg'],
  ['--fo-text', '--fo-notice-error-bg'],
  ['--fo-danger', '--fo-notice-error-bg'],
  ['--fo-text', '--fo-surface-alt'],
  ['--fo-text-muted', '--fo-surface-alt'],
  ['--fo-link', '--fo-surface-alt'],
  ['--fo-text', '--fo-selected-bg'],
  ['--fo-link', '--fo-selected-bg'],
  ['--fo-tooltip-text', '--fo-tooltip-bg'],
  ['--fo-text', '--fo-chip-neutral-bg'],
];

/** UI parts and focus rings at 3:1 (1.4.11). */
const UI_PAIRS: [string, string][] = [
  ['--fo-border', '--fo-surface'],
  ['--fo-border', '--fo-bg'],
  ['--fo-primary', '--fo-bg'],
  ['--fo-focus', '--fo-bg'],
  ['--fo-focus', '--fo-surface'],
  ['--fo-bar-focus', '--fo-bar-bg'],
  ['--fo-notice-info-accent', '--fo-notice-info-bg'],
  ['--fo-notice-success-accent', '--fo-notice-success-bg'],
  ['--fo-notice-warning-accent', '--fo-notice-warning-bg'],
  ['--fo-notice-error-accent', '--fo-notice-error-bg'],
  ['--fo-chip-neutral-accent', '--fo-chip-neutral-bg'],
  ['--fo-border', '--fo-surface-alt'],
  ['--fo-border', '--fo-selected-bg'],
  ['--fo-primary', '--fo-surface-alt'],
  ['--fo-focus', '--fo-surface-alt'],
  ['--fo-focus', '--fo-selected-bg'],
];

const light = tokens(css, ":root,\n[data-scheme='light']");
const dark = tokens(css, "[data-scheme='dark']");
const systemDark = tokens(mediaBlock(css), ":root:not([data-scheme='light']):not([data-scheme='dark'])");

function check(set: Map<string, string>, pairs: [string, string][], min: number): string[] {
  const failures: string[] = [];
  for (const [fg, bg] of pairs) {
    const a = set.get(fg);
    const b = set.get(bg);
    if (!a || !b) {
      failures.push(`${fg} or ${bg} is missing`);
      continue;
    }
    const ratio = contrast(a, b);
    if (ratio < min) failures.push(`${fg} ${a} on ${bg} ${b}: ${ratio.toFixed(2)} < ${min}`);
  }
  return failures;
}

describe('admin tokens', () => {
  it('has text at 4.5:1 and UI parts at 3:1 in the light set', () => {
    expect(check(light, TEXT_PAIRS, 4.5)).toEqual([]);
    expect(check(light, UI_PAIRS, 3)).toEqual([]);
  });

  it('has text at 4.5:1 and UI parts at 3:1 in the dark set', () => {
    expect(check(dark, TEXT_PAIRS, 4.5)).toEqual([]);
    expect(check(dark, UI_PAIRS, 3)).toEqual([]);
  });

  it('uses the same dark set for the system setting', () => {
    expect(Object.fromEntries(systemDark)).toEqual(Object.fromEntries(dark));
  });

  it('gives the dark set a value for every color of the light set', () => {
    const colors = [...light.keys()].filter((name) => light.get(name)?.startsWith('#'));
    expect(colors.filter((name) => !dark.has(name))).toEqual([]);
  });

  it('gives an element with data-scheme=light the light set inside a dark admin (the editor canvas, 13.17)', () => {
    expect(css).toMatch(/:root,\n\[data-scheme='light'\] \{\s*color-scheme: light;/);
    // The system's dark set leaves a root marked light alone; an element marked light inside it takes the rule above.
    expect(css).toContain(":root:not([data-scheme='light']):not([data-scheme='dark'])");
  });

  it('sets a 2 px focus ring and the 24 px target minimum', () => {
    expect(light.get('--fo-focus-width')).toBe('2px');
    expect(light.get('--fo-target-min')).toBe('24px');
    expect(css).toMatch(/\[data-scheme='dark'\] \{\s*color-scheme: dark;/);
  });
});
