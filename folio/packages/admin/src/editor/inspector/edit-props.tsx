// BlockEditProps for an edit module's Inspector and Toolbar (PLAN 12.5). They render outside the block's own
// markup, so their shellProps do nothing; RichText and InnerBlocks are there because the type asks for them, and
// read the block from the BlockContext that BlockPanelScope provides.
import { useCallback, useContext, useMemo, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { useT } from '../../app/i18n';
import type { BlockEditProps, EditContext, ShellProps } from '../api';
import { BlockContext, EditContextContext } from '../canvas/BlockShell';
import { InnerBlocks } from '../canvas/InnerBlocks';
import { BlockRichText } from '../rich-text/RichText';
import { useEditor } from '../store/context';
import { useBlock, useDocState, useEditingAttr, useIsSelected } from '../store/selectors';

const noop = () => undefined;

function panelShellProps(id: string, label: string): ShellProps {
  return {
    'data-block-id': id,
    role: 'document',
    'aria-label': label,
    tabIndex: -1,
    className: '',
    ref: noop,
    onFocus: noop,
    onKeyDown: noop,
    onPointerDown: noop,
    onPointerEnter: noop,
    onPointerLeave: noop,
  };
}

/** The EditContext: the canvas's when the panel is inside it, else one built from the editor's state. */
export function useEditContext(): EditContext {
  const editor = useEditor();
  const t = useT();
  const fromCanvas = useContext(EditContextContext);
  const { lang, postId, postType } = useDocState(useShallow((s) => ({ lang: s.lang, postId: s.postId, postType: s.postType })));
  const { tokens, context } = useStore(editor.env, useShallow((s) => ({ tokens: s.tokens, context: s.context })));
  const own = useMemo<EditContext>(
    () => ({ lang, postId, postType, tokens, editor: context, can: editor.can, t }),
    [lang, postId, postType, tokens, context, editor, t],
  );
  return fromCanvas ?? own;
}

/** The props an edit module's Inspector or Toolbar gets for block `id`, or null while the block is gone. */
export function useEditProps(id: string): BlockEditProps | null {
  const editor = useEditor();
  const block = useBlock(id);
  const isSelected = useIsSelected(id);
  const editingAttr = useEditingAttr(id);
  const ctx = useEditContext();
  const setAttrs = useCallback(
    (patch: Record<string, unknown>, opts?: { coalesce?: string }) => {
      editor.actions.updateAttrs(id, patch, opts);
    },
    [editor, id],
  );
  const label = block === undefined ? '' : ctx.t('editor.block.label', { block: ctx.t(editor.registry.get(block.type)?.title ?? block.type) });
  const shellProps = useMemo(() => panelShellProps(id, label), [id, label]);
  return useMemo(() => {
    if (block === undefined) return null;
    // The record without its children: panels read the attributes; the children are in the store.
    return {
      block,
      shellProps,
      isSelected,
      isEditingText: editingAttr !== null,
      setAttrs,
      RichText: BlockRichText,
      InnerBlocks,
      ctx,
    } satisfies BlockEditProps;
  }, [block, shellProps, isSelected, editingAttr, setAttrs, ctx]);
}

/** The BlockContext of one block for a panel's children, with no element in the canvas. */
export function BlockPanelScope({ id, children }: { id: string; children: ReactNode }) {
  const value = useMemo(() => ({ id, element: null }), [id]);
  return <BlockContext value={value}>{children}</BlockContext>;
}
