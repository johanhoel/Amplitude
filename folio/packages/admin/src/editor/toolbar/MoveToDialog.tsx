// "Move to" (PLAN 12.7, 12.8, WCAG 2.5.7): the dialog that moves blocks without a drag. It lists the containers
// the blocks may go into and the positions in each, with the same rules as a drop (move-targets.ts). The list
// view's row menu opens it too. A modal dialog: focus is trapped and goes back to the menu button on close.
import { useId, useMemo, useState, type FormEvent } from 'react';
import { useT, type Translate } from '../../app/i18n';
import { Button, Field, Modal, Select, useAnnounce, type SelectOption } from '../../ui';
import { blockTitleKey } from '../canvas/BlockShell';
import { useEditor } from '../store/context';
import type { Editor } from '../store/editor';
import { getAncestors, getChildren, getIndex } from '../store/selectors';
import { moveTargets, type MoveTarget } from './move-targets';

/** "Columns 2 › Column 1": the titles from the top of the page down to the container, numbered among siblings. */
export function containerLabel(editor: Editor, t: Translate, id: string): string {
  if (id === 'root') return t('editor.move_to.page');
  const s = editor.doc.getState();
  const chain = [...getAncestors(s, id).reverse(), id];
  return chain
    .map((part) => {
      const title = t(blockTitleKey(editor, s.byId[part]?.type));
      const siblings = getChildren(s, s.parentOf[part] ?? 'root');
      return siblings.length > 1 ? t('editor.move_to.numbered', { block: title, n: getIndex(s, part) + 1 }) : title;
    })
    .join(' › ');
}

/** "2: before Heading", "4: at the end". */
export function positionLabel(editor: Editor, t: Translate, parentId: string, index: number): string {
  const s = editor.doc.getState();
  const kids = getChildren(s, parentId);
  const next = kids[index];
  if (next === undefined) {
    return kids.length === 0 ? t('editor.move_to.only') : t('editor.move_to.at_end', { n: index + 1 });
  }
  return t('editor.move_to.before', { n: index + 1, block: t(blockTitleKey(editor, s.byId[next]?.type)) });
}

export interface MoveToDialogProps {
  /** Sibling blocks to move, in order. */
  ids: readonly string[];
  onClose(): void;
}

export function MoveToDialog({ ids, onClose }: MoveToDialogProps) {
  const editor = useEditor();
  const t = useT();
  const announce = useAnnounce();
  const formId = useId();
  const targets = useMemo<MoveTarget[]>(() => moveTargets(editor.doc.getState(), editor.registry, ids), [editor, ids]);
  const s = editor.doc.getState();
  const firstType = s.byId[ids[0] ?? '']?.type;
  const name = ids.length > 1 ? t('editor.toolbar.blocks', { count: ids.length }) : t(blockTitleKey(editor, firstType));
  const current = s.parentOf[ids[0] ?? ''] ?? 'root';
  const initial = targets.find((tg) => tg.parentId === current) ?? targets[0];
  const [parentId, setParentId] = useState(initial?.parentId ?? '');
  const target = targets.find((tg) => tg.parentId === parentId);
  const [index, setIndex] = useState<number>(initial?.positions[0] ?? 0);
  const position = target?.positions.includes(index) ? index : (target?.positions[0] ?? 0);

  const parentOptions: SelectOption[] = targets.map((tg) => ({ value: tg.parentId, label: containerLabel(editor, t, tg.parentId) }));
  const positionOptions: SelectOption[] = (target?.positions ?? []).map((i) => ({
    value: String(i),
    label: positionLabel(editor, t, parentId, i),
  }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (target === undefined) return;
    const where = containerLabel(editor, t, parentId);
    onClose();
    const r = editor.actions.moveBlocks([...ids], { parentId, index: position });
    if (!r.ok) return;
    const after = editor.doc.getState();
    const kids = getChildren(after, parentId);
    editor.ui.getState().selectBlocks(r.ids, { focus: true });
    announce(t('editor.move_to.done', { block: name, position: kids.indexOf(r.ids[0] as string) + 1, total: kids.length, parent: where }));
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={t('editor.move_to.title', { block: name })}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            {t('editor.move_to.cancel')}
          </Button>
          <Button type="submit" variant="primary" form={formId} disabled={target === undefined}>
            {t('editor.move_to.move')}
          </Button>
        </>
      }
    >
      {targets.length === 0 ? (
        <p>{t('editor.move_to.nowhere', { block: name })}</p>
      ) : (
        <form id={formId} onSubmit={submit} noValidate>
          <Field label={t('editor.move_to.container')}>
            <Select
              value={parentId}
              options={parentOptions}
              onChange={(event) => {
                setParentId(event.target.value);
                const next = targets.find((tg) => tg.parentId === event.target.value);
                setIndex(next?.positions[0] ?? 0);
              }}
            />
          </Field>
          <Field label={t('editor.move_to.position')}>
            <Select value={String(position)} options={positionOptions} onChange={(event) => setIndex(Number(event.target.value))} />
          </Field>
        </form>
      )}
    </Modal>
  );
}
