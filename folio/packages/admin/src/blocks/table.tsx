// core/table (PLAN 4.5): a table whose cells are rich text fields (`rows.<row>.<column>`), with the caption shown
// while the block is selected or when it has text. The toolbar adds and removes rows and columns at the cell
// being edited (else at the end) and aligns that column; header row, header column, footer and stripes are
// block settings.
import type { TableAttrs } from '@folio/shared/blocks';
import type { Inline } from '@folio/shared/richtext';
import { AlignCenter, AlignLeft, AlignRight, Table } from 'lucide-react';
import { useEffect } from 'react';
import type { BlockEditProps } from '../editor/api';
import { useEditor } from '../editor/store/context';
import { useEditingAttr } from '../editor/store/selectors';
import { MENU_SEPARATOR, MenuButton, useAnnounce, type MenuEntry } from '../ui';
import { defineModule, isActive, useAttrs, useRootProps } from './common';

export const TABLE_MAX_ROWS = 200;
export const TABLE_MAX_COLUMNS = 20;

type Align = TableAttrs['colAlign'][number];

/** The cell each table block last edited, so the toolbar acts where the person was typing. */
const lastCell = new Map<string, { row: number; col: number }>();

/** `rows.2.1` as {row: 2, col: 1}. */
export function cellOf(attr: string | null): { row: number; col: number } | null {
  const m = attr === null ? null : /^rows\.(\d+)\.(\d+)$/.exec(attr);
  return m === null ? null : { row: Number(m[1]), col: Number(m[2]) };
}

function emptyRow(cols: number): Inline[] {
  return Array.from({ length: cols }, () => []);
}

/** Table edits as pure functions over the attributes (tested on their own). */
export const tableOps = {
  insertRow(a: Pick<TableAttrs, 'rows'>, at: number): Partial<TableAttrs> | null {
    if (a.rows.length >= TABLE_MAX_ROWS) return null;
    const rows = [...a.rows];
    rows.splice(Math.min(Math.max(0, at), rows.length), 0, emptyRow(rows[0]?.length ?? 1));
    return { rows };
  },
  removeRow(a: Pick<TableAttrs, 'rows'>, row: number): Partial<TableAttrs> | null {
    if (a.rows.length <= 1 || row < 0 || row >= a.rows.length) return null;
    return { rows: a.rows.filter((_r, i) => i !== row) };
  },
  insertColumn(a: Pick<TableAttrs, 'rows' | 'colAlign'>, at: number): Partial<TableAttrs> | null {
    const cols = a.rows[0]?.length ?? 0;
    if (cols >= TABLE_MAX_COLUMNS) return null;
    const pos = Math.min(Math.max(0, at), cols);
    const rows = a.rows.map((r) => [...r.slice(0, pos), [], ...r.slice(pos)]);
    const colAlign = [...a.colAlign];
    if (colAlign.length > pos) colAlign.splice(pos, 0, 'start');
    return { rows, colAlign };
  },
  removeColumn(a: Pick<TableAttrs, 'rows' | 'colAlign'>, col: number): Partial<TableAttrs> | null {
    const cols = a.rows[0]?.length ?? 0;
    if (cols <= 1 || col < 0 || col >= cols) return null;
    return { rows: a.rows.map((r) => r.filter((_c, i) => i !== col)), colAlign: a.colAlign.filter((_x, i) => i !== col) };
  },
  alignColumn(a: Pick<TableAttrs, 'rows' | 'colAlign'>, col: number, align: Align): Partial<TableAttrs> {
    const cols = a.rows[0]?.length ?? 0;
    const colAlign: Align[] = Array.from({ length: Math.max(cols, a.colAlign.length) }, (_x, i) => a.colAlign[i] ?? 'start');
    colAlign[col] = align;
    while (colAlign.length > 0 && colAlign[colAlign.length - 1] === 'start') colAlign.pop();
    return { colAlign };
  },
};

function TableToolbar(p: BlockEditProps<TableAttrs>) {
  const a = useAttrs(p);
  const editor = useEditor();
  const announce = useAnnounce();
  const { t } = p.ctx;
  const rows = a.rows.length;
  const cols = a.rows[0]?.length ?? 1;
  const at = lastCell.get(p.block.id) ?? { row: rows - 1, col: cols - 1 };
  const row = Math.min(at.row, rows - 1);
  const col = Math.min(at.col, cols - 1);
  const apply = (patch: Partial<TableAttrs> | null, message: string) => {
    if (patch === null) return;
    // The live text editor writes to a cell path; it stops before the cells move.
    if (editor.ui.getState().editingText?.id === p.block.id) editor.ui.getState().stopTextEditing({ selectBlock: true });
    p.setAttrs(patch);
    announce(message);
  };
  const align = a.colAlign[col] ?? 'start';
  const alignItem = (value: Align, key: string, icon: typeof AlignLeft): MenuEntry => ({
    id: `align-${value}`,
    label: t(key),
    icon,
    checked: align === value,
    onSelect: () => apply(tableOps.alignColumn(a, col, value), t(key)),
  });
  const items: MenuEntry[] = [
    { id: 'row-before', label: t('blocks.table.row_before'), disabled: rows >= TABLE_MAX_ROWS, onSelect: () => apply(tableOps.insertRow(a, row), t('blocks.table.row_added')) },
    { id: 'row-after', label: t('blocks.table.row_after'), disabled: rows >= TABLE_MAX_ROWS, onSelect: () => apply(tableOps.insertRow(a, row + 1), t('blocks.table.row_added')) },
    { id: 'row-remove', label: t('blocks.table.row_remove'), danger: true, disabled: rows <= 1, onSelect: () => apply(tableOps.removeRow(a, row), t('blocks.table.row_removed')) },
    MENU_SEPARATOR,
    { id: 'col-before', label: t('blocks.table.column_before'), disabled: cols >= TABLE_MAX_COLUMNS, onSelect: () => apply(tableOps.insertColumn(a, col), t('blocks.table.column_added')) },
    { id: 'col-after', label: t('blocks.table.column_after'), disabled: cols >= TABLE_MAX_COLUMNS, onSelect: () => apply(tableOps.insertColumn(a, col + 1), t('blocks.table.column_added')) },
    { id: 'col-remove', label: t('blocks.table.column_remove'), danger: true, disabled: cols <= 1, onSelect: () => apply(tableOps.removeColumn(a, col), t('blocks.table.column_removed')) },
    MENU_SEPARATOR,
    alignItem('start', 'blocks.table.align_start', AlignLeft),
    alignItem('center', 'blocks.table.align_center', AlignCenter),
    alignItem('end', 'blocks.table.align_end', AlignRight),
  ];
  return <MenuButton label={t('blocks.table.edit_menu', { row: row + 1, column: col + 1 })} icon={Table} iconOnly size="small" items={items} />;
}

export const tableEdit = defineModule<TableAttrs>({
  type: 'core/table',
  Edit(p) {
    const a = useAttrs(p);
    const root = useRootProps(p, a, { class: [a.striped ? 'fo-table-striped' : null] });
    const id = p.block.id;
    const editingAttr = useEditingAttr(id);
    useEffect(() => {
      const cell = cellOf(editingAttr);
      if (cell !== null) lastCell.set(id, cell);
    }, [id, editingAttr]);
    useEffect(() => () => void lastCell.delete(id), [id]);
    const { RichText } = p;
    const rows = a.rows;
    const head = a.headRow && rows.length > 0;
    const bodyStart = head ? 1 : 0;
    const foot = a.footRow && rows.length > bodyStart;
    const bodyEnd = foot ? rows.length - 1 : rows.length;
    const row = (r: number, kind: 'head' | 'body' | 'foot') => (
      <tr key={r}>
        {(rows[r] ?? []).map((_cell, c) => {
          const th = kind === 'head' || (c === 0 && a.headCol);
          const align = a.colAlign[c];
          return (
            <RichText
              key={c}
              attr={`rows.${r}.${c}` as keyof TableAttrs & string}
              tag={th ? 'th' : 'td'}
              {...(align === 'center' || align === 'end' ? { className: `fo-ta-${align}` } : {})}
            />
          );
        })}
      </tr>
    );
    const body: number[] = [];
    for (let r = bodyStart; r < bodyEnd; r++) body.push(r);
    return (
      <figure {...root}>
        <table>
          {a.caption.length > 0 || isActive(p) ? <RichText attr="caption" tag="caption" /> : null}
          {head ? <thead>{row(0, 'head')}</thead> : null}
          {body.length > 0 ? <tbody>{body.map((r) => row(r, 'body'))}</tbody> : null}
          {foot ? <tfoot>{row(rows.length - 1, 'foot')}</tfoot> : null}
        </table>
      </figure>
    );
  },
  Toolbar(p) {
    return <TableToolbar {...p} />;
  },
});
