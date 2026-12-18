import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import styles from './Tabs.module.css';

export interface TabItem {
  id: string;
  /** Translated text. */
  label: ReactNode;
  content: ReactNode;
  disabled?: boolean;
}

export interface TabsProps {
  /** The tab list's accessible name. */
  label: string;
  tabs: readonly TabItem[];
  /** The selected tab id (controlled). */
  selected?: string;
  /** The first selected tab when uncontrolled; default the first tab. */
  defaultSelected?: string;
  onSelect?(id: string): void;
  /** 'auto' (default) selects a tab as the arrow keys reach it; 'manual' waits for Enter or Space. */
  activation?: 'auto' | 'manual';
  /** Keeps hidden panels mounted (forms whose input must survive a tab change). */
  keepMounted?: boolean;
  className?: string;
}

/**
 * Tabs (WAI-ARIA tabs pattern): one tab stop for the list, arrow keys, Home and End move between tabs, and each
 * panel is labelled by its tab.
 */
export function Tabs({
  label,
  tabs,
  selected,
  defaultSelected,
  onSelect,
  activation = 'auto',
  keepMounted = false,
  className,
}: TabsProps) {
  const base = `fo-tabs-${useId()}`;
  const [own, setOwn] = useState(defaultSelected ?? tabs[0]?.id ?? '');
  const current = selected ?? own;
  const listRef = useRef<HTMLDivElement>(null);
  const enabled = tabs.filter((tab) => !tab.disabled);

  const select = (id: string) => {
    if (selected === undefined) setOwn(id);
    onSelect?.(id);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, id: string) => {
    const index = enabled.findIndex((tab) => tab.id === id);
    const rtl = listRef.current?.closest('[dir]')?.getAttribute('dir') === 'rtl';
    let target: number | null = null;
    if (event.key === (rtl ? 'ArrowLeft' : 'ArrowRight')) target = index + 1;
    else if (event.key === (rtl ? 'ArrowRight' : 'ArrowLeft')) target = index - 1;
    else if (event.key === 'Home') target = 0;
    else if (event.key === 'End') target = enabled.length - 1;
    if (target === null) return;
    event.preventDefault();
    const tab = enabled[(target + enabled.length) % enabled.length];
    if (!tab) return;
    document.getElementById(`${base}-tab-${tab.id}`)?.focus();
    if (activation === 'auto') select(tab.id);
  };

  return (
    <div className={[styles.tabs, className].filter(Boolean).join(' ')}>
      <div ref={listRef} role="tablist" aria-label={label} className={styles.list}>
        {tabs.map((tab) => {
          const isSelected = tab.id === current;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`${base}-tab-${tab.id}`}
              aria-selected={isSelected}
              // Only a mounted panel can be pointed at.
              aria-controls={isSelected || keepMounted ? `${base}-panel-${tab.id}` : undefined}
              tabIndex={isSelected ? 0 : -1}
              disabled={tab.disabled}
              className={styles.tab}
              onClick={() => select(tab.id)}
              onKeyDown={(event) => onKeyDown(event, tab.id)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      {tabs.map((tab) => {
        const isSelected = tab.id === current;
        if (!isSelected && !keepMounted) return null;
        return (
          <div
            key={tab.id}
            role="tabpanel"
            id={`${base}-panel-${tab.id}`}
            aria-labelledby={`${base}-tab-${tab.id}`}
            tabIndex={0}
            hidden={!isSelected}
            className={styles.panel}
          >
            {tab.content}
          </div>
        );
      })}
    </div>
  );
}
