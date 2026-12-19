// Children of a container (PLAN 12.4, 12.7): each child through BlockRenderer, the container's droppable
// (`ctr:<id>`, registered by the dnd module through ShellSlots), a drop area at least 48 px high while the
// container is empty, and the + appender when the container is empty or holds the selection.
import { containerOrientation } from '@folio/shared/registry';
import { useContext, useEffect, useState } from 'react';
import type { InnerBlocksProps } from '../api';
import { useEditor } from '../store/context';
import { getAncestors, selectedIds, useBlock, useChildren, useUiState } from '../store/selectors';
import { Appender } from './Appender';
import { BlockRenderer } from './BlockRenderer';
import { BlockContext, useShellSlots } from './BlockShell';
import styles from './Canvas.module.css';

/** True when the selection is this container or a block anywhere inside it. */
function useHoldsSelection(containerId: string): boolean {
  const editor = useEditor();
  return useUiState((s) => {
    const doc = editor.doc.getState();
    return selectedIds(s.selection).some((id) => id === containerId || getAncestors(doc, id).includes(containerId));
  });
}

export interface BlockListProps {
  parentId: string;
  /** With a class, the children go into a <div> of that class; without, straight into the surrounding element. */
  className?: string;
  orientation?: 'vertical' | 'horizontal';
  renderAppender?: boolean;
  /** The element the droppable covers when there is no wrapper <div> (the container's root, or .fo-content). */
  dropElement?: HTMLElement | null;
  /** Always show the appender (the end of the page). */
  alwaysAppend?: boolean;
}

/**
 * The container's droppable on its drop area, in a component of its own: dnd-kit's context changes several times
 * as a drag starts and ends, and each change renders every useDroppable again. The list of children does not
 * render with it.
 */
function ContainerDrop({ parentId, element }: { parentId: string; element: HTMLElement | null }) {
  const { setNodeRef } = useShellSlots().useContainerDrop(parentId);
  useEffect(() => {
    setNodeRef(element);
    return () => setNodeRef(null);
  }, [setNodeRef, element]);
  return null;
}

/** The children of `parentId` with their drop slot and appender. */
export function BlockList({ parentId, className, orientation, renderAppender = true, dropElement, alwaysAppend }: BlockListProps) {
  const kids = useChildren(parentId);
  const holdsSelection = useHoldsSelection(parentId);
  const [wrapper, setWrapper] = useState<HTMLDivElement | null>(null);
  const wrapped = className !== undefined;

  const empty = kids.length === 0;
  const showAppender = renderAppender && (alwaysAppend || empty || holdsSelection);
  const content = (
    <>
      <ContainerDrop parentId={parentId} element={wrapped ? wrapper : (dropElement ?? null)} />
      {kids.map((id) => (
        <BlockRenderer key={id} id={id} />
      ))}
      {empty && !alwaysAppend ? <div className={styles.emptyArea} data-fo-chrome="empty" data-fo-empty={parentId} /> : null}
      {showAppender ? (
        <Appender parentId={parentId} index={kids.length} variant={alwaysAppend && empty ? 'start' : 'round'} />
      ) : null}
    </>
  );
  if (!wrapped) return content;
  return (
    <div ref={setWrapper} className={className} data-fo-inner={parentId} data-orientation={orientation}>
      {content}
    </div>
  );
}

/** The InnerBlocks an edit module renders (BlockEditProps.InnerBlocks): the children of the block it is in. */
export function InnerBlocks({ className, orientation, renderAppender = true }: InnerBlocksProps) {
  const editor = useEditor();
  const block = useContext(BlockContext);
  const id = block?.id ?? '';
  const rec = useBlock(id);
  const def = rec === undefined ? undefined : editor.registry.get(rec.type);
  const axis = orientation ?? (def === undefined || rec === undefined ? undefined : (containerOrientation(def, rec.attrs) ?? undefined));
  if (block === null) return <></>;
  return (
    <BlockList
      parentId={id}
      orientation={axis}
      renderAppender={renderAppender}
      dropElement={block.element}
      {...(className !== undefined ? { className } : {})}
    />
  );
}
