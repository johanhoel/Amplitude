// The list type and first number of core/list (PLAN 4.5). Both live on the stored list value; the live text
// editor takes them from there when the block is being edited.
import type { ListJSON } from '@folio/shared/richtext';
import { useT } from '../../../app/i18n';
import { Field, NumberInput, RadioGroup } from '../../../ui';
import { useEditor } from '../../store/context';
import { useBlock } from '../../store/selectors';

function isList(value: unknown): value is ListJSON {
  return typeof value === 'object' && value !== null && Array.isArray((value as ListJSON).content);
}

/** The list with another type; nested lists keep theirs. */
export function withListType(list: ListJSON, type: ListJSON['type']): ListJSON {
  const next: ListJSON = { ...list, type };
  if (type === 'bulletList') delete next.attrs;
  return next;
}

/** The list with another first number; 1 is the default and is not stored. */
export function withListStart(list: ListJSON, start: number): ListJSON {
  const next: ListJSON = { ...list };
  if (start === 1) delete next.attrs;
  else next.attrs = { start };
  return next;
}

export function ListInspector({ blockId }: { blockId: string }) {
  const t = useT();
  const editor = useEditor();
  const block = useBlock(blockId);
  const items = block?.attrs['items'];
  if (!isList(items)) return null;
  const start = items.attrs?.start ?? 1;
  return (
    <>
      <RadioGroup
        legend={t('editor.inspector.attr.listType')}
        id={`fo-inspector-${blockId}-type`}
        options={[
          { value: 'bulletList', label: t('editor.inspector.opt.bulletList') },
          { value: 'orderedList', label: t('editor.inspector.opt.orderedList') },
        ]}
        value={items.type}
        onChange={(value) => editor.actions.updateAttrs(blockId, { items: withListType(items, value === 'orderedList' ? 'orderedList' : 'bulletList') })}
      />
      {items.type === 'orderedList' ? (
        <Field label={t('editor.inspector.attr.start')} id={`fo-inspector-${blockId}-start`}>
          <NumberInput
            value={start}
            min={0}
            max={1_000_000}
            integer
            onChange={(n) => {
              if (n === null) return;
              editor.actions.updateAttrs(blockId, { items: withListStart(items, n) }, { coalesce: `field:${blockId}:start` });
            }}
          />
        </Field>
      ) : null}
    </>
  );
}
