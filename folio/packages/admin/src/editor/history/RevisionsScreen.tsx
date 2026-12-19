// The revisions screen (PLAN 12.11, 13.1 `/admin/edit/:id/revisions`): the post's revisions with reason, author
// and time, a slider and a list to pick one, and the block diff between it and the revision before it.
// "Restore this revision" opens the editor, which puts the revision in as one undo step and saves it with reason
// `restore`. Comparing any two revisions is the P2 compare view.
import type { Post } from '@folio/shared/hooks';
import { diffDocs, wordDiff, type FolioDoc } from '@folio/shared/schema';
import { useQuery } from '@tanstack/react-query';
import { useId, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { api, isApiError } from '../../app/api';
import { useDocumentTitle } from '../../app/documentTitle';
import { errorText } from '../../app/errors';
import { useI18n, useT } from '../../app/i18n';
import { AdminLink, Button, EmptyState, Notice, Spinner } from '../../ui';
import { createEditorRegistry } from '../store/editor';
import { BlockDiffView } from './BlockDiffView';
import styles from './History.module.css';
import { fetchRevision, type RestoreRequest, type RevisionItem, type RevisionView } from './restore';

const EMPTY_DOC: FolioDoc = { v: 1, blocks: [] };

function useRevision(id: number | null) {
  return useQuery({
    queryKey: ['revision', id],
    enabled: id !== null,
    staleTime: Infinity,
    queryFn: ({ signal }) => fetchRevision(id ?? 0, signal),
  });
}

interface DetailProps {
  postId: number;
  item: RevisionItem;
  previous: RevisionItem | null;
  current: Post;
  isNewest: boolean;
}

function RevisionDetail({ postId, item, previous, current, isNewest }: DetailProps) {
  const t = useT();
  const { formatDate, formatTime } = useI18n();
  const navigate = useNavigate();
  const registry = useMemo(() => createEditorRegistry(), []);
  const to = useRevision(item.id);
  const from = useRevision(previous?.id ?? null);
  const ready = to.data !== undefined && (previous === null || from.data !== undefined);
  const fromView: Pick<RevisionView, 'title' | 'excerpt' | 'doc'> = from.data ?? { title: '', excerpt: '', doc: EMPTY_DOC };
  const diff = useMemo(
    () => (to.data && ready ? diffDocs(fromView.doc, to.data.doc, registry, t) : []),
    // fromView is derived from from.data; listing it would recompute on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [to.data, from.data, ready, registry, t],
  );
  const isCurrent = isNewest && to.data !== undefined && JSON.stringify(to.data.doc) === JSON.stringify(current.doc) && to.data.title === current.title;

  const restore = () => {
    const state: RestoreRequest = { restoreRevision: item.id };
    void navigate(`/edit/${postId}`, { state });
  };

  // i18n-keys: editor.revisions.reason_save editor.revisions.reason_publish editor.revisions.reason_restore editor.revisions.reason_import
  return (
    <section className={styles.detail} aria-labelledby={`fo-revision-${item.id}`} aria-busy={!ready}>
      <div className={styles.detailHead}>
        <h2 id={`fo-revision-${item.id}`}>
          {t('editor.revisions.detail', {
            reason: t(`editor.revisions.reason_${item.reason}`),
            author: item.authorName || t('editor.revisions.someone'),
            date: formatDate(item.createdAt, 'medium'),
            time: formatTime(item.createdAt),
          })}
        </h2>
        <Button variant="primary" disabled={!ready || isCurrent} onClick={restore}>
          {t('editor.revisions.restore')}
        </Button>
      </div>
      {isCurrent ? <p>{t('editor.revisions.is_current')}</p> : null}
      <p>{previous === null ? t('editor.revisions.first') : t('editor.revisions.against_previous')}</p>
      {to.isError || from.isError ? <Notice level="error">{errorText(to.error ?? from.error, t)}</Notice> : null}
      {!ready && !to.isError && !from.isError ? (
        <p className={styles.loading}>
          <Spinner /> {t('editor.revisions.loading_diff')}
        </p>
      ) : null}
      {ready && to.data ? (
        <BlockDiffView
          diff={diff}
          from={fromView.doc}
          to={to.data.doc}
          registry={registry}
          fields={[
            { label: t('editor.revisions.title_field'), words: wordDiff(fromView.title, to.data.title) },
            { label: t('editor.revisions.excerpt_field'), words: wordDiff(fromView.excerpt, to.data.excerpt) },
          ]}
        />
      ) : null}
    </section>
  );
}

export function RevisionsScreen() {
  const t = useT();
  const { formatDate, formatTime } = useI18n();
  const params = useParams();
  const postId = Number(params['id']);
  const valid = Number.isInteger(postId) && postId > 0;
  const sliderId = useId();
  const post = useQuery({
    queryKey: ['post', postId, 'edit'],
    enabled: valid,
    queryFn: ({ signal }) => api.get<Post>(`/posts/${postId}`, { query: { context: 'edit' }, signal }),
  });
  const list = useQuery({
    queryKey: ['revisions', postId],
    enabled: valid,
    queryFn: ({ signal }) => api.get<RevisionItem[]>(`/posts/${postId}/revisions`, { signal }),
  });
  const [selected, setSelected] = useState(0);
  const title = post.data?.title.trim() ?? '';
  useDocumentTitle(title !== '' ? t('editor.revisions.document_title', { title }) : null);

  const error = post.error ?? list.error;
  if (!valid || (isApiError(error) && error.status === 404)) {
    return (
      <div className={styles.screen}>
        <h1>{t('shell.screen.revisions')}</h1>
        <Notice level="error">{t('editor.screen.not_found')}</Notice>
      </div>
    );
  }

  const items = list.data ?? [];
  const index = Math.min(selected, Math.max(0, items.length - 1));
  const item = items[index];
  // The slider runs from the oldest (left) to the newest (right); the list is newest first.
  const sliderValue = items.length - 1 - index;

  return (
    <div className={styles.screen}>
      <div className={styles.head}>
        <h1>{title !== '' ? t('editor.revisions.heading', { title }) : t('shell.screen.revisions')}</h1>
        <AdminLink to={`/edit/${postId}`}>{t('editor.revisions.back')}</AdminLink>
      </div>
      {error ? <Notice level="error">{errorText(error, t)}</Notice> : null}
      {post.isPending || list.isPending ? (
        <p className={styles.loading}>
          <Spinner /> {t('editor.revisions.loading')}
        </p>
      ) : null}
      {list.data && items.length === 0 ? (
        <EmptyState title={t('editor.revisions.none')}>{t('editor.revisions.none_help')}</EmptyState>
      ) : null}
      {post.data && item !== undefined ? (
        <div className={styles.layout}>
          <div className={styles.slider}>
            <label htmlFor={sliderId}>{t('editor.revisions.slider')}</label>
            <input
              id={sliderId}
              type="range"
              min={0}
              max={Math.max(0, items.length - 1)}
              step={1}
              value={sliderValue}
              aria-valuetext={t('editor.revisions.position', { n: sliderValue + 1, total: items.length })}
              disabled={items.length < 2}
              onChange={(event) => setSelected(items.length - 1 - Number(event.target.value))}
            />
            <ol className={styles.list} aria-label={t('editor.revisions.list')}>
              {items.map((rev, i) => (
                <li key={rev.id}>
                  <button type="button" className={styles.item} aria-current={i === index ? 'true' : undefined} onClick={() => setSelected(i)}>
                    <span className={styles.itemTitle}>
                      {formatDate(rev.createdAt, 'medium')} {formatTime(rev.createdAt)}
                    </span>
                    <span className={styles.itemMeta}>
                      {t(`editor.revisions.reason_${rev.reason}`)}, {rev.authorName || t('editor.revisions.someone')}
                    </span>
                    <span className={styles.itemMeta}>{t('editor.revisions.stats', rev.stats)}</span>
                  </button>
                </li>
              ))}
            </ol>
          </div>
          <RevisionDetail
            key={item.id}
            postId={postId}
            item={item}
            previous={items[index + 1] ?? null}
            current={post.data}
            isNewest={index === 0}
          />
        </div>
      ) : null}
    </div>
  );
}
