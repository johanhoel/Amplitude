// The edit module contract (PLAN 12.5). Every core block has an edit module in admin/src/blocks/ (W2); the editor
// (W9) renders them on the canvas. W9 owns this file.
import type { Block, BlockType } from '@folio/shared/schema';
import type { FocusEventHandler, JSX, KeyboardEventHandler, PointerEventHandler, RefCallback } from 'react';

/** The document types of PLAN 4.1, re-exported for the edit modules. */
export type { Block, BlockType, FolioDoc } from '@folio/shared/schema';

/** Props BlockShell passes to an Edit: spread them on the block's root element (PLAN 12.4). */
export interface ShellProps {
  'data-block-id': string;
  /** 'document', with the block's name in aria-label ("Paragraph block"), as screen readers expect of a block. */
  role: 'document';
  'aria-label': string;
  /** 0 for the one block Tab reaches (the selected block, else the first), -1 for the others. */
  tabIndex: number;
  /** The selected and hovered state classes. */
  className: string;
  /** 'true' while the last refused save (422) names this block; the shell is outlined in red (12.8). */
  'data-invalid'?: 'true';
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

/**
 * A rich text field of the block (PLAN 12.4). Static markup (renderInline) until it is clicked, then the one live
 * TipTap editor. `tag` is the element that holds the text: inline content for an `inline` field, `<p>` elements
 * for `paragraphs`, `<li>` elements for `list` (pass 'ul' or 'ol'). `placeholder` is an i18n key; the default is
 * the field's `placeholder` from the block definition.
 */
export interface RichTextProps<A extends Record<string, unknown> = Record<string, unknown>> {
  attr: keyof A & string;
  tag: string;
  className?: string;
  placeholder?: string;
  /**
   * When the field is the block's root element (a paragraph is one `<p>`), pass `shellProps` here instead of
   * spreading them on a wrapper, so the block's markup stays the same as its render().
   */
  rootProps?: ShellProps;
}

/** The children of a container block, with their drop slots and the appender (PLAN 12.4, 12.7). */
export interface InnerBlocksProps {
  /**
   * With a class, the children go into a `<div>` of that class. Without one they render straight into the
   * element around InnerBlocks (the block's root), as columns need for their grid.
   */
  className?: string;
  /** Default: the container definition's orientation for the block's attributes. */
  orientation?: 'vertical' | 'horizontal';
  /** Show the + button after the last child. Default true. */
  renderAppender?: boolean;
}

export interface BlockEditProps<A extends Record<string, unknown> = Record<string, unknown>> {
  block: Block<A>;
  /** Spread on the root element. */
  shellProps: ShellProps;
  isSelected: boolean;
  isEditingText: boolean;
  setAttrs(patch: Partial<A>, opts?: { coalesce?: string }): void;
  RichText: (p: RichTextProps<A>) => JSX.Element;
  /** Renders the children with drop slots. */
  InnerBlocks: (p: InnerBlocksProps) => JSX.Element;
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
  /** True while the block needs its Placeholder instead of Edit. Without it, Placeholder is never shown. */
  needsPlaceholder?(block: Block<A>): boolean;
}
