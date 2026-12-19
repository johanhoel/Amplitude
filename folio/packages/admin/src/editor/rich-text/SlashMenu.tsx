// The slash menu's list (PLAN 12.4): the blocks searchBlocks found, at the caret. The keys stay in the text
// (the suggestion plugin passes them here), so the list is a listbox the editor points at with
// aria-activedescendant; a click chooses too.
import { autoUpdate, flip, offset, shift, useFloating } from '@floating-ui/react-dom';
import type { BlockDef } from '@folio/shared/registry';
import { useCallback, useEffect, useId, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from 'zustand';
import { useT } from '../../app/i18n';
import { useAnnounce } from '../../ui';
import styles from './RichText.module.css';
import type { SlashStore } from './slash';

export interface SlashMenuProps {
  store: SlashStore;
  /** The live field's element; gets aria-controls and aria-activedescendant while the menu is open. */
  field: HTMLElement | null;
  onChoose(def: BlockDef): void;
}

export function SlashMenu({ store, field, onChoose }: SlashMenuProps) {
  const t = useT();
  const announce = useAnnounce();
  const listId = useId();
  const open = useStore(store, (s) => s.open);
  const items = useStore(store, (s) => s.items);
  const active = useStore(store, (s) => s.active);
  const rect = useStore(store, (s) => s.rect);
  const { refs, floatingStyles } = useFloating({
    open,
    placement: 'bottom-start',
    strategy: 'fixed',
    whileElementsMounted: autoUpdate,
    middleware: [offset(4), flip({ padding: 8 }), shift({ padding: 8 })],
  });

  useLayoutEffect(() => {
    if (rect === null) return;
    refs.setReference({ getBoundingClientRect: () => rect });
  }, [rect, refs]);

  const optionId = (i: number) => `${listId}-${i}`;
  const setFloating = useCallback((el: HTMLElement | null) => refs.setFloating(el), [refs]);

  // The text keeps focus; these attributes tell assistive technology which option is active.
  useEffect(() => {
    if (field === null) return;
    if (open && items.length > 0) {
      field.setAttribute('aria-controls', listId);
      field.setAttribute('aria-expanded', 'true');
      field.setAttribute('aria-activedescendant', `${listId}-${active}`);
    } else {
      field.removeAttribute('aria-controls');
      field.removeAttribute('aria-expanded');
      field.removeAttribute('aria-activedescendant');
    }
  }, [field, open, items.length, active, listId]);

  useEffect(() => {
    if (open) announce(t('editor.slash.results', { count: items.length }));
  }, [open, items.length, announce, t]);

  if (!open || items.length === 0) return null;
  return createPortal(
    <ul
      ref={setFloating}
      id={listId}
      role="listbox"
      aria-label={t('editor.slash.label')}
      // Position from floating-ui: the admin CSP allows style attributes for it (14.6).
      style={floatingStyles}
      className={styles.slashMenu}
    >
      {items.map((def, i) => (
        <li
          key={def.type}
          id={optionId(i)}
          role="option"
          aria-selected={i === active}
          className={i === active ? `${styles.slashItem} ${styles.slashActive}` : styles.slashItem}
          // The caret stays in the text while the pointer chooses.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onChoose(def)}
        >
          {t(def.title)}
        </li>
      ))}
    </ul>,
    document.body,
  );
}
