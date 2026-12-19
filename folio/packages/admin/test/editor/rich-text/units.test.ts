// The pure parts of the rich text module: field paths, the list document, list Tab and Backspace, text offsets,
// static markup, input rules and the slash search.
import { MARK_TYPES, type ListJSON, type RichTextKind } from '@folio/shared/richtext';
import { Editor as TiptapEditor } from '@tiptap/react';
import { describe, expect, it } from 'vitest';
import { fieldExtensions } from '../../../src/editor/rich-text/extensions';
import { matchInputRule } from '../../../src/editor/rich-text/field-commands';
import { docToValue, fieldDef, fieldInfo, patchFor, richTextTag, valueAt, valueToDoc } from '../../../src/editor/rich-text/fields';
import { joinItem, listDepth, sinkItem } from '../../../src/editor/rich-text/list-ops';
import { offsetAt, placeAt, posAtOffset, posAtPlace, totalOffset } from '../../../src/editor/rich-text/positions';
import { searchBlocks, translatedKeywords } from '../../../src/editor/rich-text/slash';
import { staticMarkup } from '../../../src/editor/rich-text/StaticInline';
import { bid, makeEditor, para, testRegistry, text } from '../store/fixtures';

const item = (s: string, ...nested: ListJSON[]) => ({
  type: 'listItem' as const,
  content: [s === '' ? { type: 'paragraph' as const } : { type: 'paragraph' as const, content: text(s) }, ...nested] as [
    { type: 'paragraph' },
    ...ListJSON[],
  ],
});
/** A TipTap editor with a field's schema and no element. */
function createTiptap(kind: RichTextKind, value: unknown): TiptapEditor {
  return new TiptapEditor({ extensions: fieldExtensions({ kind, marks: MARK_TYPES, placeholder: '' }), content: valueToDoc(kind, value) });
}

const bullets = (...items: ReturnType<typeof item>[]): ListJSON => ({ type: 'bulletList', content: items });

describe('field paths', () => {
  const registry = testRegistry();

  it('finds a field by name or by a path pattern', () => {
    const quote = registry.get('core/quote');
    expect(fieldDef(quote, 'cite')?.kind).toBe('inline');
    const table = { ...registry.get('core/table')!, richText: { 'rows.*.*': { kind: 'inline' as const, placeholder: 'x' } } };
    expect(fieldDef(table, 'rows.1.0')?.kind).toBe('inline');
    expect(fieldDef(table, 'rows.1')).toBeUndefined();
  });

  it('reads and writes a value along a path without changing the original', () => {
    const attrs = { rows: [[text('a'), text('b')], [text('c'), []]] };
    expect(valueAt(attrs, 'rows.1.0')).toEqual(text('c'));
    expect(valueAt(attrs, 'rows.5.0')).toBeUndefined();
    const patch = patchFor(attrs, 'rows.1.1', text('d'));
    expect(patch).toEqual({ rows: [[text('a'), text('b')], [text('c'), text('d')]] });
    expect(attrs.rows[1]?.[1]).toEqual([]);
    expect(patchFor(attrs, 'rows.9.9', text('x'))).toBeNull();
    expect(patchFor(attrs, 'text', text('x'))).toEqual({ text: text('x') });
  });

  it('guesses the kind of a field the definition does not declare, and allows every mark', () => {
    const info = fieldInfo(undefined, 'items', bullets(item('a')));
    expect(info.kind).toBe('list');
    expect(info.marks).toContain('link');
    expect(fieldInfo(registry.get('core/button'), 'label', []).marks).toEqual(['bold', 'italic']);
  });

  it('keeps the field element to known tags, and lists to ul or ol', () => {
    expect(richTextTag('h3', 'inline')).toBe('h3');
    expect(richTextTag('script', 'inline')).toBe('div');
    expect(richTextTag('p', 'list')).toBe('ul');
    expect(richTextTag('ol', 'list')).toBe('ol');
  });
});

describe('the list document', () => {
  it('is the list itself, with its type and start as document attributes', () => {
    const list: ListJSON = { type: 'orderedList', attrs: { start: 3 }, content: [item('one', bullets(item('nested')))] };
    const doc = valueToDoc('list', list);
    expect(doc.attrs).toEqual({ listType: 'orderedList', start: 3 });
    expect(doc.content?.[0]?.type).toBe('listItem');
    expect(docToValue(doc, 'list', ['bold'])).toEqual(list);
  });

  it('round-trips inline and paragraphs fields', () => {
    const inline = [...text('a'), { type: 'hardBreak' as const }, ...text('b', ['bold'])];
    expect(docToValue(valueToDoc('inline', inline), 'inline', ['bold'])).toEqual(inline);
    const paras = [{ type: 'paragraph' as const, content: text('x') }, { type: 'paragraph' as const }];
    expect(docToValue(valueToDoc('paragraphs', paras), 'paragraphs', [])).toEqual(paras);
  });
});

describe('list Tab and Backspace on top-level items', () => {
  it('sinks an item under the one before, into its nested list when it has one', () => {
    expect(sinkItem(bullets(item('a'), item('b')), 1)).toEqual(bullets(item('a', bullets(item('b')))));
    expect(sinkItem(bullets(item('a', bullets(item('x'))), item('b')), 1)).toEqual(bullets(item('a', bullets(item('x'), item('b')))));
    expect(sinkItem(bullets(item('a')), 0)).toBeNull();
  });

  it('refuses to nest deeper than four levels', () => {
    const deep = bullets(item('a'), item('b', bullets(item('c', bullets(item('d', bullets(item('e'))))))));
    expect(listDepth(deep)).toBe(4);
    expect(sinkItem(deep, 1)).toBeNull();
  });

  it('joins an item to the last line before it and keeps its children at their level', () => {
    const list = bullets(item('a', bullets(item('b'))), item('c', bullets(item('d'))));
    expect(joinItem(list, 1)).toEqual(bullets(item('a', bullets(item('bc'), item('d')))));
    expect(joinItem(bullets(item('a'), item('b')), 1)).toEqual(bullets(item('ab')));
  });
});

describe('text offsets', () => {
  it('count characters across the text blocks of a field', () => {
    const tt = createTiptap('list', bullets(item('ab', bullets(item('cd'))), item('e')));
    const doc = tt.state.doc;
    expect(totalOffset(doc)).toBe(5);
    for (let offset = 0; offset <= 5; offset++) expect(offsetAt(doc, posAtOffset(doc, offset))).toBe(offset);
    expect(posAtOffset(doc, 99)).toBe(posAtOffset(doc, 5));
    tt.destroy();
  });

  it('put an offset between text blocks in the first or the last of them', () => {
    const tt = createTiptap('list', bullets(item('ab'), item(''), item('cd')));
    const doc = tt.state.doc;
    expect(placeAt(doc, posAtOffset(doc, 2))).toEqual({ index: 0, offset: 2 });
    expect(placeAt(doc, posAtOffset(doc, 2, 'after'))).toEqual({ index: 2, offset: 0 });
    expect(placeAt(doc, posAtPlace(doc, { index: 1, offset: 9 }))).toEqual({ index: 1, offset: 0 });
    expect(posAtPlace(doc, { index: 7, offset: 0 })).toBe(posAtOffset(doc, 2, 'after'));
    tt.destroy();
  });
});

describe('links', () => {
  it('end where they end: text typed right after a link is plain text, and the link keeps its options', () => {
    const linked = [{ type: 'text' as const, text: 'Docs', marks: [{ type: 'link' as const, attrs: { href: 'https://example.com/docs' } }] }];
    const tt = createTiptap('inline', linked);
    expect(tt.schema.marks['link']?.spec.inclusive).toBe(false);
    expect(tt.extensionManager.extensions.find((e) => e.name === 'link')?.options).toMatchObject({ autolink: true, openOnClick: false });
    const end = tt.state.doc.content.size - 1;
    tt.view.dispatch(tt.state.tr.insertText(' and more', end, end));
    expect(docToValue(tt.getJSON(), 'inline', MARK_TYPES)).toEqual([...linked, { type: 'text', text: ' and more' }]);
    tt.destroy();
  });
});

describe('static markup', () => {
  it('uses the server renderers, with list items only (the field is the list element)', () => {
    expect(staticMarkup('inline', text('a < b', ['bold']), null)).toBe('<strong>a &lt; b</strong>');
    expect(staticMarkup('list', bullets(item('one'), item('two')), null)).toBe('<li>one</li><li>two</li>');
    expect(staticMarkup('paragraphs', [{ type: 'paragraph', content: text('x') }], null)).toBe('<p>x</p>');
  });

  it('puts the placeholder on the empty item or paragraph, escaped', () => {
    expect(staticMarkup('list', bullets(item('')), 'Say "hi"')).toBe('<li data-fo-placeholder="Say &quot;hi&quot;"></li>');
    expect(staticMarkup('paragraphs', [{ type: 'paragraph' }], 'Quote')).toBe('<p data-fo-placeholder="Quote"></p>');
    expect(staticMarkup('inline', [], 'Type')).toBe('');
  });

  it('shows token labels', () => {
    expect(staticMarkup('inline', [{ type: 'token', attrs: { name: 'core/year' } }], null, { token: () => '2026' })).toBe('2026');
  });
});

describe('input rules', () => {
  it('match the whole text of the paragraph', () => {
    expect(matchInputRule('# ')).toEqual({ type: 'core/heading', attrs: { level: 1 } });
    expect(matchInputRule('### ')?.attrs).toEqual({ level: 3 });
    expect(matchInputRule('#### ')).toBeNull();
    expect((matchInputRule('- ')?.attrs['items'] as ListJSON).type).toBe('bulletList');
    expect((matchInputRule('* ')?.attrs['items'] as ListJSON).type).toBe('bulletList');
    expect((matchInputRule('1. ')?.attrs['items'] as ListJSON).type).toBe('orderedList');
    expect(matchInputRule('> ')?.type).toBe('core/quote');
    expect(matchInputRule('```')?.type).toBe('core/code');
    expect(matchInputRule('---')).toEqual({ type: 'core/divider', attrs: {}, paragraphAfter: true });
    expect(matchInputRule('a# ')).toBeNull();
  });
});

describe('slash search', () => {
  const t = (key: string) =>
    ({ 'blocks.heading.title': 'Heading', 'blocks.list.title': 'List', 'blocks.quote.title': 'Quote', 'blocks.heading.title.keywords': 'rubrik, otsikko' })[
      key
    ] ?? key;

  it('finds blocks by title, keyword, translated keyword and type name, best first', () => {
    const { editor } = makeEditor([para(bid('p1'))]);
    const id = bid('p1');
    expect(searchBlocks(editor, t, id, 'head')[0]?.type).toBe('core/heading');
    expect(searchBlocks(editor, t, id, 'subtitle')[0]?.type).toBe('core/heading');
    expect(searchBlocks(editor, t, id, 'otsik')[0]?.type).toBe('core/heading');
    expect(searchBlocks(editor, t, id, 'numbered')[0]?.type).toBe('core/list');
    expect(searchBlocks(editor, t, id, 'zzz')).toEqual([]);
  });

  it('leaves out the paragraph itself, blocks hidden from the inserter and blocks the parent refuses', () => {
    const { editor } = makeEditor([para(bid('p1'))]);
    const types = searchBlocks(editor, t, bid('p1'), '', 50).map((d) => d.type);
    expect(types).not.toContain('core/paragraph');
    expect(types).not.toContain('core/column');
    expect(types).not.toContain('core/button');
    expect(types).toContain('core/heading');
  });

  it('reads translated keywords from the catalog, if any', () => {
    expect(translatedKeywords(t, 'blocks.heading.title')).toEqual(['rubrik', 'otsikko']);
    expect(translatedKeywords(t, 'blocks.list.title')).toEqual([]);
  });
});
