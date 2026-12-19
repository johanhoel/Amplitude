// What a live field does with pastes, input rules and slash menu choices (PLAN 12.4). Each change to the block
// tree is one store transaction, so one undo brings back what was there before.
import { MARK_TYPES, toProseMirror, type Inline, type MarkType, type Paragraph } from '@folio/shared/richtext';
import type { Block, BlockType } from '@folio/shared/schema';
import type { Editor as TiptapEditor } from '@tiptap/react';
import { createBlock, insertCaretTarget } from '../store/actions';
import { getIndex } from '../store/selectors';
import { filterInlineMarks, isEmptyValue } from '../store/text';
import type { FieldContext } from './keymap';
import { embedForUrl, htmlToBlocks, singleUrl, textToInline, textToParagraphs } from './paste';
import { OWN_UNDO_STEP } from './live';
import { offsetAt, totalOffset } from './positions';

/** Thrown inside a store transaction to roll it back when an action refuses. */
class Refused extends Error {}

/** The marks the live editor's schema has. */
function schemaMarks(tt: TiptapEditor): MarkType[] {
  return MARK_TYPES.filter((m) => tt.schema.marks[m] !== undefined);
}

/** Inserts inline content at the selection, with only the marks the field allows. */
export function insertInline(tt: TiptapEditor, inline: Inline): void {
  const content = toProseMirror(filterInlineMarks(inline, schemaMarks(tt)), 'inline').content?.[0]?.content ?? [];
  if (content.length === 0) return;
  tt.chain().setMeta(OWN_UNDO_STEP, true).insertContent(content).scrollIntoView().run();
}

/** Inserts paragraphs at the selection of a paragraphs field (a quote body). */
function insertParagraphs(tt: TiptapEditor, paras: Paragraph[]): void {
  const marks = schemaMarks(tt);
  const clean = paras.map((p) => ({ ...p, content: filterInlineMarks(p.content ?? [], marks) }));
  const content = toProseMirror(clean, 'paragraphs').content ?? [];
  tt.chain().setMeta(OWN_UNDO_STEP, true).insertContent(content).scrollIntoView().run();
}

/** True when the field's block is an empty paragraph (the slash menu, input rules and embed paste replace it). */
export function isEmptyParagraph(ctx: FieldContext): boolean {
  const block = ctx.editor.doc.getState().byId[ctx.id];
  return block !== undefined && block.type === 'core/paragraph' && isEmptyValue('inline', block.attrs['text']);
}

/**
 * Puts the caret in a block's main text (or a Buttons block's first label), or selects the block when it has none.
 * A block that does not show that field yet (an image without a picture) is selected instead (BlockShell).
 */
export function focusBlock(ctx: FieldContext, id: string, where: 'start' | 'end'): void {
  const ui = ctx.editor.ui.getState();
  const target = insertCaretTarget(ctx.editor.registry, ctx.editor.doc.getState(), id);
  if (target !== null) ui.requestCaret(target.id, target.attr, where);
  else ui.selectBlocks([id], { focus: true });
}

/**
 * Replaces the field's block with new blocks, optionally followed by an empty paragraph, as one undo step.
 * Returns the new blocks' ids, or null when the store refused (it shows why).
 */
export function replaceFieldBlock(ctx: FieldContext, blocks: Block[], opts: { paragraphAfter?: boolean } = {}): string[] | null {
  const { editor } = ctx;
  try {
    return editor.transaction(() => {
      const r = editor.actions.replaceBlocks([ctx.id], blocks);
      if (!r.ok) throw new Refused();
      if (opts.paragraphAfter) {
        const s = editor.doc.getState();
        const last = r.ids[r.ids.length - 1] as string;
        const p = createBlock(editor.registry, 'core/paragraph');
        const r2 = editor.actions.insertBlocks([p], { parentId: s.parentOf[last] ?? 'root', index: getIndex(s, last) + 1 });
        if (!r2.ok) throw new Refused();
        return [...r.ids, ...r2.ids];
      }
      return r.ids;
    });
  } catch (error) {
    if (error instanceof Refused) return null;
    throw error;
  }
}

/** A new block of `type` replacing the empty paragraph (slash menu, input rules). */
export function turnInto(ctx: FieldContext, type: BlockType, attrs: Record<string, unknown> = {}, paragraphAfter = false): boolean {
  if (ctx.editor.registry.get(type) === undefined) return false;
  const ids = replaceFieldBlock(ctx, [createBlock(ctx.editor.registry, type, attrs)], { paragraphAfter });
  if (ids === null) return true;
  const target = paragraphAfter ? ids[ids.length - 1] : ids[0];
  if (target !== undefined) focusBlock(ctx, target, 'start');
  return true;
}

/** Inserts pasted blocks: in place of an empty paragraph, else after the block, splitting its text at the caret. */
function pasteBlocks(tt: TiptapEditor, ctx: FieldContext, blocks: Block[]): void {
  const { editor } = ctx;
  if (!tt.state.selection.empty) tt.commands.deleteSelection();
  if (isEmptyParagraph(ctx)) {
    const ids = replaceFieldBlock(ctx, blocks);
    const last = ids?.[ids.length - 1];
    if (last !== undefined) focusBlock(ctx, last, 'end');
    return;
  }
  const offset = offsetAt(tt.state.doc, tt.state.selection.from);
  const total = totalOffset(tt.state.doc);
  const type = editor.doc.getState().byId[ctx.id]?.type;
  const splits = ctx.kind === 'inline' && ctx.merges && (type === 'core/paragraph' || type === 'core/heading');
  try {
    const ids = editor.transaction(() => {
      const s = editor.doc.getState();
      let index = getIndex(s, ctx.id) + 1;
      if (splits && offset === 0 && total > 0) index -= 1;
      else if (splits && offset > 0 && offset < total) {
        const r = editor.actions.splitText(ctx.id, ctx.attr, offset);
        if (!r.ok) throw new Refused();
      }
      const r = editor.actions.insertBlocks(blocks, { parentId: s.parentOf[ctx.id] ?? 'root', index });
      if (!r.ok) throw new Refused();
      return r.ids;
    });
    const last = ids[ids.length - 1];
    if (last !== undefined) focusBlock(ctx, last, 'end');
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
  }
}

export interface PasteData {
  html: string;
  text: string;
  /** Files on the clipboard: only images are counted, for the notice. */
  imageFiles: number;
}

/** The live field's paste handler. Always handles the paste, so ProseMirror's own never runs. */
export function pasteIntoField(tt: TiptapEditor, ctx: FieldContext, data: PasteData): boolean {
  const { editor } = ctx;
  const ui = editor.ui.getState();
  // i18n-keys: editor.notice.images_need_upload
  const notifyImages = (count: number) => {
    if (count > 0) ui.pushNotice({ key: 'editor.notice.images_need_upload', vars: { count }, level: 'info' });
  };
  if (data.html === '' && data.text === '') {
    notifyImages(data.imageFiles);
    return true;
  }

  const url = singleUrl(data.text);
  const htmlIsJustUrl = data.html === '' || new DOMParser().parseFromString(data.html, 'text/html').body.textContent?.trim() === data.text.trim();
  if (url !== null && htmlIsJustUrl) {
    const embed = isEmptyParagraph(ctx) ? embedForUrl(url) : null;
    if (embed !== null && editor.registry.get('core/embed') !== undefined) {
      const ids = replaceFieldBlock(ctx, [createBlock(editor.registry, 'core/embed', embed)]);
      if (ids !== null) ui.selectBlocks(ids, { focus: true });
      return true;
    }
    if (tt.schema.marks['link'] !== undefined) {
      if (!tt.state.selection.empty) tt.chain().setLink({ href: url }).run();
      else insertInline(tt, [{ type: 'text', text: url, marks: [{ type: 'link', attrs: { href: url } }] }]);
      return true;
    }
    insertInline(tt, [{ type: 'text', text: url }]);
    return true;
  }

  if (data.html !== '') {
    const { blocks, images } = htmlToBlocks(data.html, editor.registry);
    notifyImages(images);
    if (blocks.length === 0) {
      if (data.text !== '' && images === 0) insertInline(tt, textToInline(data.text));
      return true;
    }
    const only = blocks.length === 1 ? blocks[0] : undefined;
    const allParagraphs = blocks.every((b) => b.type === 'core/paragraph');
    if (only?.type === 'core/paragraph') {
      insertInline(tt, (only.attrs['text'] as Inline | undefined) ?? []);
      return true;
    }
    if (allParagraphs && ctx.kind === 'paragraphs') {
      insertParagraphs(
        tt,
        blocks.map((b) => ({ type: 'paragraph', content: (b.attrs['text'] as Inline | undefined) ?? [] })),
      );
      return true;
    }
    if (only?.type === 'core/list' && ctx.kind === 'list') {
      const items = toProseMirror(only.attrs['items'] as Parameters<typeof toProseMirror>[0], 'list').content?.[0]?.content ?? [];
      tt.chain().setMeta(OWN_UNDO_STEP, true).insertContent(items).scrollIntoView().run();
      return true;
    }
    pasteBlocks(tt, ctx, blocks);
    return true;
  }

  // Plain text stays in the field.
  if (ctx.kind === 'paragraphs') insertParagraphs(tt, textToParagraphs(data.text));
  else insertInline(tt, textToInline(data.text));
  return true;
}

/** The block an input rule in an empty paragraph makes (12.4), from the paragraph's text after the keystroke. */
export interface InputRuleMatch {
  type: BlockType;
  attrs: Record<string, unknown>;
  /** A divider is followed by a new paragraph to type in. */
  paragraphAfter?: boolean;
}

export function matchInputRule(text: string): InputRuleMatch | null {
  const heading = /^(#{1,3}) $/.exec(text);
  if (heading !== null) return { type: 'core/heading', attrs: { level: (heading[1] as string).length } };
  if (text === '- ' || text === '* ') {
    return { type: 'core/list', attrs: { items: { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] } } };
  }
  if (text === '1. ' || text === '1) ') {
    return { type: 'core/list', attrs: { items: { type: 'orderedList', content: [{ type: 'listItem', content: [{ type: 'paragraph' }] }] } } };
  }
  if (text === '> ') return { type: 'core/quote', attrs: {} };
  if (text === '```') return { type: 'core/code', attrs: {} };
  if (text === '---') return { type: 'core/divider', attrs: {}, paragraphAfter: true };
  return null;
}

/**
 * ProseMirror's handleTextInput for a paragraph's text: when the paragraph's whole text with the typed
 * characters matches an input rule, the paragraph becomes that block. The characters typed before the last one
 * are already in the store, so one undo brings them back.
 */
export function inputRuleOnText(tt: TiptapEditor, ctx: FieldContext, from: number, to: number, text: string): boolean {
  if (ctx.kind !== 'inline' || ctx.attr !== 'text' || !ctx.merges) return false;
  const block = ctx.editor.doc.getState().byId[ctx.id];
  if (block?.type !== 'core/paragraph') return false;
  const { doc } = tt.state;
  const $from = doc.resolve(from);
  const before = doc.textBetween($from.start(), from, '\n', '\n');
  const after = doc.textBetween(to, $from.end(), '\n', '\n');
  if (after !== '') return false;
  const match = matchInputRule(before + text);
  if (match === null || ctx.editor.registry.get(match.type) === undefined) return false;
  return turnInto(ctx, match.type, match.attrs, match.paragraphAfter === true);
}
