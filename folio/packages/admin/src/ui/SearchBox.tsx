import { Search, X } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { useT } from '../app/i18n';
import { IconButton } from './IconButton';
import fieldStyles from './Field.module.css';
import styles from './Misc.module.css';

export interface SearchBoxProps {
  /** The field's label ("Search pages"). */
  label: string;
  /** The search in effect. */
  value: string;
  /** Called after typing stops for `delayMs`, at once on Enter and on Clear. */
  onChange(value: string): void;
  /** Default 300. */
  delayMs?: number;
  placeholder?: string;
  /** Shows the label above the field instead of only to screen readers. */
  showLabel?: boolean;
  id?: string;
  className?: string;
  ref?: Ref<HTMLInputElement>;
}

/** A search field in a search landmark, with a Clear button. */
export function SearchBox({ label, value, onChange, delayMs = 300, placeholder, showLabel = false, id, className, ref }: SearchBoxProps) {
  const t = useT();
  const generated = useId();
  const inputId = id ?? `fo-search-${generated}`;
  const [text, setText] = useState(value);
  const [shown, setShown] = useState(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The latest value and onChange, for the timer that fires after typing stops.
  const latest = useRef({ value, onChange });
  useLayoutEffect(() => {
    latest.current = { value, onChange };
  });
  const commit = (next: string) => {
    if (next !== latest.current.value) latest.current.onChange(next);
  };
  if (shown !== value) {
    setShown(value);
    setText(value);
  }

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const schedule = (next: string) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => commit(next.trim()), delayMs);
  };
  const now = (next: string) => {
    if (timer.current) clearTimeout(timer.current);
    commit(next.trim());
  };

  return (
    <div role="search" className={[styles.search, className].filter(Boolean).join(' ')}>
      <label htmlFor={inputId} className={showLabel ? fieldStyles.label : 'fo-visually-hidden'}>
        {label}
      </label>
      <span className={styles.searchField}>
        <Search className={styles.searchIcon} size={16} aria-hidden="true" focusable="false" />
        <input
          ref={ref}
          id={inputId}
          className={[fieldStyles.input, styles.searchInput].join(' ')}
          type="search"
          value={text}
          placeholder={placeholder}
          autoComplete="off"
          onChange={(event) => {
            setText(event.target.value);
            schedule(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              now(text);
            }
          }}
        />
        {text !== '' ? (
          <IconButton
            icon={X}
            label={t('shell.search.clear')}
            className={styles.searchClear}
            onClick={() => {
              setText('');
              now('');
              document.getElementById(inputId)?.focus();
            }}
          />
        ) : null}
      </span>
    </div>
  );
}
