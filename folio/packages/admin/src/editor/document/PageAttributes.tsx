// Parent and order (PLAN 12.9) for post types with `page_attributes`: the parent is another post of the same type
// and language (hierarchical types only), never the post itself or one below it; the order sorts siblings in lists
// and menus. The server checks the parent again on save (422 content.validation.parent_invalid).
import type { PostStatus } from '@folio/shared/schema';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useId, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { api } from '../../app/api';
import { useT } from '../../app/i18n';
import { Combobox, Field, IconButton, NumberInput } from '../../ui';
import { useEditor } from '../store/context';
import { useDocState } from '../store/selectors';
import styles from './Document.module.css';
import { fieldError } from './fields';

/** Statuses a parent may have: the server refuses trash and auto-draft. */
const PARENT_STATUSES: readonly PostStatus[] = ['draft', 'pending', 'scheduled', 'published', 'private'];
const PER_PAGE = 100;
/** Stops the walk below a post on a very large tree; the server still refuses a parent from further down. */
const DESCENDANTS_MAX = 1000;
const ORDER_MIN = -1_000_000;
const ORDER_MAX = 1_000_000;

interface Row {
  id: number;
  title: string;
}

interface List {
  items: Row[];
  total: number;
}

/** The ids of every post below `id`, walked level by level with GET /posts?parent. */
export async function descendantsOf(id: number, type: string, lang: string, signal?: AbortSignal): Promise<Set<number>> {
  const found = new Set<number>();
  let level = [id];
  while (level.length > 0 && found.size < DESCENDANTS_MAX) {
    const next: number[] = [];
    for (const parent of level) {
      for (let page = 1; ; page++) {
        const list = await api.get<List>('/posts', {
          query: { type, lang, parent, status: PARENT_STATUSES, perPage: PER_PAGE, page },
          signal,
        });
        for (const item of list.items) {
          if (found.has(item.id) || item.id === id) continue;
          found.add(item.id);
          next.push(item.id);
        }
        if (page * PER_PAGE >= list.total || list.items.length === 0) break;
      }
    }
    level = next;
  }
  return found;
}

function ParentField() {
  const editor = useEditor();
  const t = useT();
  const queryClient = useQueryClient();
  const inputId = useId();
  const { postId, postType, lang, parentId, status } = useDocState(
    useShallow((s) => ({ postId: s.postId, postType: s.postType, lang: s.lang, parentId: s.fields.parentId, status: s.fields.status })),
  );
  const errors = useDocState((s) => s.serverErrors);
  // The title of a parent picked here, so its chip shows before any lookup.
  const [picked, setPicked] = useState<Row | null>(null);
  const known = picked !== null && picked.id === parentId ? picked : null;
  const lookup = useQuery({
    queryKey: ['posts', 'parent-title', parentId],
    enabled: parentId !== null && known === null,
    staleTime: 60_000,
    queryFn: ({ signal }) => api.get<Row>(`/posts/${parentId}`, { signal }),
  });
  const title = known?.title ?? (lookup.data?.id === parentId ? lookup.data.title : undefined);
  const label = title === undefined ? t('shell.picker.unknown_post') : title === '' ? t('shell.picker.untitled') : title;
  // A new post has nothing below it yet.
  const walkFrom = status === 'auto-draft' ? null : postId;

  return (
    <Field label={t('editor.document.parent')} id={inputId} help={t('editor.document.parent_help')} error={fieldError(errors, 'parentId')}>
      <div className={styles.group}>
        {parentId !== null ? (
          <p className={styles.chosen}>
            <span>{label}</span>
            <IconButton
              icon={X}
              iconSize={14}
              label={t('editor.document.parent_remove', { title: label })}
              onClick={() => editor.actions.setFields({ parentId: null })}
            />
          </p>
        ) : null}
        <Combobox
          id={inputId}
          placeholder={t(parentId === null ? 'editor.document.parent_none' : 'editor.document.parent_change')}
          loadOptions={async (q, signal) => {
            const below =
              walkFrom === null
                ? new Set<number>()
                : await queryClient.fetchQuery({
                    queryKey: ['posts', 'descendants', postType, lang, walkFrom],
                    staleTime: 30_000,
                    queryFn: ({ signal: s }) => descendantsOf(walkFrom, postType, lang, s),
                  });
            const list = await api.get<List>('/posts', {
              query: {
                type: postType,
                lang,
                status: PARENT_STATUSES,
                search: q.trim() === '' ? undefined : q.trim(),
                orderBy: q.trim() === '' ? 'title' : undefined,
                order: q.trim() === '' ? 'asc' : undefined,
                perPage: 20,
              },
              signal,
            });
            return list.items
              .filter((row) => row.id !== postId && row.id !== parentId && !below.has(row.id))
              .map((row) => ({ value: String(row.id), label: row.title === '' ? t('shell.picker.untitled') : row.title }));
          }}
          onSelect={(option) => {
            const id = Number(option.value);
            setPicked({ id, title: option.label });
            editor.actions.setFields({ parentId: id });
          }}
        />
      </div>
    </Field>
  );
}

function OrderField() {
  const editor = useEditor();
  const t = useT();
  const menuOrder = useDocState((s) => s.fields.menuOrder);
  const errors = useDocState((s) => s.serverErrors);
  // The field may be empty while typing ("" or "-"); the store keeps its number until the field holds one again,
  // and leaving the field empty sets 0. `emptyAt` is the stored value the field was emptied on, so an undo that
  // changes the order shows the new number.
  const [emptyAt, setEmptyAt] = useState<number | null>(null);
  return (
    <Field label={t('editor.document.order')} help={t('editor.document.order_help')} error={fieldError(errors, 'menuOrder')}>
      <NumberInput
        integer
        min={ORDER_MIN}
        max={ORDER_MAX}
        value={emptyAt === menuOrder ? null : menuOrder}
        onChange={(value) => {
          if (value === null) {
            setEmptyAt(menuOrder);
            return;
          }
          setEmptyAt(null);
          editor.actions.setFields({ menuOrder: Math.min(ORDER_MAX, Math.max(ORDER_MIN, value)) }, { coalesce: 'field:menuOrder' });
        }}
        onBlur={() => {
          if (emptyAt === null) return;
          setEmptyAt(null);
          if (menuOrder !== 0) editor.actions.setFields({ menuOrder: 0 });
        }}
      />
    </Field>
  );
}

/** The parent (hierarchical types) and the order. */
export function PageAttributes({ hierarchical }: { hierarchical: boolean }) {
  return (
    <>
      {hierarchical ? <ParentField /> : null}
      <OrderField />
    </>
  );
}
