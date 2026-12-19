import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { useEffect, useEffectEvent, useId, useState } from 'react';
import { useI18n } from '../app/i18n';
import { IconButton } from './IconButton';
import fieldStyles from './Field.module.css';
import styles from './Misc.module.css';

export interface PaginationProps {
  /** 1-based. */
  page: number;
  perPage: number;
  total: number;
  onPage(page: number): void;
  /** The navigation's accessible name; default "Pagination". Two on one screen need different names. */
  label?: string;
  className?: string;
}

/** The number of pages for a list (PLAN 7.1 `{items, total, page, perPage}`), at least 1. */
export function pageCount(total: number, perPage: number): number {
  return Math.max(1, Math.ceil(total / Math.max(1, perPage)));
}

/**
 * Moves a list that is past its last page back to the last one: after the only row of the last page went to the
 * trash, or from an old bookmark. `total` is the server's count for the page shown, or undefined while there is no
 * answer for it yet (placeholder data of another query does not count).
 */
export function useClampPage(page: number, perPage: number, total: number | undefined, onPage: (page: number) => void): void {
  const last = total === undefined ? null : pageCount(total, perPage);
  const go = useEffectEvent(onPage);
  useEffect(() => {
    if (last !== null && page > last) go(last);
  }, [page, last]);
}

/**
 * "12 items", then first, previous, "Page [3] of 5", next and last. The page field takes a number and Enter; the
 * buttons are 24x24 at least (13.11) and say which page they lead to.
 */
export function Pagination({ page, perPage, total, onPage, label, className }: PaginationProps) {
  const { t, formatNumber } = useI18n();
  const pages = pageCount(total, perPage);
  const inputId = `fo-page-${useId()}`;
  const [draft, setDraft] = useState<string | null>(null);

  const go = (next: number) => {
    const clamped = Math.min(pages, Math.max(1, Math.trunc(next)));
    setDraft(null);
    if (clamped !== page) onPage(clamped);
  };

  return (
    <nav className={[styles.pagination, className].filter(Boolean).join(' ')} aria-label={label ?? t('shell.pagination.label')}>
      <span className={styles.paginationCount}>{t('shell.pagination.items', { count: total, total: formatNumber(total) })}</span>
      {pages > 1 ? (
        <span className={styles.paginationControls}>
          <IconButton icon={ChevronsLeft} label={t('shell.pagination.first')} disabled={page <= 1} onClick={() => go(1)} />
          <IconButton icon={ChevronLeft} label={t('shell.pagination.previous')} disabled={page <= 1} onClick={() => go(page - 1)} />
          <span className={styles.paginationPage}>
            <label htmlFor={inputId} className="fo-visually-hidden">
              {t('shell.pagination.current')}
            </label>
            <input
              id={inputId}
              className={[fieldStyles.input, styles.paginationInput].join(' ')}
              type="text"
              inputMode="numeric"
              value={draft ?? String(page)}
              onChange={(event) => setDraft(event.target.value)}
              onBlur={() => {
                if (draft !== null && /^\d+$/.test(draft.trim())) go(Number(draft));
                else setDraft(null);
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && draft !== null && /^\d+$/.test(draft.trim())) {
                  event.preventDefault();
                  go(Number(draft));
                }
              }}
            />
            <span aria-hidden="true">{t('shell.pagination.of', { pages: formatNumber(pages) })}</span>
            <span className="fo-visually-hidden">{t('shell.pagination.of_pages', { page, pages })}</span>
          </span>
          <IconButton icon={ChevronRight} label={t('shell.pagination.next')} disabled={page >= pages} onClick={() => go(page + 1)} />
          <IconButton icon={ChevronsRight} label={t('shell.pagination.last')} disabled={page >= pages} onClick={() => go(pages)} />
        </span>
      ) : null}
    </nav>
  );
}
