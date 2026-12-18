import { useEffect, useId, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { useT } from '../app/i18n';
import { useControlAttrs } from './control';
import fieldStyles from './Field.module.css';
import { useAnnounce } from './LiveRegion';
import { Popover } from './Popover';
import styles from './Pickers.module.css';

export interface ComboboxOption {
  value: string;
  /** Translated or user text. */
  label: string;
  /** A second line ("Page, draft"). */
  description?: string;
}

export interface ComboboxProps {
  /** Loads the options for the text typed so far (after typing stops for `delayMs`). */
  loadOptions(query: string, signal: AbortSignal): Promise<readonly ComboboxOption[]>;
  onSelect(option: ComboboxOption): void;
  /** Characters needed before a search runs. Default 0: ArrowDown on an empty field lists the first options. */
  minChars?: number;
  /** Default 200. */
  delayMs?: number;
  placeholder?: string;
  /** Empties the field after a pick (pickers that list their choices next to it). Default true. */
  clearOnSelect?: boolean;
  id?: string;
  invalid?: boolean;
  required?: boolean;
  disabled?: boolean;
  'aria-describedby'?: string;
  'aria-label'?: string;
  className?: string;
  ref?: Ref<HTMLInputElement>;
}

type Status = 'idle' | 'loading' | 'ready' | 'error';

/**
 * A text field with a list of suggestions (WAI-ARIA combobox with a listbox): focus stays in the field, the arrow
 * keys move through the options (aria-activedescendant), Enter picks one, Escape closes the list and a second
 * Escape clears the field. The number of results is said in the live region.
 */
export function Combobox({
  loadOptions,
  onSelect,
  minChars = 0,
  delayMs = 200,
  placeholder,
  clearOnSelect = true,
  id,
  invalid,
  required,
  disabled,
  className,
  ref,
  ...aria
}: ComboboxProps) {
  const t = useT();
  const announce = useAnnounce();
  const base = `fo-combo-${useId()}`;
  const listId = `${base}-list`;
  const attrs = useControlAttrs({ id: id ?? `${base}-input`, invalid, required, 'aria-describedby': aria['aria-describedby'] });
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<readonly ComboboxOption[]>([]);
  const [active, setActive] = useState(-1);
  const [status, setStatus] = useState<Status>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const request = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      request.current?.abort();
    },
    [],
  );

  const search = (query: string, wait: number) => {
    if (timer.current) clearTimeout(timer.current);
    request.current?.abort();
    if (query.trim().length < minChars) {
      setOpen(false);
      setOptions([]);
      setStatus('idle');
      return;
    }
    setOpen(true);
    setStatus('loading');
    timer.current = setTimeout(() => {
      const controller = new AbortController();
      request.current = controller;
      loadOptions(query.trim(), controller.signal).then(
        (found) => {
          if (controller.signal.aborted) return;
          setOptions(found);
          setActive(found.length > 0 ? 0 : -1);
          setStatus('ready');
          announce(t('shell.combobox.results', { count: found.length }));
        },
        () => {
          if (controller.signal.aborted) return;
          setOptions([]);
          setActive(-1);
          setStatus('error');
          announce(t('shell.combobox.error'), 'assertive');
        },
      );
    }, wait);
  };

  const pick = (option: ComboboxOption) => {
    onSelect(option);
    setOpen(false);
    setOptions([]);
    setActive(-1);
    setStatus('idle');
    setText(clearOnSelect ? '' : option.label);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        if (event.altKey || !open) {
          search(text, 0);
          return;
        }
        if (options.length > 0) setActive((active + 1) % options.length);
        return;
      case 'ArrowUp':
        event.preventDefault();
        if (event.altKey) {
          setOpen(false);
          return;
        }
        if (open && options.length > 0) setActive((active - 1 + options.length) % options.length);
        return;
      case 'Enter': {
        const option = open ? options[active] : undefined;
        if (option) {
          event.preventDefault();
          pick(option);
        }
        return;
      }
      case 'Escape':
        // An open list closes through the layer stack (Popover); with the list closed, Escape clears the text.
        if (!open && text !== '') {
          event.preventDefault();
          setText('');
        }
        return;
      default:
        return;
    }
  };

  const activeId = open && active >= 0 && options[active] ? `${base}-opt-${active}` : undefined;
  return (
    <>
      <input
        {...attrs}
        ref={(element) => {
          inputRef.current = element;
          if (typeof ref === 'function') ref(element);
          else if (ref) ref.current = element;
        }}
        type="text"
        role="combobox"
        aria-label={aria['aria-label']}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={activeId}
        autoComplete="off"
        spellCheck={false}
        className={[fieldStyles.input, className].filter(Boolean).join(' ')}
        placeholder={placeholder}
        disabled={disabled}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          search(event.target.value, delayMs);
        }}
        onKeyDown={onKeyDown}
      />
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        anchor={inputRef}
        role="listbox"
        id={listId}
        label={t('shell.combobox.suggestions')}
        padded={false}
        matchWidth
        focusOnOpen={false}
        gap={2}
        className={styles.listbox}
      >
        {status === 'loading' ? (
          <div role="option" aria-selected={false} aria-disabled="true" className={styles.status}>
            {t('shell.combobox.loading')}
          </div>
        ) : null}
        {status === 'error' ? (
          <div role="option" aria-selected={false} aria-disabled="true" className={styles.status}>
            {t('shell.combobox.error')}
          </div>
        ) : null}
        {status === 'ready' && options.length === 0 ? (
          <div role="option" aria-selected={false} aria-disabled="true" className={styles.status}>
            {t('shell.combobox.none')}
          </div>
        ) : null}
        {status === 'ready'
          ? options.map((option, index) => (
              <div
                key={`${option.value}-${index}`}
                id={`${base}-opt-${index}`}
                role="option"
                aria-selected={index === active}
                className={styles.option}
                // Keep focus in the input while the pointer picks.
                onMouseDown={(event) => event.preventDefault()}
                onMouseMove={() => setActive(index)}
                onClick={() => pick(option)}
              >
                <span>{option.label}</span>
                {option.description ? <span className={styles.optionDescription}>{option.description}</span> : null}
              </div>
            ))
          : null}
      </Popover>
    </>
  );
}
