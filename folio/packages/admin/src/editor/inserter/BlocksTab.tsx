// The library's Blocks tab (PLAN 12.8): a search over titles and keywords, then Recently used and the blocks by
// category. Only blocks allowed at the insertion point are listed.
import type { BlockDef } from '@folio/shared/registry';
import { BLOCK_CATEGORIES } from '@folio/shared/registry';
import { useMemo, useState } from 'react';
import { useStore } from 'zustand';
import { useT } from '../../app/i18n';
import { EmptyState, SearchBox, useAnnounce } from '../../ui';
import { useEditor } from '../store/context';
import { useDocState, useUiState } from '../store/selectors';
import { BlockItem } from './BlockItem';
import { insertableDefs, insertBlockType, insertionPoint, inserterStore } from './insert';
import styles from './Inserter.module.css';
import { searchDefs } from './search';
import { useUsage } from './usage';

function ItemList({ defs, label, onInsert }: { defs: readonly BlockDef[]; label?: string; onInsert(type: string): void }) {
  return (
    <ul className={styles.grid} aria-label={label}>
      {defs.map((def) => (
        <li key={def.type}>
          <BlockItem def={def} onInsert={onInsert} draggable />
        </li>
      ))}
    </ul>
  );
}

/** The insertable blocks at the library's insertion point, again whenever the selection or the document changes. */
export function useInsertable(): BlockDef[] {
  const editor = useEditor();
  useUiState((s) => s.selection);
  useDocState((s) => s.rev);
  useStore(inserterStore(editor), (s) => s.at);
  return insertableDefs(editor, insertionPoint(editor).at);
}

export function BlocksTab() {
  const t = useT();
  const editor = useEditor();
  const announce = useAnnounce();
  const [query, setQuery] = useState(() => inserterStore(editor).getState().query);
  const defs = useInsertable();
  const recent = useUsage((s) => s.recent);

  const onInsert = (type: string) => {
    const id = insertBlockType(editor, type);
    const title = t(editor.registry.get(type)?.title ?? type);
    announce(id !== null ? t('editor.inserter.inserted', { block: title }) : t('editor.inserter.not_allowed', { block: title }));
  };

  const results = useMemo(() => searchDefs(defs, t, query), [defs, t, query]);
  const recentDefs = useMemo(
    () => recent.map((type) => defs.find((d) => d.type === type)).filter((d): d is BlockDef => d !== undefined),
    [recent, defs],
  );

  let body;
  if (query.trim() !== '') {
    body =
      results.length === 0 ? (
        <EmptyState title={t('editor.inserter.no_results')} headingLevel={3} />
      ) : (
        <ItemList defs={results} label={t('editor.inserter.results', { count: results.length })} onInsert={onInsert} />
      );
  } else if (defs.length === 0) {
    body = <EmptyState title={t('editor.inserter.nothing_here')} headingLevel={3} />;
  } else {
    body = (
      <>
        {recentDefs.length > 0 ? (
          <section className={styles.section} aria-labelledby="fo-inserter-recent">
            <h3 id="fo-inserter-recent" className={styles.sectionTitle}>
              {t('editor.inserter.recent')}
            </h3>
            <ItemList defs={recentDefs} onInsert={onInsert} />
          </section>
        ) : null}
        {BLOCK_CATEGORIES.map((category) => {
          const inCategory = defs.filter((d) => d.category === category);
          if (inCategory.length === 0) return null;
          const headingId = `fo-inserter-cat-${category}`;
          return (
            <section key={category} className={styles.section} aria-labelledby={headingId}>
              <h3 id={headingId} className={styles.sectionTitle}>
                {/* i18n-keys: editor.inserter.category.text editor.inserter.category.media editor.inserter.category.layout editor.inserter.category.site editor.inserter.category.embed editor.inserter.category.widgets editor.inserter.category.advanced */}
                {t(`editor.inserter.category.${category}`)}
              </h3>
              <ItemList defs={inCategory} onInsert={onInsert} />
            </section>
          );
        })}
      </>
    );
  }

  return (
    <div className={styles.tab}>
      <SearchBox label={t('editor.inserter.search')} value={query} onChange={setQuery} delayMs={150} className={styles.search} />
      {body}
    </div>
  );
}
