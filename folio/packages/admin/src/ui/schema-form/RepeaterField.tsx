// The repeater field (PLAN 9.5): a list of items with the same fields. Items reorder by drag (dnd-kit sortable, with
// the keyboard sensor) and, without a drag, with Move up and Move down (2.5.7). Drag announcements go to the
// shell's live region (13.11).
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
} from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { defaultsOf, labelText, type FieldSchema } from '@folio/shared/fields';
import { ArrowDown, ArrowUp, GripVertical, Plus, Trash2 } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import { Button } from '../Button';
import { FieldSet } from '../Field';
import { IconButton } from '../IconButton';
import { useAnnounce } from '../LiveRegion';
import { useFormContext } from './context';
import { FieldList } from './SchemaField';
import styles from './SchemaForm.module.css';

type RepeaterSchema = Extract<FieldSchema, { type: 'repeater' }>;
type Item = Record<string, unknown>;

export interface RepeaterFieldProps {
  id: string;
  path: string;
  field: RepeaterSchema;
  label: ReactNode;
  help: string | undefined;
  error: string | null;
  value: unknown;
  depth: number;
  onChange(value: Item[]): void;
}

let keySeed = 0;
const newKey = () => `item-${++keySeed}`;

function asItems(value: unknown): Item[] {
  return Array.isArray(value)
    ? value.map((item: unknown) => (typeof item === 'object' && item !== null && !Array.isArray(item) ? (item as Item) : {}))
    : [];
}

export function RepeaterField({ id, path, field, label, help, error, value, depth, onChange }: RepeaterFieldProps) {
  const ctx = useFormContext();
  const announce = useAnnounce();
  const items = asItems(value);
  const base = `fo-rep-${useId()}`;
  const addRef = useRef<HTMLButtonElement>(null);
  // Keys follow the items through adds, removes and moves; a list replaced from outside gets fresh keys.
  const [keyState, setKeys] = useState<string[]>(() => items.map(() => newKey()));
  let keys = keyState;
  if (keys.length !== items.length) {
    keys = items.map(() => newKey());
    setKeys(keys);
  }
  const [focusItem, setFocusItem] = useState<number | null>(null);

  const itemName = field.itemLabel ? labelText(field.itemLabel, ctx.t) : ctx.adminT('shell.repeater.item');
  const nameOf = (index: number) => ctx.adminT('shell.repeater.item_n', { item: itemName, n: index + 1 });
  const min = field.minItems ?? 0;
  const max = field.maxItems ?? Infinity;
  const disabled = ctx.disabled || field.readOnly;
  const sortable = field.sortable !== false;

  const move = (from: number, to: number) => {
    if (to < 0 || to >= items.length || from === to) return;
    setKeys(arrayMove(keys, from, to));
    onChange(arrayMove(items, from, to));
    announce(ctx.adminT('shell.repeater.moved', { item: nameOf(from), position: to + 1, count: items.length }));
  };
  const add = () => {
    if (items.length >= max) return;
    setKeys([...keys, newKey()]);
    onChange([...items, defaultsOf(field.fields)]);
    setFocusItem(items.length);
    announce(ctx.adminT('shell.repeater.added', { item: nameOf(items.length) }));
  };
  const remove = (index: number) => {
    if (items.length <= min) return;
    setKeys(keys.filter((_, i) => i !== index));
    onChange(items.filter((_, i) => i !== index));
    announce(ctx.adminT('shell.repeater.removed', { item: nameOf(index) }));
    addRef.current?.focus();
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const indexOf = (key: string | number) => keys.indexOf(String(key));
  const announcements: Announcements = {
    onDragStart: ({ active }) => {
      announce(ctx.adminT('shell.repeater.lifted', { item: nameOf(indexOf(active.id)), position: indexOf(active.id) + 1, count: items.length }));
      return undefined;
    },
    onDragOver: ({ active, over }) => {
      if (over) announce(ctx.adminT('shell.repeater.over', { item: nameOf(indexOf(active.id)), position: indexOf(over.id) + 1, count: items.length }));
      return undefined;
    },
    onDragEnd: () => undefined,
    onDragCancel: ({ active }) => {
      announce(ctx.adminT('shell.repeater.cancelled', { item: nameOf(indexOf(active.id)) }));
      return undefined;
    },
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over) return;
    const from = indexOf(active.id);
    const to = indexOf(over.id);
    if (from === -1 || to === -1) return;
    if (from === to) announce(ctx.adminT('shell.repeater.dropped', { item: nameOf(from), position: to + 1, count: items.length }));
    else move(from, to);
  };

  const list = (
    <ol className={styles.repeaterList}>
      {items.map((item, index) => (
        <RepeaterItem
          key={keys[index]}
          sortId={keys[index] ?? String(index)}
          sortable={sortable && !disabled && items.length > 1}
          name={nameOf(index)}
          legendId={`${base}-item-${index}`}
          focusOnMount={focusItem === index}
          onFocused={() => setFocusItem(null)}
          actions={
            <>
              <IconButton icon={ArrowUp} label={ctx.adminT('shell.repeater.move_up', { item: nameOf(index) })} disabled={disabled || index === 0} onClick={() => move(index, index - 1)} />
              <IconButton
                icon={ArrowDown}
                label={ctx.adminT('shell.repeater.move_down', { item: nameOf(index) })}
                disabled={disabled || index === items.length - 1}
                onClick={() => move(index, index + 1)}
              />
              <IconButton icon={Trash2} label={ctx.adminT('shell.repeater.remove', { item: nameOf(index) })} disabled={disabled || items.length <= min} onClick={() => remove(index)} />
            </>
          }
          dragLabel={ctx.adminT('shell.repeater.drag', { item: nameOf(index) })}
        >
          <FieldList
            fields={field.fields}
            values={item}
            pathPrefix={`${path}.${index}`}
            depth={depth + 1}
            onChange={(next) => onChange(items.map((old, i) => (i === index ? next : old)))}
          />
        </RepeaterItem>
      ))}
    </ol>
  );

  return (
    <FieldSet id={id} legend={label} help={help} error={error} required={field.required} className={styles.repeater}>
      {items.length === 0 ? <p className={styles.repeaterEmpty}>{ctx.adminT('shell.repeater.empty')}</p> : null}
      {sortable ? (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={onDragEnd}
          accessibility={{
            announcements,
            screenReaderInstructions: { draggable: ctx.adminT('shell.repeater.instructions') },
          }}
        >
          <SortableContext items={keys} strategy={verticalListSortingStrategy}>
            {list}
          </SortableContext>
        </DndContext>
      ) : (
        list
      )}
      <div>
        <Button ref={addRef} size="small" disabled={disabled || items.length >= max} onClick={add}>
          <Plus size={16} aria-hidden="true" focusable="false" />
          {ctx.adminT('shell.repeater.add', { item: itemName })}
        </Button>
      </div>
    </FieldSet>
  );
}

function RepeaterItem({
  sortId,
  sortable,
  name,
  legendId,
  actions,
  dragLabel,
  focusOnMount,
  onFocused,
  children,
}: {
  sortId: string;
  sortable: boolean;
  name: string;
  legendId: string;
  actions: ReactNode;
  dragLabel: string;
  focusOnMount: boolean;
  onFocused(): void;
  children: ReactNode;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: sortId,
    disabled: !sortable,
  });
  return (
    <li
      ref={(element) => {
        setNodeRef(element);
        if (element && focusOnMount) {
          // The first control of the new item's fields, not its drag handle or move buttons.
          const first =
            element.querySelector<HTMLElement>('input, select, textarea, [contenteditable="true"]') ??
            element.querySelector<HTMLElement>('button');
          first?.focus();
          onFocused();
        }
      }}
      // dnd-kit moves the item with a transform while it is dragged; the admin CSP allows it (14.6).
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={[styles.repeaterItem, isDragging ? styles.dragging : ''].filter(Boolean).join(' ')}
      aria-labelledby={legendId}
    >
      <div className={styles.repeaterHead}>
        {sortable ? (
          <button
            type="button"
            ref={setActivatorNodeRef}
            className={styles.handle}
            {...attributes}
            {...listeners}
            aria-label={dragLabel}
          >
            <GripVertical size={16} aria-hidden="true" focusable="false" />
          </button>
        ) : null}
        <span className={styles.repeaterTitle} id={legendId}>
          {name}
        </span>
        <span className={styles.repeaterActions}>{actions}</span>
      </div>
      {children}
    </li>
  );
}
