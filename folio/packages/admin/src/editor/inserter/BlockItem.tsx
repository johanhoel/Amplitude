// One block in the library or the quick inserter: a button that inserts the block, and (in the library) a
// pointer drag source `lib:<type>` onto the canvas (12.7). The button is the single-pointer and keyboard way in;
// the keyboard does not lift library items, so Enter and Space always insert.
import type { DraggableSyntheticListeners } from '@dnd-kit/core';
import type { BlockDef } from '@folio/shared/registry';
import type { LucideIcon } from 'lucide-react';
import { useCallback, useMemo } from 'react';
import { useT } from '../../app/i18n';
import { iconFor } from '../../ui';
import { useLibraryDrag, type SourceDragBinding } from '../dnd/hooks';
import { useEditor } from '../store/context';
import styles from './Inserter.module.css';

/** The pointer and touch listeners of a drag source, without its keyboard lift. */
export function pointerListeners(listeners: DraggableSyntheticListeners): Record<string, (event: never) => void> {
  const out: Record<string, (event: never) => void> = {};
  for (const [name, handler] of Object.entries(listeners ?? {})) {
    if (name !== 'onKeyDown') out[name] = handler as (event: never) => void;
  }
  return out;
}

export interface BlockItemProps {
  def: BlockDef;
  onInsert(type: string): void;
  /** Library items can be dragged onto the canvas; quick inserter items cannot. */
  draggable?: boolean;
}

/** A lucide icon given as a prop, so the component is not made during render. */
export function Glyph({ icon: Icon, size }: { icon: LucideIcon; size: number }) {
  return <Icon size={size} aria-hidden="true" focusable="false" />;
}

/** The props a drag source puts on its element: the node ref and the pointer listeners. */
export function useSourceProps(drag: SourceDragBinding) {
  const { setNodeRef, listeners } = drag;
  const ref = useCallback((element: HTMLElement | null) => setNodeRef(element), [setNodeRef]);
  const handlers = useMemo(() => pointerListeners(listeners), [listeners]);
  return { ref, handlers };
}

function ItemContent({ def }: { def: BlockDef }) {
  const t = useT();
  const editor = useEditor();
  const icon = iconFor(def.icon);
  const owner = editor.registry.ownerOf(def.type);
  return (
    <>
      <span className={styles.itemIcon} aria-hidden="true">
        {icon ? <Glyph icon={icon} size={22} /> : null}
      </span>
      <span className={styles.itemTitle}>{t(def.title)}</span>
      {owner !== undefined ? <span className={styles.itemOwner}>{t('editor.inserter.from_plugin', { plugin: owner })}</span> : null}
    </>
  );
}

function DraggableItem({ def, onInsert }: BlockItemProps) {
  const drag = useLibraryDrag(def.type);
  const { ref, handlers } = useSourceProps(drag);
  return (
    <button
      ref={ref}
      type="button"
      className={styles.item}
      data-fo-inserter-item={def.type}
      data-dragging={drag.isDragging || undefined}
      {...handlers}
      onClick={() => onInsert(def.type)}
    >
      <ItemContent def={def} />
    </button>
  );
}

export function BlockItem({ def, onInsert, draggable = false }: BlockItemProps) {
  if (draggable) return <DraggableItem def={def} onInsert={onInsert} />;
  return (
    <button type="button" className={styles.item} data-fo-inserter-item={def.type} onClick={() => onInsert(def.type)}>
      <ItemContent def={def} />
    </button>
  );
}
