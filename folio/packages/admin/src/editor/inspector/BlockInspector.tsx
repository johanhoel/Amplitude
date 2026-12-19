// The Block tab of the inspector (PLAN 12.8): the block's name and description, the alt text notice, then the
// edit module's Inspector (or, for a module without one, the core controls and fields of core/), then the style
// panels from `supports` with Advanced last. Plugin blocks get a SchemaInspector over their `fields`.
import { useMemo } from 'react';
import { useT } from '../../app/i18n';
import { Button, Notice, PanelBody, iconFor } from '../../ui';
import { blockTitleKey } from '../canvas/BlockShell';
import { Glyph } from '../inserter/BlockItem';
import { useEditor } from '../store/context';
import { useBlock, useBlockDef, useSelection } from '../store/selectors';
import { missingAltCount } from './alt-text';
import { CORE_CONTROLS, CORE_FIELDS } from './core';
import { BlockPanelScope, useEditProps } from './edit-props';
import { focusInspectorField, useInspectorFocus } from './focus';
import styles from './Inspector.module.css';
import { SchemaInspector } from './SchemaInspector';
import { StylePanels } from './StylePanels';

/** The block the Block tab shows: the one being typed in, or the anchor of a one-block selection. */
export function useInspectedBlock(): { id: string | null; count: number } {
  const selection = useSelection();
  if (selection.kind === 'text') return { id: selection.id, count: 1 };
  if (selection.kind === 'blocks') return { id: selection.ids.length === 1 ? selection.anchor : null, count: selection.ids.length };
  return { id: null, count: 0 };
}

/** The edit module's own Inspector. */
function ModuleInspector({ blockId }: { blockId: string }) {
  const editor = useEditor();
  const props = useEditProps(blockId);
  if (props === null) return null;
  const Inspector = editor.modules[props.block.type]?.Inspector;
  return Inspector ? <Inspector {...props} /> : null;
}

/** The first field of a block that lacks alt text: 'alt', or 'items.<n>.alt' in a gallery. */
export function firstMissingAltField(attrs: Readonly<Record<string, unknown>>, type: string): string {
  if (type !== 'core/gallery' || !Array.isArray(attrs['items'])) return 'alt';
  const index = attrs['items'].findIndex((item) => {
    const alt = typeof item === 'object' && item !== null ? (item as Record<string, unknown>)['alt'] : undefined;
    return typeof alt !== 'string' || alt.trim() === '';
  });
  return `items.${Math.max(0, index)}.alt`;
}

function BlockPanels({ blockId }: { blockId: string }) {
  const t = useT();
  const editor = useEditor();
  const block = useBlock(blockId);
  const def = useBlockDef(block?.type);
  const headingId = `fo-inspector-${blockId}-heading`;
  useInspectorFocus(blockId, headingId);
  const defaults = useMemo(() => def?.defaults() ?? {}, [def]);
  if (block === undefined) return null;

  const icon = iconFor(def?.icon);
  const missing = missingAltCount(block);
  const hasModuleInspector = editor.modules[block.type]?.Inspector !== undefined;
  const Control = hasModuleInspector ? undefined : CORE_CONTROLS[block.type];
  const fields = hasModuleInspector ? undefined : (CORE_FIELDS[block.type] ?? (def?.fields ? { fields: def.fields } : undefined));
  const hasSettings = hasModuleInspector || Control !== undefined || (fields !== undefined && Object.keys(fields.fields).length > 0);

  return (
    <BlockPanelScope id={blockId}>
      <div className={styles.blockHeader}>
        <span className={styles.blockIcon} aria-hidden="true">
          {icon ? <Glyph icon={icon} size={20} /> : null}
        </span>
        <h2 id={headingId} className={styles.blockTitle} tabIndex={-1}>
          {t(blockTitleKey(editor, block.type))}
        </h2>
        {def?.description ? <p className={styles.blockDescription}>{t(def.description)}</p> : null}
        {def === undefined ? <p className={styles.blockDescription}>{t('editor.inspector.unknown')}</p> : null}
      </div>
      {missing > 0 ? (
        <Notice level="warning" className={styles.notice} title={t('editor.inspector.alt_missing', { count: missing })}>
          <p>{t('editor.publish.alt_help')}</p>
          <Button size="small" onClick={() => focusInspectorField(editor, blockId, firstMissingAltField(block.attrs, block.type))}>
            {t('editor.inspector.alt_add')}
          </Button>
        </Notice>
      ) : null}
      {hasSettings ? (
        <PanelBody title={t('editor.inspector.panel.settings')}>
          <div className={styles.stack}>
            {hasModuleInspector ? <ModuleInspector blockId={blockId} /> : null}
            {Control ? <Control blockId={blockId} /> : null}
            {fields !== undefined ? (
              <SchemaInspector
                blockId={blockId}
                fields={fields.fields}
                defaults={defaults}
                {...(fields.codecs ? { codecs: fields.codecs } : {})}
                {...(fields.adjust ? { adjust: fields.adjust } : {})}
              />
            ) : null}
          </div>
        </PanelBody>
      ) : null}
      <StylePanels blockId={blockId} supports={def?.supports} />
    </BlockPanelScope>
  );
}

/** The Block tab: one block's panels, or a line saying why there are none. */
export function BlockInspector() {
  const t = useT();
  const { id, count } = useInspectedBlock();
  if (id !== null) return <BlockPanels key={id} blockId={id} />;
  return <p className={styles.message}>{count > 1 ? t('editor.inspector.multiple', { count }) : t('editor.inspector.none')}</p>;
}
