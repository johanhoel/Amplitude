// The link popover of the live field (PLAN 12.4, D68): Ctrl/Cmd+K or the toolbar's link button. A search over
// the site's content (GET /api/v1/search) stores `folio:post/<translation group>` links, so a link survives a
// change of slug or language (4.6); the URL field takes the other link values of 4.6. Focus stays in the popover
// while it is open and goes back to the text when it closes.
import { LINK_RELS, type LinkRel } from '@folio/shared/richtext';
import { checkUrl } from '@folio/shared/util';
import type { Editor as TiptapEditor } from '@tiptap/react';
import { useEffect, useId, useState, type FormEvent, type KeyboardEvent } from 'react';
import { api, isApiError } from '../../app/api';
import { useT } from '../../app/i18n';
import { Button, Checkbox, Field, Popover, TextInput, focusableIn, useAnnounce } from '../../ui';
import { OWN_UNDO_STEP } from './live';
import styles from './RichText.module.css';

/** One entry of GET /api/v1/search. */
export interface SearchHit {
  id: number;
  type: string;
  title: string;
  link: string;
  lang: string;
  translationGroup: string;
}

/** Results come this long after the last keystroke. */
export const LINK_SEARCH_DEBOUNCE_MS = 250;
const MIN_QUERY = 2;

/** The link value a search hit stores. */
export function internalLink(hit: SearchHit): string {
  return `folio:post/${hit.translationGroup}`;
}

/** What the search answered for one query (`key`: language and query): its hits, or that it failed. */
interface SearchAnswer {
  key: string;
  hits: SearchHit[];
  failed: boolean;
}

function relList(value: unknown): LinkRel[] {
  const words = typeof value === 'string' ? value.split(/\s+/) : [];
  return LINK_RELS.filter((r) => words.includes(r));
}

export interface LinkPopoverProps {
  tiptap: TiptapEditor;
  /** The field's element: the popover sits under it and gives focus back to it. */
  anchor: HTMLElement | null;
  lang: string;
  onClose(): void;
}

export function LinkPopover({ tiptap, anchor, lang, onClose }: LinkPopoverProps) {
  const t = useT();
  const announce = useAnnounce();
  const titleId = useId();
  const existing = tiptap.getAttributes('link');
  const editing = tiptap.isActive('link');
  const [url, setUrl] = useState(typeof existing['href'] === 'string' ? existing['href'] : '');
  const [linkedTitle, setLinkedTitle] = useState<string | null>(null);
  const [newTab, setNewTab] = useState(existing['target'] === '_blank');
  const [rel, setRel] = useState<LinkRel[]>(relList(existing['rel']));
  const [query, setQuery] = useState('');
  const [answer, setAnswer] = useState<SearchAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);

  const q = query.trim();
  const key = `${lang}:${q}`;
  useEffect(() => {
    if (q.length < MIN_QUERY) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api
        .get<SearchHit[]>('/search', { query: { q, lang }, signal: controller.signal })
        .then((list) => {
          const found = Array.isArray(list) ? list : [];
          setAnswer({ key, hits: found, failed: false });
          announce(t('editor.link.results', { count: found.length }));
        })
        .catch((err: unknown) => {
          if (controller.signal.aborted) return;
          setAnswer({ key, hits: [], failed: true });
          if (isApiError(err) || err instanceof Error) announce(t('editor.link.search_failed'), 'assertive');
        });
    }, LINK_SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q, key, lang, announce, t]);

  // Hits, "Nothing found." and a failure belong to the query typed now: until its answer arrives, through the
  // debounce and the request, the popover says it is searching.
  const current = q.length >= MIN_QUERY && answer?.key === key ? answer : null;
  const searching = q.length >= MIN_QUERY && current === null;
  const shownHits = current?.hits ?? [];

  const apply = (event?: FormEvent) => {
    event?.preventDefault();
    const checked = checkUrl(url);
    if (checked === null) {
      setError(t('editor.link.invalid'));
      return;
    }
    const attrs = { href: checked.url, target: newTab ? '_blank' : null, rel: rel.length > 0 ? rel.join(' ') : null };
    const chain = tiptap.chain().focus();
    if (tiptap.state.selection.empty && !editing) {
      const text = linkedTitle ?? checked.url;
      chain.setMeta(OWN_UNDO_STEP, true).insertContent({ type: 'text', text, marks: [{ type: 'link', attrs }] }).run();
    } else {
      chain.extendMarkRange('link').setLink(attrs).run();
    }
    onClose();
  };

  const remove = () => {
    tiptap.chain().focus().extendMarkRange('link').unsetLink().run();
    onClose();
  };

  // Tab and Shift+Tab stay inside the popover (13.11).
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab') return;
    const items = focusableIn(event.currentTarget);
    const first = items[0];
    const last = items[items.length - 1];
    if (first === undefined || last === undefined) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <Popover open anchor={anchor} onClose={onClose} labelledBy={titleId} className={styles.linkPopover} onKeyDown={onKeyDown}>
      <form onSubmit={apply} className={styles.linkForm}>
        <h2 id={titleId} className={styles.linkTitle}>
          {editing ? t('editor.link.edit_title') : t('editor.link.title')}
        </h2>
        <Field label={t('editor.link.search')}>
          <TextInput type="search" value={query} autoComplete="off" onChange={(e) => setQuery(e.target.value)} />
        </Field>
        {searching ? <p className={styles.linkStatus}>{t('editor.link.searching')}</p> : null}
        {shownHits.length > 0 ? (
          <ul className={styles.linkHits} aria-label={t('editor.link.results_label')}>
            {shownHits.map((hit) => (
              <li key={`${hit.id}`}>
                <button
                  type="button"
                  className={styles.linkHit}
                  onClick={() => {
                    setUrl(internalLink(hit));
                    setLinkedTitle(hit.title);
                    setError(null);
                    announce(t('editor.link.linked_to', { title: hit.title }));
                  }}
                >
                  <span>{hit.title}</span>
                  <span className={styles.linkHitType}>{hit.link}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : current !== null ? (
          <p className={styles.linkStatus}>{current.failed ? t('editor.link.search_failed') : t('editor.link.no_results')}</p>
        ) : null}
        <Field label={t('editor.link.url')} error={error} help={linkedTitle !== null ? t('editor.link.linked_to', { title: linkedTitle }) : undefined}>
          <TextInput
            value={url}
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => {
              setUrl(e.target.value);
              setLinkedTitle(null);
              setError(null);
            }}
          />
        </Field>
        <Checkbox label={t('editor.link.new_tab')} checked={newTab} onChange={(e) => setNewTab(e.target.checked)} />
        <Checkbox
          label={t('editor.link.nofollow')}
          checked={rel.includes('nofollow')}
          onChange={(e) => setRel((r) => (e.target.checked ? [...r.filter((x) => x !== 'nofollow'), 'nofollow'] : r.filter((x) => x !== 'nofollow')))}
        />
        <div className={styles.linkActions}>
          <Button type="submit" variant="primary">
            {t('editor.link.apply')}
          </Button>
          {editing ? (
            <Button type="button" variant="danger" onClick={remove}>
              {t('editor.link.remove')}
            </Button>
          ) : null}
          <Button type="button" variant="tertiary" onClick={onClose}>
            {t('editor.link.cancel')}
          </Button>
        </div>
      </form>
    </Popover>
  );
}
