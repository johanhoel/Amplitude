// The column count and width presets of core/columns (PLAN 4.5). The count goes through setColumnsCount, which
// adds empty columns or folds the content of removed ones into the last one that stays.
import { useT } from '../../../app/i18n';
import { Field, NumberInput, RadioGroup, useAnnounce } from '../../../ui';
import { useEditor } from '../../store/context';
import { getChildren, useBlock, useDocState } from '../../store/selectors';

/** Width presets by column count, as fr ratios. */
export const RATIO_PRESETS: Readonly<Record<number, readonly (readonly number[])[]>> = {
  2: [
    [1, 1],
    [1, 2],
    [2, 1],
    [1, 3],
    [3, 1],
  ],
  3: [
    [1, 1, 1],
    [1, 2, 1],
    [2, 1, 1],
    [1, 1, 2],
  ],
  4: [[1, 1, 1, 1]],
};

/** '1:2' for [1, 2]. */
export function ratioValue(ratios: readonly number[]): string {
  return ratios.join(':');
}

/** "33% / 67%" for [1, 2]. */
export function ratioPercentages(ratios: readonly number[]): string {
  const total = ratios.reduce((sum, r) => sum + r, 0);
  return ratios.map((r) => `${Math.round((r / total) * 100)}%`).join(' / ');
}

export function ColumnsInspector({ blockId }: { blockId: string }) {
  const t = useT();
  const editor = useEditor();
  const announce = useAnnounce();
  const block = useBlock(blockId);
  const count = useDocState((s) => getChildren(s, blockId).length);
  if (block === undefined) return null;
  const def = editor.registry.get(block.type);
  const min = def?.container?.minChildren ?? 2;
  const max = def?.container?.maxChildren ?? 4;
  const stored = Array.isArray(block.attrs['ratios']) ? (block.attrs['ratios'] as number[]) : [];
  const ratios = stored.length === count ? stored : Array.from({ length: count }, () => 1);
  const presets = RATIO_PRESETS[count] ?? [];
  const current = ratioValue(ratios);
  const options = presets.map((preset) => ({ value: ratioValue(preset), label: ratioPercentages(preset) }));
  if (!options.some((o) => o.value === current)) options.push({ value: current, label: ratioPercentages(ratios) });

  return (
    <>
      <Field label={t('editor.inspector.attr.columnCount')} help={t('editor.inspector.help.column_count')} id={`fo-inspector-${blockId}-count`}>
        <NumberInput
          value={count}
          min={min}
          max={max}
          integer
          onChange={(n) => {
            if (n === null) return;
            editor.actions.setColumnsCount(blockId, n);
            const after = getChildren(editor.doc.getState(), blockId).length;
            if (after !== count) announce(t('editor.inspector.columns_changed', { count: after }));
          }}
        />
      </Field>
      {options.length > 1 ? (
        <RadioGroup
          legend={t('editor.inspector.attr.ratios')}
          options={options}
          value={current}
          onChange={(value) => {
            const next = value.split(':').map(Number);
            editor.actions.updateAttrs(blockId, { ratios: next });
          }}
        />
      ) : null}
    </>
  );
}
