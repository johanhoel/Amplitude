// checkBlockDef (PLAN 4.4).
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { BlockRegistry, checkBlockDef, withSupports, type BlockDef } from '@folio/shared/registry';
import { html } from '@folio/shared/render';
import { inlineSchema } from '@folio/shared/richtext';
import { newBlockId, type Block } from '@folio/shared/schema';

function sound(extra: Partial<BlockDef> = {}): BlockDef {
  return {
    type: 'core/paragraph',
    title: 'blocks.paragraph.title',
    category: 'text',
    icon: 'pilcrow',
    keywords: ['text'],
    version: 1,
    attrs: withSupports(z.strictObject({ text: inlineSchema(), dropCap: z.boolean() }), { color: true, textAlign: true }),
    defaults: () => ({ text: [], dropCap: false }),
    supports: { color: true, textAlign: true },
    richText: { text: { kind: 'inline', marks: ['bold', 'link'], placeholder: 'blocks.paragraph.placeholder' } },
    translatable: ['text'],
    render: () => html`<p></p>`,
    ...extra,
  };
}

const codes = (def: BlockDef, registry?: BlockRegistry): string[] => checkBlockDef(def, registry).map((i) => i.code);

describe('checkBlockDef', () => {
  it('passes a sound definition', () => {
    expect(checkBlockDef(sound())).toEqual([]);
  });

  it('checks the type, category, icon and fields', () => {
    expect(codes(sound({ type: 'Paragraph' }))).toContain('invalid_type');
    expect(codes(sound({ category: 'nope' as BlockDef['category'] }))).toContain('invalid_category');
    expect(codes(sound({ icon: 'not-an-icon' as BlockDef['icon'] }))).toContain('invalid_icon');
    expect(codes(sound({ title: '' }))).toContain('invalid_field');
    expect(codes(sound({ keywords: [1] as unknown as string[] }))).toContain('invalid_field');
    expect(codes(sound({ attrs: {} as BlockDef['attrs'] }))).toContain('invalid_field');
  });

  it('wants a complete migration chain', () => {
    const migrate = (a: unknown): unknown => a;
    expect(codes(sound({ version: 0 }))).toContain('invalid_version');
    expect(codes(sound({ version: 3, migrations: [{ from: 1, migrate }] }))).toEqual(['migration_missing']);
    expect(codes(sound({ version: 2, migrations: [{ from: 1, migrate }, { from: 1, migrate }] }))).toEqual(['migration_invalid']);
    expect(codes(sound({ version: 2, migrations: [{ from: 1, migrate }, { from: 2, migrate }] }))).toEqual(['migration_invalid']);
    expect(codes(sound({ version: 3, migrations: [{ from: 1, migrate }, { from: 2, migrate }] }))).toEqual([]);
  });

  it('wants fresh JSON defaults the strict schema accepts', () => {
    const shared = { text: [], dropCap: false };
    expect(codes(sound({ defaults: () => shared }))).toEqual(['defaults_not_json']);
    expect(codes(sound({ defaults: () => ({ text: [], dropCap: undefined }) }))).toContain('defaults_not_json');
    expect(codes(sound({ defaults: () => ({ text: [], dropCap: false, when: new Date(0) }) }))).toContain('defaults_not_json');
    expect(
      codes(
        sound({
          defaults: () => {
            throw new Error('x');
          },
        }),
      ),
    ).toEqual(['defaults_failed']);
    expect(codes(sound({ defaults: () => ({ text: 'x', dropCap: false }) }))).toEqual(['defaults_invalid']);
    expect(codes(sound({ attrs: z.object({ text: inlineSchema(), dropCap: z.boolean() }) }))).toEqual(['attrs_not_strict']);
  });

  it('refuses style attributes the block does not support', () => {
    const attrs = withSupports(z.strictObject({ text: inlineSchema(), dropCap: z.boolean() }), { color: true, width: true });
    expect(codes(sound({ attrs, defaults: () => ({ text: [], dropCap: false, width: 'full' }) }))).toEqual([
      'supports_mismatch',
      'supports_mismatch',
      'style_attr_unsupported',
    ]);
    expect(codes(sound({ attrs, supports: { color: true, width: true }, defaults: () => ({ text: [], dropCap: false, width: 'full' }) }))).toEqual(
      [],
    );
    // An attribute of the block's own may take a style attribute's name when the schema refuses the style values
    // (4.3): core/site-logo's `width` is a number of pixels.
    const pixels = z.strictObject({ text: inlineSchema(), dropCap: z.boolean(), width: z.number().int().min(32).max(400) });
    const ownWidth = withSupports(pixels, { color: true, textAlign: true });
    expect(codes(sound({ attrs: ownWidth, defaults: () => ({ text: [], dropCap: false, width: 120 }) }))).toEqual([]);
    const lookAlike = withSupports(z.strictObject({ text: inlineSchema(), dropCap: z.boolean(), width: z.enum(['wide', 'narrow']) }), {
      color: true,
      textAlign: true,
    });
    expect(codes(sound({ attrs: lookAlike, defaults: () => ({ text: [], dropCap: false, width: 'narrow' }) }))).toEqual([
      'supports_mismatch',
      'style_attr_unsupported',
    ]);
    expect(codes(sound({ supports: { color: true, colour: true } as BlockDef['supports'] }))).toContain('supports_invalid');
    expect(codes(sound({ supports: { color: true, textAlign: true, anchor: true } }))).toEqual(['supports_mismatch']);
    expect(codes(sound({ supports: { color: true } }))).toEqual(['supports_mismatch']);
  });

  it('wants translatable paths and rich text fields that name attributes', () => {
    expect(codes(sound({ translatable: ['body'] }))).toEqual(['translatable_invalid']);
    expect(codes(sound({ translatable: ['text..x'] }))).toEqual(['translatable_invalid']);
    expect(codes(sound({ translatable: ['text.*', 'text.0'] }))).toEqual([]);
    expect(codes(sound({ richText: { body: { kind: 'inline', placeholder: 'x' } } }))).toEqual(['richtext_invalid']);
    expect(codes(sound({ richText: { text: { kind: 'html' as 'inline', placeholder: 'x' } } }))).toEqual(['richtext_invalid']);
    expect(codes(sound({ richText: { text: { kind: 'inline', marks: ['blink' as 'bold'], placeholder: 'x' } } }))).toEqual([
      'richtext_invalid',
    ]);
  });

  it('checks the container rules and defaultInner against the registry', () => {
    const column = sound({
      type: 'core/column',
      attrs: z.strictObject({}),
      defaults: () => ({}),
      richText: {},
      translatable: [],
      supports: {},
      allowedParents: ['core/columns'],
      container: { orientation: 'vertical' },
    });
    const columns = (defaultInner: () => Block[], extra: Partial<NonNullable<BlockDef['container']>> = {}): BlockDef =>
      sound({
        type: 'core/columns',
        attrs: z.strictObject({}),
        defaults: () => ({}),
        richText: {},
        translatable: [],
        supports: {},
        container: { orientation: 'horizontal', allowedChildren: ['core/column'], defaultInner, ...extra },
      });
    const r = new BlockRegistry();
    r.register(column);
    r.register(sound());
    const two = (): Block[] => [
      { id: newBlockId(), type: 'core/column', attrs: {}, inner: [] },
      { id: newBlockId(), type: 'core/column', attrs: {}, inner: [] },
    ];
    expect(codes(columns(two), r)).toEqual([]);
    expect(codes(columns(two, { minChildren: 3 }), r)).toEqual(['default_inner_invalid']);
    expect(codes(columns(two, { minChildren: 3, maxChildren: 2 }), r)).toEqual(['container_invalid', 'default_inner_invalid']);
    const fixed = [{ id: 'b_aaaaaaaaa1', type: 'core/column', attrs: {} }];
    expect(codes(columns(() => structuredClone(fixed)), r)).toEqual(['default_inner_invalid']);
    expect(codes(columns(() => [{ id: newBlockId(), type: 'core/paragraph', attrs: { text: [], dropCap: false } }]), r)).toEqual([
      'default_inner_invalid',
    ]);
    expect(codes(columns(() => [{ id: newBlockId(), type: 'core/column', attrs: { x: 1 } }]), r)).toEqual(['default_inner_invalid']);
    expect(codes(columns(() => [{ id: newBlockId(), type: 'core/missing', attrs: {} }]), r)).toEqual(['default_inner_invalid']);
    expect(codes(columns(() => [{ id: 'nope', type: 'core/column', attrs: {} }]))).toEqual(['default_inner_invalid']);
    expect(codes(sound({ container: { orientation: 'diagonal' as 'vertical', deniedChildren: ['Bad'] } }))).toEqual([
      'container_invalid',
      'container_invalid',
    ]);
    expect(codes(sound({ allowedParents: ['root', 'bad type'] }))).toEqual(['parents_invalid']);
    expect(codes(sound({ transforms: [{ to: 'x', convert: () => [] }] }))).toEqual(['transform_invalid']);
  });
});
