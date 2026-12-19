// blocks.css (PLAN 4.10): rules for the classes and custom properties the renderer writes, container queries
// instead of media queries, and a placeholder box that never clips its text (templates.md 2.7).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('../../css/blocks.css', import.meta.url), 'utf8');
const rules = css.replace(/\/\*[\s\S]*?\*\//g, '');

/** The declarations of every rule whose selector list names `selector`. */
function declarationsFor(selector: string): string {
  const out: string[] = [];
  for (const m of rules.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selectors = (m[1] ?? '').split(',').map((s) => s.trim());
    if (selectors.some((s) => s === selector || s.endsWith(` ${selector}`) || s.endsWith(`>${selector}`))) out.push(m[2] ?? '');
  }
  return out.join(';');
}

describe('blocks.css', () => {
  it('parses: balanced braces and no media queries', () => {
    let depth = 0;
    for (const ch of rules) {
      if (ch === '{') depth += 1;
      if (ch === '}') depth -= 1;
      expect(depth).toBeGreaterThanOrEqual(0);
    }
    expect(depth).toBe(0);
    expect(rules).not.toMatch(/@media/);
    expect(rules).toContain('container: fo-content / inline-size');
  });

  it('styles every class and custom property blockAttrs writes', () => {
    for (const cls of [
      'fo-w-content',
      'fo-w-wide',
      'fo-w-full',
      'fo-ta-start',
      'fo-ta-center',
      'fo-ta-end',
      'fo-hide-mobile',
      'fo-hide-tablet',
      'fo-hide-desktop',
      'fo-has-text',
      'fo-has-bg',
      'fo-has-padding',
      'fo-has-margin',
      'fo-unknown-block',
      'fo-block-error',
    ]) {
      expect(rules, cls).toMatch(new RegExp(`\\.${cls}\\b`));
    }
    for (const prop of ['--fo-text', '--fo-bg', '--fo-pt', '--fo-pr', '--fo-pb', '--fo-pl', '--fo-mt', '--fo-mb']) {
      expect(rules, prop).toContain(`var(${prop}`);
    }
  });

  it('hides blocks by the width of the content container: mobile to 600px, tablet to 1024px', () => {
    expect(rules).toMatch(/@container fo-content \(width <= 600px\) \{\s*\.fo-hide-mobile/);
    expect(rules).toMatch(/@container fo-content \(600px < width <= 1024px\) \{\s*\.fo-hide-tablet/);
    expect(rules).toMatch(/@container fo-content \(width > 1024px\) \{\s*\.fo-hide-desktop/);
  });

  it('lays out the layout blocks from the custom properties they write', () => {
    expect(declarationsFor('.fo-columns')).toContain('grid-template-columns: var(--fo-cols');
    expect(declarationsFor('.fo-group.fo-layout-grid')).toContain('var(--fo-grid-cols');
    expect(declarationsFor('.fo-gallery-items')).toContain('var(--fo-gallery-cols');
    expect(declarationsFor('.fo-spacer')).toContain('var(--fo-spacer');
    expect(declarationsFor('.fo-cover-overlay')).toContain('var(--fo-overlay-opacity');
    expect(declarationsFor('.fo-post-list-items')).toContain('var(--fo-post-cols');
  });

  it('hides an empty column once the columns stack, where it would only add a gap', () => {
    for (const selector of ['.fo-columns.fo-stack-mobile > .fo-column:empty', '.fo-columns.fo-stack-tablet > .fo-column:empty']) {
      expect(declarationsFor(selector), selector).toContain('display: none');
    }
    // Inside the container queries only: side by side, an empty column still holds its share of the row.
    const outside = rules.replace(/@container[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
    expect(outside).not.toContain(':empty');
  });

  it('keeps the embed placeholder a centered column without clipping or a fixed height', () => {
    const ph = declarationsFor('.fo-embed-ph');
    expect(ph).toContain('flex-direction: column');
    expect(ph).toContain('align-items: center');
    expect(ph).toContain('justify-content: center');
    expect(ph).not.toMatch(/overflow\s*:\s*hidden/);
    expect(ph).not.toMatch(/(^|;|\s)(block-size|height)\s*:/);
  });

  it('uses logical properties for spacing', () => {
    expect(rules).not.toMatch(/(^|[;{\s])(margin|padding)-(left|right|top|bottom)\s*:/);
    expect(rules).not.toMatch(/(^|[;{\s])(left|right|top|bottom)\s*:/);
  });
});
