// One editor instance (PLAN 12.3): the document store, the UI store, the history and the actions, with the block
// registry and the edit modules the canvas renders. The editor screen makes one per open document and puts it in
// an <EditorProvider>; the canvas, panels and edit modules reach it with useEditor().
import { registerCoreBlocks } from '@folio/shared/blocks';
import { BlockRegistry } from '@folio/shared/registry';
import type { FolioDoc } from '@folio/shared/schema';
import { applyPatches, type Patch } from 'immer';
import type { ReactNode } from 'react';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { coreEditModules } from '../../blocks';
import type { BlockEditModule } from '../api';
import { createActions, mainTextAttr, type EditorActions } from './actions';
import { EditorContext } from './context';
import { createDocStore, docMeta, initialDocState, type DocLoad, type DocState, type DocStore } from './doc-store';
import { createHistory, type History } from './history';
import { narrowToSiblings, toDoc } from './selectors';
import { createUiStore, type UiStore } from './ui-store';

/** What the canvas and the edit modules need from outside the document. */
export interface EditorEnv {
  /** The active theme's tokens (GET /api/v1/theme `tokens`), EditContext.tokens. */
  tokens: Record<string, unknown>;
  /** GET /api/v1/editor/context: site title, menus, languages (12.6). */
  context: Record<string, unknown> | null;
  /** Stylesheets of the content: blocks.css, theme.css and the theme's content.css (12.1). */
  styles: string[];
}

export const DEFAULT_CANVAS_STYLES = ['/_folio/blocks.css', '/_folio/theme.css'];

export interface EditorOptions {
  /** Default: a registry with the core blocks. */
  registry?: BlockRegistry;
  /** Edit modules by block type. Default: the core modules of admin/src/blocks. */
  modules?: Readonly<Record<string, BlockEditModule>>;
  load?: DocLoad;
  /** The user's capabilities (session can()). Default: nothing. */
  can?: (capability: string, objectId?: number) => boolean;
  env?: Partial<EditorEnv>;
  /** Clock for history coalescing (tests). */
  now?: () => number;
}

export interface Editor {
  registry: BlockRegistry;
  modules: Readonly<Record<string, BlockEditModule>>;
  doc: DocStore;
  ui: StoreApi<UiStore>;
  history: History;
  env: StoreApi<EditorEnv>;
  actions: EditorActions;
  /** Save state setters (version, dirty, saving, server errors); not in the history. */
  meta: ReturnType<typeof docMeta>;
  can(capability: string, objectId?: number): boolean;
  /** Opens a document: replaces the state, clears the history and the selection. */
  load(load: DocLoad): void;
  /**
   * Undoes one step and selects the blocks it touched. When it removes the block that has focus, the nearest
   * block left takes focus (12.3). False when there is nothing to undo.
   */
  undo(): boolean;
  redo(): boolean;
  /** Runs several actions as one undo step; when `fn` throws, its changes are rolled back. */
  transaction<T>(fn: () => T): T;
  /** The document as a FolioDoc for a save, memoized. */
  toDoc(): FolioDoc;
  /** Block id to its root element in the canvas, kept by BlockShell (toolbar anchor, scroll, dnd rects). */
  elements: Map<string, HTMLElement>;
  /**
   * The rich text fields on the canvas, `${blockId}:${attr}` to how many are mounted, kept by RichText. A caret
   * request for a field its block does not show (an image without a picture has no caption) falls back to the block.
   */
  fields: Map<string, number>;
  destroy(): void;
}

/** A registry with the core blocks, as the editor uses when it gets none. */
export function createEditorRegistry(): BlockRegistry {
  const registry = new BlockRegistry();
  registerCoreBlocks(registry);
  return registry;
}

function touchedIds(patches: readonly Patch[]): { blocks: string[]; parents: string[] } {
  const blocks = new Set<string>();
  const parents = new Set<string>();
  for (const p of patches) {
    const [key, id] = p.path;
    if (typeof id !== 'string') continue;
    if (key === 'byId' || key === 'parentOf') blocks.add(id);
    else if (key === 'children') parents.add(id);
  }
  return { blocks: [...blocks], parents: [...parents] };
}

/**
 * Where focus goes when an undo or redo removed the block `id` that had it: the nearest sibling before it that is
 * still there, else the nearest after it, else its parent; the same one level up when the parent went too. Null
 * when nothing is left around it at the top level (the page's add-block button takes focus then).
 */
export function nearestRemaining(before: Pick<DocState, 'children' | 'parentOf'>, after: Pick<DocState, 'byId'>, id: string): string | null {
  const exists = (candidate: string | undefined): candidate is string => candidate !== undefined && after.byId[candidate] !== undefined;
  let current = id;
  for (;;) {
    const parent = before.parentOf[current];
    if (parent === undefined) return null;
    const kids = before.children[parent] ?? [];
    const at = kids.indexOf(current);
    const earlier = kids.slice(0, Math.max(at, 0)).reverse().find(exists);
    if (earlier !== undefined) return earlier;
    const later = kids.slice(at + 1).find(exists);
    if (later !== undefined) return later;
    if (parent === 'root') return null;
    if (exists(parent)) return parent;
    current = parent;
  }
}

export function createEditor(opts: EditorOptions = {}): Editor {
  const registry = opts.registry ?? createEditorRegistry();
  const doc = createDocStore(opts.load);
  const ui = createUiStore();
  const history = createHistory(opts.now ? { now: opts.now } : {});
  const env = createStore<EditorEnv>()(() => ({
    tokens: {},
    context: null,
    styles: DEFAULT_CANVAS_STYLES,
    ...opts.env,
  }));
  const actions = createActions({ doc, ui, history, registry });
  const can = opts.can ?? (() => false);

  const unsubscribe = doc.subscribe((s, prev) => {
    if (s.byId !== prev.byId) ui.getState().forgetMissing((id) => s.byId[id] !== undefined);
  });

  const apply = (patches: Patch[]) => {
    const before = doc.getState();
    const next = applyPatches(before, patches);
    doc.setState({ ...next, dirty: true, rev: before.rev + 1 }, true);
  };

  /** The block keyboard focus is on: the selection's anchor, the block being typed in, or the focused block. */
  const focusedBlock = (): string | null => {
    const selection = ui.getState().selection;
    if (selection.kind === 'blocks') return selection.anchor;
    if (selection.kind === 'text') return selection.id;
    const active = typeof document === 'undefined' ? null : document.activeElement;
    const element = active?.closest('[data-block-id]');
    const id = element?.getAttribute('data-block-id') ?? null;
    return id !== null && editor.elements.get(id) === element ? id : null;
  };

  /**
   * Selection after an undo or redo: the blocks the patches touched (12.3); typing goes on where it was. When none
   * of them is left and the step removed the focused block, focus goes to the nearest block left, else to the
   * page's add-block button, so it never falls back to the page body.
   */
  const selectTouched = (patches: readonly Patch[], editing: UiStore['editingText'], before: DocState, focused: string | null) => {
    const s = doc.getState();
    const u = ui.getState();
    const { blocks, parents } = touchedIds(patches);
    const existing = blocks.filter((id) => s.byId[id] !== undefined);
    // The live editor puts its caret back at the same text offset itself (rich-text/RichText.tsx).
    if (editing !== null && existing.includes(editing.id)) return;
    if (editing !== null && existing.length === 1) {
      const id = existing[0] as string;
      const def = registry.get(s.byId[id]?.type ?? '');
      const attr = def?.richText?.[editing.attr] ? editing.attr : mainTextAttr(def);
      if (attr !== null) {
        u.requestCaret(id, attr, 'end');
        return;
      }
    }
    if (existing.length > 0) {
      u.selectBlocks(narrowToSiblings(s, existing), { focus: true });
      return;
    }
    if (focused !== null && before.byId[focused] !== undefined && s.byId[focused] === undefined) {
      const next = nearestRemaining(before, s, focused);
      if (next !== null) u.selectBlocks([next], { focus: true });
      else {
        u.clearSelection();
        u.focusAppender();
      }
      return;
    }
    const containers = parents.filter((id) => id !== 'root' && s.byId[id] !== undefined);
    if (containers.length > 0) u.selectBlocks(narrowToSiblings(s, containers), { focus: true });
    else if (blocks.length > 0) u.clearSelection();
  };

  const editor: Editor = {
    registry,
    modules: opts.modules ?? coreEditModules,
    doc,
    ui,
    history,
    env,
    actions,
    meta: docMeta(doc),
    can,
    elements: new Map(),
    fields: new Map(),

    load(load) {
      doc.setState(initialDocState(load), true);
      history.clear();
      ui.getState().clearSelection();
    },

    undo() {
      if (history.inTransaction()) return false;
      const entry = history.undo();
      if (entry === null) return false;
      const editing = ui.getState().editingText;
      const focused = focusedBlock();
      const before = doc.getState();
      apply(entry.inverse);
      selectTouched(entry.inverse, editing, before, focused);
      return true;
    },

    redo() {
      if (history.inTransaction()) return false;
      const entry = history.redo();
      if (entry === null) return false;
      const editing = ui.getState().editingText;
      const focused = focusedBlock();
      const before = doc.getState();
      apply(entry.patches);
      selectTouched(entry.patches, editing, before, focused);
      return true;
    },

    transaction(fn) {
      return history.transaction(fn, (inverse) => {
        if (inverse.length > 0) apply(inverse);
      });
    },

    toDoc: () => toDoc(doc.getState()),

    destroy() {
      unsubscribe();
      editor.elements.clear();
      editor.fields.clear();
    },
  };
  return editor;
}

export function EditorProvider({ editor, children }: { editor: Editor; children: ReactNode }) {
  return <EditorContext value={editor}>{children}</EditorContext>;
}
