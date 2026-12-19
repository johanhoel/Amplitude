// Columns in template parts (PLAN 8.6.6): a column whose blocks all render nothing, such as a footer column for a
// menu location with no menu, is left out with its ratio, so the other columns share the row. One column left
// renders in a group with the style of the columns block; a column with no blocks at all is a spacer and stays.
import { describe, expect, it } from 'vitest';
import { renderDocument } from '@folio/shared/render';
import { newBlockId, type Block } from '@folio/shared/schema';
import { dropEmptyColumns } from '../../src/themes/parts.js';
import { siteCtx } from '../embeds/render-ctx.js';

function block(type: string, attrs: Record<string, unknown> = {}, inner?: Block[]): Block {
  return inner === undefined ? { id: newBlockId(), type, attrs } : { id: newBlockId(), type, attrs, inner };
}

const text = (t: string): Block => block('core/paragraph', { text: [{ type: 'text', text: t }] });
const menu = (location: string): Block => block('core/navigation', { location, orientation: 'vertical', collapse: 'never' });
const column = (...inner: Block[]): Block => block('core/column', {}, inner);
const columns = (ratios: number[], inner: Block[], attrs: Record<string, unknown> = {}): Block =>
  block('core/columns', { ratios, stackBelow: 'tablet', ...attrs }, inner);

async function render(blocks: Block[]): Promise<{ blocks: Block[]; html: string }> {
  const ctx = siteCtx({ root: blocks });
  const kept = await dropEmptyColumns(blocks, ctx, {});
  return { blocks: kept, html: String(await renderDocument(kept, siteCtx({ root: kept }))) };
}

describe('columns in a part', () => {
  it('leave out a column whose blocks render nothing, with its ratio', async () => {
    const { blocks, html } = await render([columns([2, 1, 1], [column(text('Birch & Brook')), column(menu('footer')), column(text('Open daily'))])]);
    expect(blocks[0]?.attrs['ratios']).toEqual([2, 1]);
    expect(blocks[0]?.inner).toHaveLength(2);
    expect(html).toContain('--fo-cols:2fr 1fr');
    expect(html).not.toContain('<div class="fo-column"></div>');
  });

  it('keep a column with no blocks, which is a spacer', async () => {
    const { blocks } = await render([columns([1, 2, 1], [column(), column(text('Centered')), column(menu('social'))])]);
    expect(blocks[0]?.attrs['ratios']).toEqual([1, 2]);
    expect(blocks[0]?.inner?.map((c) => c.inner?.length)).toEqual([0, 1]);
  });

  it('render the one column left across the full width, with the style of the columns block', async () => {
    const row = columns([2, 1, 1], [column(text('Birch & Brook')), column(menu('footer')), column(menu('social'), block('core/language-switcher'))], {
      className: 'site-links',
      anchor: 'links',
    });
    const { blocks, html } = await render([block('core/section', { className: 'site-footer' }, [row])]);
    const group = blocks[0]?.inner?.[0];
    expect(group).toMatchObject({ id: row.id, type: 'core/group', attrs: { className: 'site-links', anchor: 'links' } });
    expect(group?.inner?.map((b) => b.type)).toEqual(['core/column']);
    expect(html).toContain(
      '<div class="fo-group site-links" id="links" style="--fo-gap:var(--fo-space-m)"><div class="fo-column"><p class="fo-paragraph">Birch &amp; Brook</p></div></div>',
    );
    expect(html).not.toContain('fo-columns');
  });

  it('leave out a row whose columns all render nothing, and keep the rest of the part as it is', async () => {
    const part = [columns([1, 1], [column(menu('footer')), column(menu('social'))]), text('© Birch & Brook')];
    const { blocks, html } = await render(part);
    expect(blocks.map((b) => b.type)).toEqual(['core/paragraph']);
    expect(html).toBe('<p class="fo-paragraph">© Birch &amp; Brook</p>');
    const full = [columns([1, 1], [column(text('A')), column(text('B'))])];
    expect((await render(full)).blocks).toEqual(full);
  });

  it('collect no assets or head items while they check a column', async () => {
    const ctx = siteCtx();
    await dropEmptyColumns([columns([1, 1], [column(menu('footer')), column(text('A'))])], ctx, {});
    expect([ctx.assets.size, ctx.scriptHashes.size, ctx.head.length, ctx.depth]).toEqual([0, 0, 0, 0]);
  });
});
