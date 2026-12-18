import type { ReactNode } from 'react';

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

/**
 * Lists with sort, search, filters, bulk and row actions, pagination and an empty state; cards under 600 px
 * (PLAN 13.1). W8 builds it in P1.
 */
export function ListTable<Row extends { id: RowId }>(_props: ListTableProps<Row>): ReactNode {
  throw new Error('ListTable: not implemented until P1');
}
