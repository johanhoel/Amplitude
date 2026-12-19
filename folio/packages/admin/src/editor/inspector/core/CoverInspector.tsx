// The focal point of core/cover (PLAN 13.6): "From the image" uses the media item's own focal point; "Custom"
// stores the block's own, set here as two percentages so it needs no dragging.
import { useT } from '../../../app/i18n';
import { Field, NumberInput, RadioGroup } from '../../../ui';
import { useEditor } from '../../store/context';
import { useBlock } from '../../store/selectors';
import styles from '../Inspector.module.css';

interface Focal {
  x: number;
  y: number;
}

function focalOf(value: unknown): Focal | null {
  if (typeof value !== 'object' || value === null) return null;
  const { x, y } = value as Record<string, unknown>;
  return typeof x === 'number' && typeof y === 'number' ? { x, y } : null;
}

/** A percentage from the inspector as the stored 0..1 value, clamped. */
export function focalUnit(percent: number): number {
  return Math.round(Math.max(0, Math.min(100, percent))) / 100;
}

export function CoverInspector({ blockId }: { blockId: string }) {
  const t = useT();
  const editor = useEditor();
  const block = useBlock(blockId);
  if (block === undefined) return null;
  const focal = focalOf(block.attrs['focal']);
  const set = (next: Focal | null, coalesce?: string) =>
    editor.actions.updateAttrs(blockId, { focal: next }, coalesce === undefined ? {} : { coalesce });
  return (
    <>
      <RadioGroup
        legend={t('editor.inspector.attr.focal')}
        id={`fo-inspector-${blockId}-focal`}
        options={[
          { value: 'media', label: t('editor.inspector.opt.focal_media') },
          { value: 'custom', label: t('editor.inspector.opt.focal_custom') },
        ]}
        value={focal === null ? 'media' : 'custom'}
        onChange={(value) => set(value === 'custom' ? { x: 0.5, y: 0.5 } : null)}
      />
      {focal !== null ? (
        <div className={styles.pair}>
          <Field label={t('editor.inspector.attr.focalX')} id={`fo-inspector-${blockId}-focal-x`}>
            <NumberInput
              value={Math.round(focal.x * 100)}
              min={0}
              max={100}
              integer
              unit="%"
              onChange={(n) => n !== null && set({ ...focal, x: focalUnit(n) }, `field:${blockId}:focal`)}
            />
          </Field>
          <Field label={t('editor.inspector.attr.focalY')} id={`fo-inspector-${blockId}-focal-y`}>
            <NumberInput
              value={Math.round(focal.y * 100)}
              min={0}
              max={100}
              integer
              unit="%"
              onChange={(n) => n !== null && set({ ...focal, y: focalUnit(n) }, `field:${blockId}:focal`)}
            />
          </Field>
        </div>
      ) : null}
    </>
  );
}
