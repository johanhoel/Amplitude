// The slash menu (PLAN 12.4): `/` at the start of an empty paragraph opens a block search over the titles and
// translated keywords of the blocks that may go where the paragraph is; Enter replaces the paragraph.
import type { Translate } from '@folio/shared/i18n';
import type { BlockDef } from '@folio/shared/registry';
import { Extension, type Editor as TiptapEditor } from '@tiptap/react';
import { PluginKey } from '@tiptap/pm/state';
import { Suggestion, type SuggestionKeyDownProps, type SuggestionProps } from '@tiptap/suggestion';
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Editor } from '../store/editor';
import { getDepth } from '../store/selectors';
import { turnInto } from './field-commands';
import type { FieldContext } from './keymap';

/** At most this many blocks are listed. */
export const SLASH_LIMIT = 10;

function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();
}

/** The translated keywords of a block: the comma-separated '<title>.keywords' entry of the admin catalog. */
export function translatedKeywords(t: Translate, titleKey: string): string[] {
  const key = `${titleKey}.keywords`;
  const value = t(key);
  if (value === key || value === '') return [];
  return value
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
}

/**
 * The blocks the slash menu offers in place of block `id`: in the inserter, allowed in its parent at its depth,
 * matching the query by translated title, English or translated keyword, or type name; best matches first.
 */
export function searchBlocks(editor: Editor, t: Translate, id: string, query: string, limit = SLASH_LIMIT): BlockDef[] {
  const s = editor.doc.getState();
  const parentId = s.parentOf[id] ?? 'root';
  const parentType = parentId === 'root' ? 'root' : (s.byId[parentId]?.type ?? 'root');
  const depth = getDepth(s, id);
  const candidates = editor.registry
    .all()
    .filter((d) => d.inserter !== false && d.type !== 'core/paragraph' && editor.registry.canInsert(parentType, d.type, depth));
  const q = fold(query.trim());
  if (q === '') return candidates.slice(0, limit);
  const scored = candidates
    .map((d, order) => {
      const title = fold(t(d.title));
      const words = [...d.keywords, ...translatedKeywords(t, d.title)].map(fold);
      const name = fold(d.type.slice(d.type.indexOf('/') + 1));
      let score = 0;
      if (title.startsWith(q)) score = 5;
      else if (title.split(/\s+/).some((w) => w.startsWith(q))) score = 4;
      else if (words.some((w) => w.startsWith(q))) score = 3;
      else if (name.startsWith(q)) score = 2;
      else if (title.includes(q) || words.some((w) => w.includes(q))) score = 1;
      return { d, score, order };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.order - b.order);
  return scored.slice(0, limit).map((x) => x.d);
}

export interface SlashState {
  open: boolean;
  items: BlockDef[];
  active: number;
  /** The caret's rectangle, for positioning the menu. */
  rect: DOMRect | null;
}

export type SlashStore = StoreApi<SlashState>;

export function createSlashStore(): SlashStore {
  return createStore<SlashState>()(() => ({ open: false, items: [], active: 0, rect: null }));
}

export interface SlashOptions {
  context: (() => FieldContext | null) | null;
  store: SlashStore | null;
  t: Translate | null;
}

export const slashPluginKey = new PluginKey('folioSlash');

/** Replaces the paragraph with the chosen block. */
export function chooseSlashItem(ctx: FieldContext, def: BlockDef): void {
  turnInto(ctx, def.type);
}

export const SlashCommand = Extension.create<SlashOptions>({
  name: 'folioSlash',
  // Ahead of the keymap, so Enter and the arrows go to the open menu.
  priority: 1100,

  addOptions() {
    return { context: null, store: null, t: null };
  },

  addProseMirrorPlugins() {
    const { context, store, t } = this.options;
    if (context === null || store === null || t === null) return [];
    const setFrom = (props: SuggestionProps<BlockDef>) =>
      store.setState({ open: props.items.length > 0, items: props.items, active: 0, rect: props.clientRect?.() ?? null });
    return [
      Suggestion<BlockDef, BlockDef>({
        editor: this.editor,
        pluginKey: slashPluginKey,
        char: '/',
        startOfLine: true,
        allowSpaces: false,
        // Only while the paragraph holds nothing but the slash and the query.
        allow: ({ state, range }) => {
          const ctx = context();
          if (ctx === null) return false;
          const $from = state.doc.resolve(range.from);
          return range.from === $from.start() && range.to === $from.end() && $from.parent.textContent.startsWith('/');
        },
        items: ({ query }) => {
          const ctx = context();
          return ctx === null ? [] : searchBlocks(ctx.editor, t, ctx.id, query);
        },
        command: ({ props }) => {
          const ctx = context();
          if (ctx !== null) chooseSlashItem(ctx, props);
        },
        render: () => ({
          onStart: setFrom,
          onUpdate: setFrom,
          onExit: () => store.setState({ open: false, items: [], active: 0, rect: null }),
          onKeyDown: ({ event }: SuggestionKeyDownProps) => {
            const st = store.getState();
            if (!st.open || st.items.length === 0) return false;
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              const step = event.key === 'ArrowDown' ? 1 : -1;
              store.setState({ active: (st.active + step + st.items.length) % st.items.length });
              return true;
            }
            if (event.key === 'Enter' || event.key === 'Tab') {
              const ctx = context();
              const item = st.items[st.active];
              if (ctx !== null && item !== undefined) {
                store.setState({ open: false });
                chooseSlashItem(ctx, item);
              }
              return true;
            }
            if (event.key === 'Escape') {
              store.setState({ open: false });
              return true;
            }
            return false;
          },
        }),
      }),
    ];
  },
});

/** Closes the menu from outside (a click on an item). */
export function closeSlash(tt: TiptapEditor): void {
  tt.view.dispatch(tt.state.tr.setMeta(slashPluginKey, { exit: true }));
}
