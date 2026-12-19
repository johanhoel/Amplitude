// The grid field (PLAN 9.5): rows and columns of short text, at most 500 x 30. Cells of kind 'inline' hold rich
// text; here they are edited as plain text, and a cell nobody touches keeps its marks.
import { FIELD_LIMITS, type FieldSchema } from '@folio/shared/fields';
import { textOf, type Inline } from '@folio/shared/richtext';
import { Minus, Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '../Button';
import { FieldSet } from '../Field';
import fieldStyles from '../Field.module.css';
import { useFormContext } from './context';
import styles from './SchemaForm.module.css';

type GridSchema = Extract<FieldSchema, { type: 'grid' }>;
type Cell = string | Inline;

export interface GridFieldProps {
  id: string;
  field: GridSchema;
  label: ReactNode;
  help: string | undefined;
  error: string | null;
  value: unknown;
  onChange(value: Cell[][]): void;
}

function asGrid(value: unknown): Cell[][] {
  if (!Array.isArray(value)) return [];
  return value.map((row: unknown) => (Array.isArray(row) ? (row as Cell[]) : []));
}

function cellText(cell: Cell | undefined): string {
  if (cell === undefined) return '';
  return typeof cell === 'string' ? cell : textOf(cell);
}

export function GridField({ id, field, label, help, error, value, onChange }: GridFieldProps) {
  const ctx = useFormContext();
  const grid = asGrid(value);
  const rows = grid.length;
  const cols = Math.max(0, ...grid.map((row) => row.length));
  const maxRows = Math.min(field.maxRows ?? FIELD_LIMITS.gridRows, FIELD_LIMITS.gridRows);
  const maxCols = Math.min(field.maxCols ?? FIELD_LIMITS.gridCols, FIELD_LIMITS.gridCols);
  const disabled = ctx.disabled || field.readOnly;
  const empty: Cell = field.cell === 'inline' ? [] : '';

  const setCell = (r: number, c: number, text: string) => {
    const cell: Cell = field.cell === 'inline' ? (text === '' ? [] : [{ type: 'text', text }]) : text;
    onChange(grid.map((row, i) => (i === r ? Array.from({ length: Math.max(cols, row.length) }, (_, j) => (j === c ? cell : (row[j] ?? empty))) : row)));
  };
  const addRow = () => onChange([...grid, Array.from({ length: Math.max(cols, 1) }, () => empty)]);
  const removeRow = () => onChange(grid.slice(0, -1));
  const addCol = () => onChange((rows === 0 ? [[]] : grid).map((row) => [...row, empty]));
  const removeCol = () => onChange(grid.map((row) => row.slice(0, cols - 1)));

  return (
    <FieldSet id={id} legend={label} help={help} error={error} required={field.required}>
      {rows > 0 && cols > 0 ? (
        <div className={styles.gridScroll}>
          <table className={styles.gridTable}>
            <tbody>
              {grid.map((row, r) => (
                <tr key={r}>
                  {Array.from({ length: cols }, (_, c) => (
                    <td key={c}>
                      <input
                        type="text"
                        className={[fieldStyles.input, field.headerRow && r === 0 ? styles.gridHeader : ''].filter(Boolean).join(' ')}
                        value={cellText(row[c])}
                        disabled={disabled}
                        aria-label={
                          field.headerRow && r === 0
                            ? ctx.adminT('shell.grid.header_cell', { col: c + 1 })
                            : ctx.adminT('shell.grid.cell', { row: field.headerRow ? r : r + 1, col: c + 1 })
                        }
                        onChange={(event) => setCell(r, c, event.target.value)}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className={styles.repeaterEmpty}>{ctx.adminT('shell.grid.empty')}</p>
      )}
      <div className={styles.gridActions}>
        <Button size="small" disabled={disabled || rows >= maxRows} onClick={addRow}>
          <Plus size={16} aria-hidden="true" focusable="false" />
          {ctx.adminT('shell.grid.add_row')}
        </Button>
        <Button size="small" disabled={disabled || rows === 0} onClick={removeRow}>
          <Minus size={16} aria-hidden="true" focusable="false" />
          {ctx.adminT('shell.grid.remove_row')}
        </Button>
        <Button size="small" disabled={disabled || cols >= maxCols} onClick={addCol}>
          <Plus size={16} aria-hidden="true" focusable="false" />
          {ctx.adminT('shell.grid.add_column')}
        </Button>
        <Button size="small" disabled={disabled || cols === 0} onClick={removeCol}>
          <Minus size={16} aria-hidden="true" focusable="false" />
          {ctx.adminT('shell.grid.remove_column')}
        </Button>
      </div>
    </FieldSet>
  );
}
