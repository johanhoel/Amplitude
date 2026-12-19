// Folio's `token` node (PLAN 4.2, 12.4): an inline atom for a dynamic value ('core/year', 'core/site-title'),
// shown as its label from GET /api/v1/tokens. The stored node is `{type: 'token', attrs: {name, args?}}`. The list
// is only asked for when the server serves it (editor/features.ts); until then a token shows its name.
import { mergeAttributes, Node } from '@tiptap/react';
import { useSyncExternalStore } from 'react';
import { api } from '../../app/api';
import { refusedAsNotImplemented } from '../features';
import { OWN_UNDO_STEP } from './live';

/** One entry of GET /api/v1/tokens. */
export interface TokenInfo {
  name: string;
  label: string;
  args?: unknown;
}

let tokens: readonly TokenInfo[] = [];
let loading: Promise<readonly TokenInfo[]> | null = null;
const listeners = new Set<() => void>();

/** Loads the token list once; later calls get the same promise. A failed load leaves the names as labels. */
export function loadTokens(): Promise<readonly TokenInfo[]> {
  if (loading === null) {
    loading = api
      .get<TokenInfo[]>('/tokens')
      .then((list) => {
        tokens = Array.isArray(list) ? list.filter((t) => typeof t?.name === 'string') : [];
        for (const l of listeners) l();
        return tokens;
      })
      .catch((error: unknown) => {
        // A 501 turns the feature off; any other failure leaves the names as labels too.
        refusedAsNotImplemented('tokens', error);
        return tokens;
      });
  }
  return loading;
}

/** Sets the token list directly (tests, or a screen that already has it). */
export function setTokens(list: readonly TokenInfo[]): void {
  tokens = list;
  loading = Promise.resolve(list);
  for (const l of listeners) l();
}

/** The label of a token in a list, or its name when the list does not have it. */
export function labelIn(list: readonly TokenInfo[], name: string): string {
  const found = list.find((t) => t.name === name);
  return found !== undefined && typeof found.label === 'string' && found.label !== '' ? found.label : name;
}

/** The label of a token, or its name while the list is not loaded. */
export function tokenLabel(name: string): string {
  return labelIn(tokens, name);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The token list, re-rendering when it loads. */
export function useTokens(): readonly TokenInfo[] {
  return useSyncExternalStore(subscribe, () => tokens, () => tokens);
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    token: {
      /** Inserts a token at the selection. */
      insertToken: (name: string, args?: Record<string, string> | null) => ReturnType;
    };
  }
}

export const TokenNode = Node.create({
  name: 'token',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: false,

  addAttributes() {
    return {
      name: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-token') ?? '',
        renderHTML: (attrs) => ({ 'data-token': String(attrs['name'] ?? '') }),
      },
      args: {
        default: null,
        parseHTML: (el) => {
          const raw = el.getAttribute('data-token-args');
          if (raw === null) return null;
          try {
            const parsed: unknown = JSON.parse(raw);
            return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed : null;
          } catch {
            return null;
          }
        },
        renderHTML: (attrs) => (attrs['args'] ? { 'data-token-args': JSON.stringify(attrs['args']) } : {}),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-token]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const name = String(node.attrs['name'] ?? '');
    return ['span', mergeAttributes(HTMLAttributes, { class: 'fo-token', contenteditable: 'false' }), tokenLabel(name)];
  },

  renderText({ node }) {
    return tokenLabel(String(node.attrs['name'] ?? ''));
  },

  addCommands() {
    return {
      insertToken:
        (name, args) =>
        ({ tr, commands }) => {
          tr.setMeta(OWN_UNDO_STEP, true);
          return commands.insertContent({ type: this.name, attrs: { name, args: args ?? null } });
        },
    };
  },
});
