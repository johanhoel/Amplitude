// One block on the canvas (PLAN 12.4, 12.5, 12.6): the edit module of its type with the BlockEditProps of the
// edit module contract, the module's Placeholder while it needs one, ServerPreview for a registered block with no
// edit module (plugin leaf blocks), and UnknownBlock for a type no active plugin registers. Memoized by id, and
// subscribed to that block's record only, so typing in one paragraph re-renders that paragraph alone. Its
// draggable is in BlockDragSource, so a drag on the page does not render it either, unless it is the dragged block.
import { memo, useCallback, useContext, useMemo } from 'react';
import { BlockRichText } from '../rich-text/RichText';
import type { BlockEditProps, EditContext } from '../api';
import { useEditor } from '../store/context';
import { useBlock, useEditingAttr } from '../store/selectors';
import { BlockChrome, BlockContext, BlockDragSource, EditContextContext, useBlockShell } from './BlockShell';
import { InnerBlocks } from './InnerBlocks';
import { ServerPreview } from './ServerPreview';
import { UnknownBlock } from './UnknownBlock';

export { EditContextContext };

const FALLBACK_CTX: EditContext = {
  lang: 'en',
  postId: null,
  postType: 'post',
  tokens: {},
  editor: null,
  can: () => false,
  t: (key) => key,
};

export const BlockRenderer = memo(function BlockRenderer({ id }: { id: string }) {
  const editor = useEditor();
  const block = useBlock(id);
  const shell = useBlockShell(id, block?.type);
  const editingAttr = useEditingAttr(id);
  const ctx = useContext(EditContextContext) ?? FALLBACK_CTX;
  const setAttrs = useCallback(
    (patch: Record<string, unknown>, opts?: { coalesce?: string }) => {
      editor.actions.updateAttrs(id, patch, opts);
    },
    [editor, id],
  );
  const blockContext = useMemo(() => ({ id, element: shell.element }), [id, shell.element]);

  if (block === undefined) return null;
  const module = editor.modules[block.type];
  const def = editor.registry.get(block.type);
  let content;
  if (module !== undefined) {
    const props: BlockEditProps = {
      block,
      shellProps: shell.shellProps,
      isSelected: shell.isSelected,
      isEditingText: editingAttr !== null,
      setAttrs,
      RichText: BlockRichText,
      InnerBlocks,
      ctx,
    };
    const { Edit, Placeholder } = module;
    content = Placeholder !== undefined && module.needsPlaceholder?.(block) === true ? <Placeholder {...props} /> : <Edit {...props} />;
  } else if (def !== undefined) {
    content = <ServerPreview block={block} shellProps={shell.shellProps} />;
  } else {
    content = <UnknownBlock block={block} shellProps={shell.shellProps} />;
  }
  return (
    <BlockContext value={blockContext}>
      {content}
      <BlockDragSource id={id} element={shell.element}>
        {shell.isHovered || shell.isSelected ? <BlockChrome id={id} shell={shell} type={block.type} /> : null}
      </BlockDragSource>
    </BlockContext>
  );
});
