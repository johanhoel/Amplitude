/// <reference types="node" />
// The editor's panels scroll on their own (PLAN 12, 13.1). Each panel is positioned, so it is the containing block of
// the absolutely positioned parts inside it, such as visually hidden inputs. Without that, those parts are placed
// against the panels' shared parent, escape the panel's scrolling, and make the page taller than the window. jsdom
// does no layout, so the test reads the stylesheet that ships.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(import.meta.dirname, '../../src/editor/EditorScreen.module.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

interface Block {
  prelude: string;
  body: string;
}

/** The top-level blocks of `source`: rules and at-rules, each with the text between its braces. */
function blocks(source: string): Block[] {
  const out: Block[] = [];
  let i = 0;
  for (;;) {
    const open = source.indexOf('{', i);
    if (open === -1) return out;
    let depth = 1;
    let j = open + 1;
    for (; depth > 0 && j < source.length; j++) {
      if (source[j] === '{') depth++;
      else if (source[j] === '}') depth--;
    }
    out.push({ prelude: source.slice(i, open).trim(), body: source.slice(open + 1, j - 1) });
    i = j;
  }
}

/** The `position` a top-level rule for `selector` sets, outside any media query. */
function basePosition(selector: string): string | undefined {
  let value: string | undefined;
  for (const block of blocks(css)) {
    if (block.prelude.startsWith('@')) continue;
    if (!block.prelude.split(',').map((s) => s.trim()).includes(selector)) continue;
    value = /(?:^|;)\s*position\s*:\s*([^;]+);/.exec(block.body)?.[1]?.trim() ?? value;
  }
  return value;
}

describe('editor panels', () => {
  it.each(['.start', '.canvasArea', '.end'])('%s is the containing block of what it holds', (selector) => {
    expect(basePosition(selector)).toBe('relative');
  });

  it('under 960 px the side panels still lie over the canvas', () => {
    const all = blocks(css);
    const narrow = all.findIndex((b) => b.prelude === '@media (max-width: 959px)');
    expect(narrow).toBeGreaterThan(-1);
    const rule = blocks(all[narrow]?.body ?? '').find((b) => b.prelude.split(',').map((s) => s.trim()).join() === '.start,.end');
    expect(rule?.body).toMatch(/position\s*:\s*absolute/);
    // The narrow rule comes after the base rules, so it wins over their `position: relative`.
    const lastBase = Math.max(...['.start', '.end'].map((s) => all.findIndex((b) => b.prelude === s)));
    expect(narrow).toBeGreaterThan(lastBase);
  });
});
