// The title above the canvas (PLAN 12.9). Typing is one undo step per burst, as in the blocks (12.3). Enter
// goes on to the first block's text: into the first paragraph or heading, or into a new paragraph at the top
// when the document starts with something else.
import { languageDir } from '@folio/shared/lang';
import { useEffect, useRef, type KeyboardEvent } from 'react';
import { useT } from '../../app/i18n';
import { createBlock, mainTextAttr } from '../store/actions';
import { useEditor } from '../store/context';
import type { Editor } from '../store/editor';
import { useDocState } from '../store/selectors';
import styles from './Document.module.css';
import { fieldError } from './fields';

export const TITLE_ID = 'fo-editor-title';

/** Moves the caret from the title to the start of the document's first text. */
export function enterDocument(editor: Editor): void {
  const s = editor.doc.getState();
  const first = s.children['root']?.[0];
  const block = first === undefined ? undefined : s.byId[first];
  const attr = block === undefined ? null : mainTextAttr(editor.registry.get(block.type));
  const ui = editor.ui.getState();
  if (first !== undefined && block !== undefined && attr !== null && (block.type === 'core/paragraph' || block.type === 'core/heading')) {
    ui.startTextEditing(first, attr, 'start');
    return;
  }
  const paragraph = createBlock(editor.registry, 'core/paragraph');
  const result = editor.actions.insertBlocks([paragraph], { parentId: 'root', index: 0 });
  if (result.ok) ui.startTextEditing(paragraph.id, 'text', 'start');
}

export function TitleField() {
  const editor = useEditor();
  const t = useT();
  const title = useDocState((s) => s.fields.title);
  const lang = useDocState((s) => s.lang);
  const errors = useDocState((s) => s.serverErrors);
  const error = fieldError(errors, 'title');
  const ref = useRef<HTMLTextAreaElement>(null);

  // A new post starts in the title, so typing can begin at once.
  useEffect(() => {
    const s = editor.doc.getState();
    if (s.fields.title === '' && (s.children['root']?.length ?? 0) === 0) ref.current?.focus();
  }, [editor]);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // The title's changes are in the editor's history, so Ctrl+Z here undoes them there, not in the textarea.
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === 'z' || key === 'y')) {
      event.preventDefault();
      if (key === 'y' || event.shiftKey) editor.redo();
      else editor.undo();
      return;
    }
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    enterDocument(editor);
  };

  return (
    <div className={styles.title}>
      <label htmlFor={TITLE_ID} className="fo-visually-hidden">
        {t('editor.title.label')}
      </label>
      <textarea
        ref={ref}
        id={TITLE_ID}
        className={styles.titleInput}
        rows={1}
        lang={lang}
        dir={languageDir(lang)}
        value={title}
        placeholder={t('editor.title.placeholder')}
        spellCheck
        aria-invalid={error !== null || undefined}
        aria-describedby={error !== null ? `${TITLE_ID}-error` : undefined}
        onKeyDown={onKeyDown}
        // The title is one line on the server (line breaks become spaces), so they never go in here.
        onChange={(event) => editor.actions.setFields({ title: event.target.value.replace(/[\r\n]+/g, ' ') }, { coalesce: 'field:title' })}
      />
      {error !== null ? (
        <p id={`${TITLE_ID}-error`} className={styles.titleError}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
