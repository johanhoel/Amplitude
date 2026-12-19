// The quick inserter (PLAN 12.8): the popover of a + button, with a search, the six most used blocks allowed
// there and "Browse all", which opens the library panel inserting at the same place.
import type { BlockDef } from '@folio/shared/registry';
import { useId, useMemo, useState } from 'react';
import { useT } from '../../app/i18n';
import { Button, Popover, SearchBox, useAnnounce } from '../../ui';
import type { QuickInserterSlotProps } from '../canvas/BlockShell';
import { useEditor } from '../store/context';
import { BlockItem } from './BlockItem';
import { insertableDefs, insertBlockType, openLibrary } from './insert';
import styles from './Inserter.module.css';
import { searchDefs } from './search';
import { mostUsed, useUsage } from './usage';

/** Blocks the quick inserter lists. */
export const QUICK_LIMIT = 6;

/** The quick inserter's list: search results, or the most used blocks when the search is empty. */
export function quickItems(defs: readonly BlockDef[], counts: Readonly<Record<string, number>>, t: Parameters<typeof searchDefs>[1], query: string): BlockDef[] {
  if (query.trim() !== '') return searchDefs(defs, t, query).slice(0, QUICK_LIMIT);
  const byType = new Map(defs.map((d) => [d.type, d]));
  return mostUsed(
    defs.map((d) => d.type),
    counts,
    QUICK_LIMIT,
  ).flatMap((type) => byType.get(type) ?? []);
}

export function QuickInserter({ at, anchor, onClose }: QuickInserterSlotProps) {
  const t = useT();
  const editor = useEditor();
  const announce = useAnnounce();
  const titleId = `fo-quick-inserter-${useId()}`;
  const [query, setQuery] = useState('');
  const counts = useUsage((s) => s.counts);
  const defs = useMemo(() => insertableDefs(editor, at), [editor, at]);
  const items = useMemo(() => quickItems(defs, counts, t, query), [defs, counts, t, query]);

  const onInsert = (type: string) => {
    onClose();
    const id = insertBlockType(editor, type, { at, replace: null });
    const title = t(editor.registry.get(type)?.title ?? type);
    announce(id !== null ? t('editor.inserter.inserted', { block: title }) : t('editor.inserter.not_allowed', { block: title }));
  };

  return (
    <Popover open anchor={anchor} onClose={onClose} labelledBy={titleId} className={styles.quick} placement="bottom">
      <h2 id={titleId} className="fo-visually-hidden">
        {t('editor.inserter.quick_title')}
      </h2>
      <SearchBox label={t('editor.inserter.search')} value={query} onChange={setQuery} delayMs={100} className={styles.search} />
      {items.length === 0 ? (
        <p className={styles.none}>{t('editor.inserter.no_results')}</p>
      ) : (
        <ul className={styles.quickGrid} aria-label={query.trim() === '' ? t('editor.inserter.most_used') : t('editor.inserter.results', { count: items.length })}>
          {items.map((def) => (
            <li key={def.type}>
              <BlockItem def={def} onInsert={onInsert} />
            </li>
          ))}
        </ul>
      )}
      <Button
        variant="tertiary"
        size="small"
        className={styles.browseAll}
        onClick={() => {
          onClose();
          openLibrary(editor, at, query);
        }}
      >
        {t('editor.inserter.browse_all')}
      </Button>
    </Popover>
  );
}
