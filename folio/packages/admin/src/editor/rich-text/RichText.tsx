// The RichText of the edit module contract (PLAN 12.4, 12.5). A field renders through StaticInline until it is
// clicked (or Enter is pressed on its block); then the one live TipTap editor of the canvas mounts on the same
// element, with the caret where the click was. Typing goes to the store through updateAttrs with coalescing;
// a change from outside (undo, the toolbar) goes back into the live editor with the caret kept at its offset.
import type { BlockDef } from '@folio/shared/registry';
import type { MarkType, RichTextKind } from '@folio/shared/richtext';
import type { Transaction } from '@tiptap/pm/state';
import { ReplaceStep } from '@tiptap/pm/transform';
import { Editor as TiptapEditor, type Extensions } from '@tiptap/react';
import {
  createElement,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type Ref,
} from 'react';
import { useT } from '../../app/i18n';
import type { RichTextProps, ShellProps } from '../api';
import { BlockContext, EditContextContext } from '../canvas/BlockShell';
import { hasFeature } from '../features';
import { isTextBlock, mainTextAttr } from '../store/actions';
import { useEditor } from '../store/context';
import type { Editor } from '../store/editor';
import { useBlock, useIsSelected, useUiState } from '../store/selectors';
import { fieldValue } from '../store/text';
import type { CaretTarget } from '../store/ui-store';
import { fieldExtensions } from './extensions';
import { inputRuleOnText, pasteIntoField } from './field-commands';
import { docToValue, fieldInfo, patchFor, richTextTag, sameValue, valueAt, valueToDoc } from './fields';
import { blockShortcutInText, FolioKeymap, type FieldContext } from './keymap';
import { LinkPopover } from './link-popover';
import { closeLinkPopover, liveStore, OWN_UNDO_STEP, useLive } from './live';
import { placeAt, posAtOffset, posAtPlace, totalOffset } from './positions';
import styles from './RichText.module.css';
import { chooseSlashItem, createSlashStore, SlashCommand } from './slash';
import { SlashMenu } from './SlashMenu';
import { StaticInline } from './StaticInline';
import { loadTokens } from './token-node';

// i18n-keys: editor.rich_text.placeholder
const DEFAULT_PLACEHOLDER = 'editor.rich_text.placeholder';

function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

/**
 * Typing and deleting text: these join the field's open undo step for a second (12.11). A mark change (Ctrl+B, a
 * link), a paste, a cut, a drop or content a command inserted is an undo step of its own, so one Ctrl+Z takes back
 * only that and leaves the typing before it.
 */
function isTyping(tr: Transaction): boolean {
  if (tr.getMeta('uiEvent') !== undefined || tr.getMeta(OWN_UNDO_STEP) === true) return false;
  return tr.steps.every((step) => step instanceof ReplaceStep);
}

/**
 * ProseMirror takes a caret move to the start of the document within 200 ms of a focus event for the browser
 * resetting the selection, and puts the old selection back. Here every Enter, merge and arrow across blocks
 * focuses a new editor with the caret already placed, so that guard would swallow a quick Left or Home that
 * goes to the start. The timestamp is ProseMirror's own (view.input.lastFocus); when it is missing nothing
 * changes.
 */
function forgetFocusTime(tt: TiptapEditor): void {
  const input = (tt.view as unknown as { input?: { lastFocus?: unknown } }).input;
  if (input !== undefined && typeof input.lastFocus === 'number') input.lastFocus = 0;
}

/** Puts the caret of a live editor where a caret request asks, and focuses it. */
export function placeCaret(tt: TiptapEditor, target: CaretTarget): void {
  const { doc } = tt.state;
  const total = totalOffset(doc);
  let pos: number;
  if (target === 'start') pos = posAtOffset(doc, 0);
  else if (target === 'end') pos = posAtOffset(doc, total, 'after');
  else if ('offset' in target) pos = posAtOffset(doc, target.offset);
  else if ('fromEnd' in target) pos = posAtOffset(doc, total - target.fromEnd, 'after');
  else {
    const fallback = 'edge' in target && target.edge === 'bottom' ? total : 'edge' in target ? 0 : total;
    let found: number | null = null;
    try {
      const rect = tt.view.dom.getBoundingClientRect();
      const inset = Math.min(8, rect.height / 2);
      const top = 'y' in target ? target.y : target.edge === 'top' ? rect.top + inset : rect.bottom - inset;
      found = tt.view.posAtCoords({ left: target.x, top })?.pos ?? null;
    } catch {
      found = null;
    }
    pos = found ?? posAtOffset(doc, fallback, fallback === 0 ? 'before' : 'after');
  }
  tt.commands.setTextSelection(pos);
  tt.view.focus();
  forgetFocusTime(tt);
  tt.commands.scrollIntoView();
}

/** The element props of a field: the shell's when the field is the block's root, else only its classes. */
function elementProps(rootProps: ShellProps | undefined, className: string | undefined, extra: string) {
  if (rootProps === undefined) return { className: cx(className, extra) || undefined };
  const { className: shellClass, ...rest } = rootProps;
  return { ...rest, className: cx(shellClass, className, extra) };
}

/** The RichText every edit module gets. It reads its block from BlockContext. */
export function BlockRichText(props: RichTextProps): JSX.Element {
  const blockCtx = useContext(BlockContext);
  if (blockCtx === null) throw new Error('RichText is rendered outside a block of the canvas');
  return <Field {...props} id={blockCtx.id} />;
}

function Field({ id, attr, tag, className, placeholder, rootProps }: RichTextProps & { id: string }) {
  const editor = useEditor();
  const t = useT();
  const block = useBlock(id);
  const editing = useUiState((s) => s.editingText !== null && s.editingText.id === id && s.editingText.attr === attr);
  const isSelected = useIsSelected(id);
  const def = editor.registry.get(block?.type ?? '');
  const value = block === undefined ? undefined : valueAt(block.attrs, attr);
  const info = fieldInfo(def, attr, value);
  const element = richTextTag(tag, info.kind);
  const placeholderText = t(placeholder ?? (info.placeholder || DEFAULT_PLACEHOLDER));
  const main = mainTextAttr(def) === attr;
  const list = info.kind === 'list' ? fieldValue('list', value) : null;
  const start = list?.type === 'orderedList' && list.attrs?.start !== undefined ? list.attrs.start : undefined;

  // Tells the block shell that this field is on the canvas, so a caret request for it is not redirected.
  useLayoutEffect(() => {
    const key = `${id}:${attr}`;
    editor.fields.set(key, (editor.fields.get(key) ?? 0) + 1);
    return () => {
      const left = (editor.fields.get(key) ?? 1) - 1;
      if (left > 0) editor.fields.set(key, left);
      else editor.fields.delete(key);
    };
  }, [editor, id, attr]);

  if (editing && block !== undefined) {
    return (
      <LiveField
        // A list that changes between <ul> and <ol> needs a new element and a new editor.
        key={element}
        editor={editor}
        id={id}
        attr={attr}
        def={def}
        tag={element}
        className={className}
        rootProps={rootProps}
        value={value}
        kind={info.kind}
        marks={info.marks}
        placeholder={placeholderText}
        label={main ? t('editor.rich_text.label', { block: t(def?.title ?? block.type) }) : placeholderText}
        merges={main && isTextBlock(def)}
        start={start}
      />
    );
  }
  return (
    <StaticInline
      tag={element}
      kind={info.kind}
      value={value}
      placeholder={isSelected ? placeholderText : null}
      start={start}
      {...elementProps(rootProps, className, cx(styles.static, main && isTextBlock(def) && styles.mainText))}
      onActivate={(point) => editor.ui.getState().startTextEditing(id, attr, point)}
    />
  );
}

interface LiveFieldProps {
  editor: Editor;
  id: string;
  attr: string;
  def: BlockDef | undefined;
  tag: string;
  className: string | undefined;
  rootProps: ShellProps | undefined;
  value: unknown;
  kind: RichTextKind;
  marks: readonly MarkType[];
  placeholder: string;
  label: string;
  merges: boolean;
  start: number | undefined;
}

function LiveField(props: LiveFieldProps) {
  const { editor, id, attr, def, tag, className, rootProps, value, kind, marks, placeholder, label, merges, start } = props;
  const t = useT();
  const lang = useContext(EditContextContext)?.lang ?? 'en';
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [slash] = useState(createSlashStore);
  const tiptap = useLive((s) => (s.id === id && s.attr === attr ? s.tiptap : null));
  const linkOpen = useLive((s) => s.linkOpen && s.id === id && s.attr === attr);
  const caret = useUiState((s) => (s.caret !== null && s.caret.id === id && s.caret.attr === attr ? s.caret : null));

  // What the handlers read when they run; written after each render.
  const ctx = useMemo<FieldContext>(() => ({ editor, id, attr, kind, merges }), [editor, id, attr, kind, merges]);
  const ctxRef = useRef(ctx);
  const valueRef = useRef(value);
  /** The last value this editor wrote to the store, so its own change is not written back into it. */
  const emitted = useRef<unknown>(undefined);
  useLayoutEffect(() => {
    ctxRef.current = ctx;
  }, [ctx]);

  const shellRef = rootProps?.ref;
  const ref = useCallback(
    (node: HTMLElement | null) => {
      shellRef?.(node);
      setEl(node);
    },
    [shellRef],
  );

  const slashEnabled = def?.type === 'core/paragraph' && attr === 'text' && kind === 'inline';
  const marksKey = marks.join(',');

  useLayoutEffect(() => {
    if (el === null) return;
    const live = liveStore(editor);
    const fieldMarks = marksKey === '' ? [] : (marksKey.split(',') as MarkType[]);
    const extra: Extensions = [FolioKeymap.configure({ context: () => ctxRef.current })];
    if (slashEnabled) extra.push(SlashCommand.configure({ context: () => ctxRef.current, store: slash, t }));
    const tt: TiptapEditor = new TiptapEditor({
      element: { mount: el },
      extensions: fieldExtensions({ kind, marks: fieldMarks, placeholder, extra }),
      content: valueToDoc(kind, valueRef.current),
      injectCSS: false,
      editorProps: {
        attributes: { role: 'textbox', 'aria-label': label, 'aria-multiline': kind === 'inline' ? 'false' : 'true' },
        handlePaste: (_view, event) => {
          const data = event.clipboardData;
          if (data === null) return false;
          const imageFiles = Array.from(data.files).filter((f) => f.type.startsWith('image/')).length;
          return pasteIntoField(tt, ctxRef.current, {
            html: data.getData('text/html'),
            text: data.getData('text/plain'),
            imageFiles,
          });
        },
        // Blocks move with the drag handle (12.7); text is not dragged in or out of a field.
        handleDrop: () => true,
        handleDOMEvents: {
          dragstart: (_view, event) => {
            event.preventDefault();
            return true;
          },
        },
        handleTextInput: (_view, from, to, text) => inputRuleOnText(tt, ctxRef.current, from, to, text),
        handleKeyDown: (_view, event) => blockShortcutInText(ctxRef.current, event),
      },
      onUpdate: ({ editor: e, transaction }) => {
        if (!transaction.docChanged) return;
        const c = ctxRef.current;
        const attrs = c.editor.doc.getState().byId[c.id]?.attrs;
        if (attrs === undefined) return;
        const next = docToValue(e.getJSON(), kind, fieldMarks);
        if (sameValue(next, valueAt(attrs, c.attr))) return;
        const patch = patchFor(attrs, c.attr, next);
        if (patch === null) return;
        emitted.current = next;
        c.editor.actions.updateAttrs(c.id, patch, isTyping(transaction) ? { coalesce: `text:${c.id}:${c.attr}` } : {});
      },
    });
    live.setState({ tiptap: tt, id, attr, linkOpen: false });
    if (hasFeature(editor, 'tokens')) void loadTokens();
    return () => {
      if (live.getState().tiptap === tt) live.setState({ tiptap: null, id: null, attr: null, linkOpen: false });
      tt.destroy();
    };
  }, [el, editor, id, attr, kind, marksKey, placeholder, label, slashEnabled, slash, t]);

  // A value from outside (undo, redo, the toolbar, a merge into this field) replaces the editor's content.
  useLayoutEffect(() => {
    valueRef.current = value;
    if (tiptap === null || tiptap.isDestroyed || value === emitted.current) return;
    const stored = fieldValue(kind, value);
    if (sameValue(docToValue(tiptap.getJSON(), kind, marks), stored)) return;
    const place = placeAt(tiptap.state.doc, tiptap.state.selection.from);
    const docJson = valueToDoc(kind, stored);
    tiptap.commands.setContent(docJson, { emitUpdate: false });
    if (kind === 'list') {
      // setContent replaces the content only; the list's type and start are attributes of the document.
      const tr = tiptap.state.tr
        .setDocAttribute('listType', docJson.attrs?.['listType'] ?? 'bulletList')
        .setDocAttribute('start', docJson.attrs?.['start'] ?? 1)
        .setMeta('preventUpdate', true);
      tiptap.view.dispatch(tr);
    }
    tiptap.commands.setTextSelection(posAtPlace(tiptap.state.doc, place));
  }, [value, tiptap, kind, marks]);

  // Caret requests: the click that mounted the editor, Enter, Backspace, the arrows, undo.
  useLayoutEffect(() => {
    if (caret === null || tiptap === null || tiptap.isDestroyed) return;
    placeCaret(tiptap, caret.target);
    editor.ui.getState().takeCaret(caret.seq);
  }, [caret, tiptap, editor]);

  const own = elementProps(rootProps, className, cx('ProseMirror', 'tiptap', styles.live));
  const fieldProps: Record<string, unknown> = {
    ...own,
    ref: ref as Ref<HTMLElement>,
    // The same role and name ProseMirror writes, so React and ProseMirror never fight over them.
    role: 'textbox',
    'aria-label': label,
    'aria-multiline': kind === 'inline' ? 'false' : 'true',
    'data-fo-rich-text': kind,
  };
  if (start !== undefined) fieldProps['start'] = start;

  return (
    <>
      {createElement(tag, fieldProps)}
      {slashEnabled ? <SlashMenu store={slash} field={el} onChoose={(d) => chooseSlashItem(ctxRef.current, d)} /> : null}
      {linkOpen && tiptap !== null ? <LinkPopover tiptap={tiptap} anchor={el} lang={lang} onClose={() => closeLinkPopover(editor)} /> : null}
    </>
  );
}
