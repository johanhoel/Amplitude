import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../app/i18n';
import { AdminLink } from './AdminLink';
import { Button } from './Button';
import styles from './ListTable.module.css';
import { useAnnounce } from './LiveRegion';
import { Pagination } from './Pagination';
import { SearchBox } from './SearchBox';
import { Select } from './Select';
import { Spinner } from './Spinner';

export type RowId = number | string;

export interface ListColumn<Row> {
  key: string;
  /** Translated header text. */
  label: string;
  /** The header becomes a button with aria-sort (13.11). */
  sortable?: boolean;
  /** The column that holds the row title and the row actions. One per table. */
  primary?: boolean;
  /** The cell; default the row's value at `key` as text. */
  render?(row: Row): ReactNode;
}

export interface ListRowAction {
  id: string;
  label: string;
  /** An admin path; otherwise onSelect runs. */
  href?: string;
  onSelect?(): void;
  danger?: boolean;
}

export interface ListBulkAction {
  id: string;
  label: string;
  danger?: boolean;
}

/** A status view above the table: "All (12) | Drafts (3)". */
export interface ListView {
  id: string;
  label: string;
  count?: number;
}

export interface ListSort {
  key: string;
  dir: 'asc' | 'desc';
}

export interface ListTableProps<Row extends { id: RowId }> {
  /** The table caption, also the accessible name. */
  caption: string;
  columns: readonly ListColumn<Row>[];
  rows: readonly Row[];
  /** Pagination over `{items, total, page, perPage}` lists (PLAN 7.1). */
  total: number;
  page: number;
  perPage: number;
  onPage(page: number): void;
  sort?: ListSort;
  onSort?(sort: ListSort): void;
  search?: string;
  onSearch?(search: string): void;
  views?: readonly ListView[];
  view?: string;
  onView?(view: string): void;
  /** Filter controls shown next to the search field. */
  filters?: ReactNode;
  /** Row checkboxes and the bulk menu show when this has entries (13.4). */
  bulkActions?: readonly ListBulkAction[];
  onBulk?(action: string, ids: RowId[]): void;
  /** Row actions, shown on hover and focus under the primary column. */
  rowActions?(row: Row): ListRowAction[];
  /** Shown when there are no rows. */
  emptyText?: string;
  loading?: boolean;
}

/** The most ids one bulk request takes (13.4). */
export const BULK_MAX_IDS = 500;

const ARIA_SORT = { asc: 'ascending', desc: 'descending' } as const;

function cellText(row: object, key: string): string {
  const value: unknown = (row as Record<string, unknown>)[key];
  if (value === null || value === undefined) return '';
  return typeof value === 'object' ? '' : String(value);
}

/** A checkbox whose indeterminate state follows a prop (it has no HTML attribute). */
function SelectAll({ checked, indeterminate, label, onChange }: { checked: boolean; indeterminate: boolean; label: string; onChange(checked: boolean): void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <label className={styles.checkTarget}>
      <input
        ref={ref}
        type="checkbox"
        className={styles.check}
        checked={checked}
        aria-checked={indeterminate ? 'mixed' : checked}
        aria-label={label}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

/**
 * Lists with sort, search, filters, bulk and row actions, pagination and an empty state; cards under 600 px
 * (PLAN 13.1, 13.4). The screen owns the query: ListTable calls onPage, onSort, onSearch, onView and onBulk and shows
 * the rows it is given. Sorting, selection and bulk results are announced through the live region (13.11).
 */
export function ListTable<Row extends { id: RowId }>({
  caption,
  columns,
  rows,
  total,
  page,
  perPage,
  onPage,
  sort,
  onSort,
  search,
  onSearch,
  views,
  view,
  onView,
  filters,
  bulkActions,
  onBulk,
  rowActions,
  emptyText,
  loading = false,
}: ListTableProps<Row>) {
  const { t } = useI18n();
  const announce = useAnnounce();
  const base = `fo-list-${useId()}`;
  const selectable = (bulkActions?.length ?? 0) > 0;
  const primaryKey = (columns.find((c) => c.primary) ?? columns[0])?.key;
  const [selected, setSelected] = useState<ReadonlySet<RowId>>(new Set());
  const [bulkAction, setBulkAction] = useState('');

  // A new page, view, search or sort starts with nothing selected.
  const listKey = `${page}|${view ?? ''}|${search ?? ''}|${sort?.key ?? ''}|${sort?.dir ?? ''}`;
  const [shownKey, setShownKey] = useState(listKey);
  if (shownKey !== listKey) {
    setShownKey(listKey);
    setSelected(new Set());
  }

  const selectedIds = rows.filter((r) => selected.has(r.id)).map((r) => r.id);
  const allSelected = rows.length > 0 && selectedIds.length === rows.length;
  const someSelected = selectedIds.length > 0 && !allSelected;

  const changeSelection = (next: Set<RowId>) => {
    setSelected(next);
    announce(t('shell.list.selected', { count: next.size }));
  };

  const toggleRow = (id: RowId, on: boolean) => {
    const next = new Set(selectedIds);
    if (on) next.add(id);
    else next.delete(id);
    changeSelection(next);
  };

  const sortBy = (column: ListColumn<Row>) => {
    if (!onSort) return;
    const dir: ListSort['dir'] = sort?.key === column.key && sort.dir === 'asc' ? 'desc' : 'asc';
    onSort({ key: column.key, dir });
    // i18n-keys: shell.list.sorted_asc shell.list.sorted_desc
    announce(t(`shell.list.sorted_${dir}`, { column: column.label }));
  };

  const applyBulk = () => {
    if (!onBulk || bulkAction === '' || selectedIds.length === 0) return;
    onBulk(bulkAction, selectedIds.slice(0, BULK_MAX_IDS));
    setSelected(new Set());
    setBulkAction('');
  };

  const chosenBulk = bulkActions?.find((a) => a.id === bulkAction);
  const colCount = columns.length + (selectable ? 1 : 0);
  const showToolbar = selectable || filters !== undefined || onSearch !== undefined;

  return (
    <div className={styles.list}>
      {views && views.length > 0 ? (
        <nav className={styles.views} aria-label={t('shell.list.views', { caption })}>
          <ul>
            {views.map((v) => (
              <li key={v.id}>
                <button type="button" className={styles.view} aria-pressed={(view ?? views[0]?.id) === v.id} onClick={() => onView?.(v.id)}>
                  {v.count === undefined ? v.label : t('shell.list.view_count', { view: v.label, count: v.count })}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}

      {showToolbar ? (
        <div className={styles.toolbar}>
          {selectable ? (
            <div className={styles.bulk}>
              <Select
                aria-label={t('shell.list.bulk_label')}
                value={bulkAction}
                placeholder={t('shell.list.bulk_placeholder')}
                options={(bulkActions ?? []).map((a) => ({ value: a.id, label: a.label }))}
                onChange={(event) => setBulkAction(event.target.value)}
              />
              <Button
                size="small"
                variant={chosenBulk?.danger ? 'danger' : 'secondary'}
                disabled={bulkAction === '' || selectedIds.length === 0}
                onClick={applyBulk}
              >
                {t('shell.list.bulk_apply')}
              </Button>
              <span className={styles.selectedCount}>
                {selectedIds.length > 0 ? t('shell.list.selected', { count: selectedIds.length }) : null}
              </span>
            </div>
          ) : null}
          {filters ? <div className={styles.filters}>{filters}</div> : null}
          {onSearch ? (
            <SearchBox className={styles.search} label={t('shell.list.search', { caption })} value={search ?? ''} onChange={onSearch} />
          ) : null}
        </div>
      ) : null}

      <div className={styles.scroll} aria-busy={loading || undefined}>
        <table className={styles.table}>
          <caption className="fo-visually-hidden">{caption}</caption>
          <thead>
            <tr>
              {selectable ? (
                <td className={styles.checkCell}>
                  <SelectAll
                    checked={allSelected}
                    indeterminate={someSelected}
                    label={t('shell.list.select_all')}
                    onChange={(on) => changeSelection(on ? new Set(rows.map((r) => r.id)) : new Set())}
                  />
                </td>
              ) : null}
              {columns.map((column) => {
                const active = sort?.key === column.key ? sort.dir : undefined;
                const canSort = column.sortable === true && onSort !== undefined;
                const Icon = active === 'asc' ? ArrowUp : active === 'desc' ? ArrowDown : ArrowUpDown;
                return (
                  <th
                    key={column.key}
                    scope="col"
                    className={column.primary ? styles.primaryHead : undefined}
                    aria-sort={canSort ? (active ? ARIA_SORT[active] : 'none') : undefined}
                  >
                    {canSort ? (
                      <button type="button" className={styles.sortButton} onClick={() => sortBy(column)}>
                        {column.label}
                        <Icon size={14} aria-hidden="true" focusable="false" className={active ? undefined : styles.sortIdle} />
                      </button>
                    ) : (
                      column.label
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={colCount} className={styles.emptyCell}>
                  {loading ? <Spinner /> : (emptyText ?? t('shell.list.empty'))}
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                const titleId = `${base}-title-${String(row.id)}`;
                const isSelected = selected.has(row.id);
                const actions = rowActions?.(row) ?? [];
                return (
                  <tr key={row.id} className={isSelected ? styles.selected : undefined}>
                    {selectable ? (
                      <td className={styles.checkCell}>
                        {/* The label only widens the target to 24x24 (13.11); the name comes from the row title. */}
                        <label className={styles.checkTarget}>
                          <input
                            type="checkbox"
                            className={styles.check}
                            checked={isSelected}
                            aria-labelledby={`${base}-select ${titleId}`}
                            onChange={(event) => toggleRow(row.id, event.target.checked)}
                          />
                        </label>
                      </td>
                    ) : null}
                    {columns.map((column) => {
                      const content = column.render ? column.render(row) : cellText(row, column.key);
                      if (column.key !== primaryKey) {
                        return (
                          <td key={column.key} data-label={column.label}>
                            {content}
                          </td>
                        );
                      }
                      return (
                        <th key={column.key} scope="row" className={styles.primary} data-label={column.label}>
                          <span id={titleId} className={styles.title}>
                            {content}
                          </span>
                          {actions.length > 0 ? (
                            <ul className={styles.rowActions} aria-label={t('shell.list.row_actions')}>
                              {actions.map((action) => (
                                <li key={action.id}>
                                  {action.href ? (
                                    <AdminLink to={action.href} className={action.danger ? styles.danger : undefined}>
                                      {action.label}
                                    </AdminLink>
                                  ) : (
                                    <button
                                      type="button"
                                      className={[styles.actionButton, action.danger ? styles.danger : ''].filter(Boolean).join(' ')}
                                      onClick={() => action.onSelect?.()}
                                    >
                                      {action.label}
                                    </button>
                                  )}
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </th>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
        {loading && rows.length > 0 ? (
          <div className={styles.loading}>
            <Spinner />
          </div>
        ) : null}
      </div>
      {selectable ? (
        <span id={`${base}-select`} hidden>
          {t('shell.list.select_row')}
        </span>
      ) : null}
      <Pagination page={page} perPage={perPage} total={total} onPage={onPage} label={t('shell.list.pagination', { caption })} />
    </div>
  );
}
