// The edit module contract (PLAN 12.5). Every core block has an edit module in admin/src/blocks/ (W2); the editor
// (W9) renders them on the canvas. W9 owns this file.
import type { Block, BlockType } from '@folio/shared/schema';
import type { FocusEventHandler, JSX, KeyboardEventHandler, PointerEventHandler, RefCallback } from 'react';

/** The document types of PLAN 4.1, re-exported for the edit modules. */
export type { Block, BlockType, FolioDoc } from '@folio/shared/schema';

/** Props BlockShell passes to an Edit: spread them on the block's root element (PLAN 12.4). */
export interface ShellProps {
  'data-block-id': string;
  tabIndex: number;
  /** The selected and hovered state classes. */
  className: string;
  ref: RefCallback<HTMLElement>;
  onFocus: FocusEventHandler<HTMLElement>;
  onKeyDown: KeyboardEventHandler<HTMLElement>;
  onPointerDown: PointerEventHandler<HTMLElement>;
  onPointerEnter: PointerEventHandler<HTMLElement>;
  onPointerLeave: PointerEventHandler<HTMLElement>;
}

/** What an edit module knows about the document and the user. */
export interface EditContext {
  lang: string;
  postId: number | null;
  postType: string;
  /** The active theme's tokens (GET /api/v1/theme). */
  tokens: Record<string, unknown>;
  /** Site title, menus and languages for the site blocks (GET /api/v1/editor/context, PLAN 12.6). */
  editor: Record<string, unknown> | null;
  can(capability: string, objectId?: number): boolean;
  t(key: string, vars?: Record<string, string | number>): string;
}

export interface BlockEditProps<A extends Record<string, unknown> = Record<string, unknown>> {
  block: Block<A>;
  /** Spread on the root element. */
  shellProps: ShellProps;
  isSelected: boolean;
  isEditingText: boolean;
  setAttrs(patch: Partial<A>, opts?: { coalesce?: string }): void;
  RichText: (p: { attr: keyof A & string; tag: string; className?: string; placeholder?: string }) => JSX.Element;
  /** Renders the children with drop slots. */
  InnerBlocks: (p: {
    className?: string;
    orientation?: 'vertical' | 'horizontal';
    renderAppender?: boolean;
  }) => JSX.Element;
  /** lang, postId, postType, theme tokens, can(), t() and the editor context. */
  ctx: EditContext;
}

export interface BlockEditModule<A extends Record<string, unknown> = Record<string, unknown>> {
  type: BlockType;
  Edit(p: BlockEditProps<A>): JSX.Element;
  /** Block-specific panels; the style panels come from `supports`. */
  Inspector?(p: BlockEditProps<A>): JSX.Element;
  /** Extra toolbar buttons (heading level, alignment, link). */
  Toolbar?(p: BlockEditProps<A>): JSX.Element;
  /** Shown while required attributes are empty (an image without media). */
  Placeholder?(p: BlockEditProps<A>): JSX.Element;
}
