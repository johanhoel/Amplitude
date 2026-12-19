// Posts, pages and custom post type lists (PLAN 13.4): status views with counts, search, sortable title and date,
// row actions Edit, View or Preview, Duplicate, Trash, and in the trash Restore and Delete permanently. Bulk actions,
// filters by month, category and language, and the pages tree come in P2 and P3 (18.5, 18.6).
import type { PostSummary } from '@folio/shared/hooks';
import type { PostStatus } from '@folio/shared/schema';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useMatch, useParams, useSearchParams } from 'react-router';
import { api } from '../../app/api';
import { useDocumentTitle } from '../../app/documentTitle';
import { errorText } from '../../app/errors';
import { useI18n } from '../../app/i18n';
import { useCan, useMe } from '../../app/session';
import { AdminLink } from '../../ui/AdminLink';
import buttonStyles from '../../ui/Button.module.css';
import { Button } from '../../ui/Button';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { ListTable, type ListColumn, type ListRowAction, type ListSort, type ListView } from '../../ui/ListTable';
import { useAnnounce } from '../../ui/LiveRegion';
import { Notice } from '../../ui/Notice';
import { useClampPage } from '../../ui/Pagination';
import { Spinner } from '../../ui/Spinner';
import { StatusChip, type StatusTone } from '../../ui/StatusChip';
import styles from './Posts.module.css';
import { capPostOf, needsPreview, newPostPath, usePostTypes, type PostTypeView } from './postTypes';
import { POSTS_QUERY_KEY, usePostActions } from './usePostActions';

export const POSTS_PER_PAGE = 20;

/** The status views of 13.4, in order. `all` and `mine` leave the trash out, as the server does. */
export const VIEW_IDS = ['all', 'mine', 'published', 'scheduled', 'draft', 'pending', 'private', 'trash'] as const;
export type ViewId = (typeof VIEW_IDS)[number];

type StatusCounts = Partial<Record<'all' | 'mine' | PostStatus, number>>;

interface PostList {
  items: PostSummary[];
  total: number;
  page: number;
  perPage: number;
  counts?: StatusCounts;
  /** The pages list: the translation group of the page that is the front page, or null (7.4). */
  frontPageGroup?: string | null;
}

const SORTABLE = { title: 'title', date: 'date' } as const;
type SortKey = keyof typeof SORTABLE;

const STATUS_TONES: Record<PostStatus, StatusTone> = {
  published: 'success',
  scheduled: 'info',
  pending: 'warning',
  draft: 'neutral',
  'auto-draft': 'neutral',
  private: 'neutral',
  trash: 'error',
};

function viewOf(raw: string | null): ViewId {
  return (VIEW_IDS as readonly string[]).includes(raw ?? '') ? (raw as ViewId) : 'all';
}

function pageOf(raw: string | null): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : 1;
}

function sortOf(params: URLSearchParams): ListSort | undefined {
  const key = params.get('orderby');
  if (key !== 'title' && key !== 'date') return undefined;
  return { key, dir: params.get('order') === 'asc' ? 'asc' : 'desc' };
}

/** The post type the route shows: /posts, /pages or /types/:type. */
function useRouteType(): string {
  const pages = useMatch('/pages') !== null;
  const { type } = useParams();
  if (pages) return 'page';
  return type ?? 'post';
}

export function PostsScreen() {
  const { t, formatDate } = useI18n();
  const can = useCan();
  const me = useMe();
  const announce = useAnnounce();
  const actions = usePostActions();
  const typeName = useRouteType();
  const isCustomRoute = useParams().type !== undefined;
  const [params, setParams] = useSearchParams();
  const view = viewOf(params.get('view'));
  const search = params.get('search') ?? '';
  const page = pageOf(params.get('page'));
  const sort = sortOf(params);
  const [toDelete, setToDelete] = useState<PostSummary | null>(null);
  const [deleting, setDeleting] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  /** After a row leaves the list, focus goes to the heading instead of being lost with the row's button. */
  const keepFocus = () => {
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active === null || active === document.body || !active.isConnected) headingRef.current?.focus();
    });
  };

  const types = usePostTypes();
  const type: PostTypeView | undefined = types.data?.find((pt) => pt.name === typeName);
  useDocumentTitle(isCustomRoute && type ? type.labels.plural : null);

  const setQuery = (patch: Record<string, string | null>) => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        for (const [key, value] of Object.entries(patch)) {
          if (value === null || value === '') next.delete(key);
          else next.set(key, value);
        }
        return next;
      },
      { replace: true },
    );
  };

  const query: Record<string, string | number> = { type: typeName, page, perPage: POSTS_PER_PAGE, counts: 1 };
  if (view === 'mine' && me) query['author'] = me.id;
  else if (view !== 'all' && view !== 'mine') query['status'] = view;
  if (search !== '') query['search'] = search;
  if (sort) {
    query['orderBy'] = SORTABLE[sort.key as SortKey];
    query['order'] = sort.dir;
  }

  const list = useQuery({
    queryKey: [...POSTS_QUERY_KEY, 'list', query],
    queryFn: ({ signal }) => api.get<PostList>('/posts', { query, signal }),
    placeholderData: keepPreviousData,
    enabled: types.isSuccess && type !== undefined,
  });

  const toPage = (next: number) => setQuery({ page: next > 1 ? String(next) : null });
  useClampPage(page, POSTS_PER_PAGE, list.data && !list.isPlaceholderData ? list.data.total : undefined, toPage);

  // Say how many items a search found once its answer is in (13.11).
  const announcedSearch = useRef<string | null>(null);
  useEffect(() => {
    if (search === '' || list.isPlaceholderData || !list.data) {
      if (search === '') announcedSearch.current = null;
      return;
    }
    if (announcedSearch.current === search) return;
    announcedSearch.current = search;
    announce(t('content.list.found', { count: list.data.total }));
  }, [search, list.data, list.isPlaceholderData, announce, t]);

  const title = type?.labels.plural ?? (typeName === 'page' ? t('shell.screen.pages') : t('shell.screen.posts'));

  if (types.isPending) {
    return (
      <>
        <h1>{title}</h1>
        <Spinner />
      </>
    );
  }
  if (types.isError || !type) {
    return (
      <>
        <h1>{title}</h1>
        <Notice level="error">{types.isError ? errorText(types.error, t) : t('content.list.unknown_type')}</Notice>
      </>
    );
  }

  const counts = list.data?.counts;
  const frontPageGroup = list.data?.frontPageGroup ?? null;
  // i18n-keys: content.list.view_all content.list.view_mine content.list.view_published content.list.view_scheduled
  // i18n-keys: content.list.view_draft content.list.view_pending content.list.view_private content.list.view_trash
  const views: ListView[] = VIEW_IDS.filter((id) => id === 'all' || id === view || (counts?.[id] ?? 0) > 0).map((id) => ({
    id,
    label: t(`content.list.view_${id}`),
    ...(counts?.[id] !== undefined ? { count: counts[id] } : {}),
  }));

  const canCreate = can(`edit_${type.capabilityType}s`);
  const inTrash = view === 'trash';

  const dateText = (post: PostSummary): string => {
    if (post.status === 'published' && post.publishedAt !== null) {
      return t('content.list.date_published', { date: formatDate(post.publishedAt, 'medium') });
    }
    if (post.status === 'scheduled' && post.publishedAt !== null) {
      return t('content.list.date_scheduled', { date: formatDate(post.publishedAt, 'medium') });
    }
    return t('content.list.date_modified', { date: formatDate(post.updatedAt, 'medium') });
  };

  const columns: ListColumn<PostSummary>[] = [
    {
      key: 'title',
      label: t('content.list.col_title'),
      primary: true,
      sortable: true,
      render: (post) => {
        const name = post.title.trim() || t('content.list.untitled');
        const editable = post.status !== 'trash' && can('edit_post', capPostOf(post, type));
        return (
          <>
            {editable ? (
              <AdminLink to={`/edit/${post.id}`} className={styles.titleLink}>
                {name}
              </AdminLink>
            ) : (
              <span className={styles.titleText}>{name}</span>
            )}
            {post.hasPassword ? (
              <>
                {' '}
                <StatusChip className={styles.flag}>{t('content.list.password_protected')}</StatusChip>
              </>
            ) : null}
            {frontPageGroup && post.translationGroup === frontPageGroup && post.status !== 'trash' ? (
              <>
                {' '}
                <StatusChip className={styles.flag}>{t('content.list.front_page')}</StatusChip>
              </>
            ) : null}
          </>
        );
      },
    },
    { key: 'author', label: t('content.list.col_author'), render: (post) => post.authorName || t('content.list.no_author') },
    {
      key: 'status',
      label: t('content.list.col_status'),
      // i18n-keys: content.status.published content.status.scheduled content.status.pending content.status.draft
      // i18n-keys: content.status.private content.status.trash
      render: (post) => (
        <StatusChip tone={STATUS_TONES[post.status]}>
          {t(`content.status.${post.status === 'auto-draft' ? 'draft' : post.status}`)}
        </StatusChip>
      ),
    },
    { key: 'date', label: t('content.list.col_date'), sortable: true, render: dateText },
  ];

  const rowActions = (post: PostSummary): ListRowAction[] => {
    const cap = capPostOf(post, type);
    const canEdit = can('edit_post', cap);
    const canDelete = can('delete_post', cap);
    if (post.status === 'trash') {
      if (!canDelete) return [];
      return [
        { id: 'restore', label: t('content.actions.restore'), onSelect: () => void actions.restore(post).then(keepFocus) },
        { id: 'delete', label: t('content.actions.delete_forever'), danger: true, onSelect: () => setToDelete(post) },
      ];
    }
    const out: ListRowAction[] = [];
    if (canEdit) out.push({ id: 'edit', label: t('content.actions.edit'), href: `/edit/${post.id}` });
    if (needsPreview(post.status)) {
      if (canEdit) out.push({ id: 'preview', label: t('content.actions.preview'), onSelect: () => void actions.preview(post) });
    } else if (post.link !== '') {
      out.push({ id: 'view', label: t('content.actions.view'), onSelect: () => actions.view(post) });
    }
    if (canEdit && canCreate) {
      out.push({ id: 'duplicate', label: t('content.actions.duplicate'), onSelect: () => void actions.duplicate(post) });
    }
    if (canDelete) {
      out.push({
        id: 'trash',
        label: t('content.actions.trash'),
        danger: true,
        onSelect: () => void actions.trash(post).then(keepFocus),
      });
    }
    return out;
  };

  const emptyText = search !== '' ? t('content.list.no_match') : inTrash ? t('content.list.trash_empty') : t('content.list.empty');

  return (
    <div className={styles.screen}>
      <div className={styles.header}>
        <h1 ref={headingRef} tabIndex={-1} className={styles.heading}>
          {type.labels.plural}
        </h1>
        {canCreate ? (
          <AdminLink to={newPostPath(type.name)} className={`${buttonStyles.button} ${buttonStyles.primary} ${styles.addNew}`}>
            <Plus size={16} aria-hidden="true" focusable="false" />
            {type.labels.addNew}
          </AdminLink>
        ) : null}
      </div>

      {list.isError ? (
        <Notice level="error">
          <p>{errorText(list.error, t)}</p>
          <Button size="small" onClick={() => void list.refetch()}>
            {t('content.list.retry')}
          </Button>
        </Notice>
      ) : null}

      <ListTable<PostSummary>
        caption={type.labels.plural}
        columns={columns}
        rows={list.data?.items ?? []}
        total={list.data?.total ?? 0}
        page={page}
        perPage={POSTS_PER_PAGE}
        onPage={toPage}
        sort={sort}
        onSort={(next) => setQuery({ orderby: next.key, order: next.dir, page: null })}
        search={search}
        onSearch={(next) => setQuery({ search: next, page: null })}
        views={views}
        view={view}
        onView={(next) => setQuery({ view: next === 'all' ? null : next, page: null })}
        rowActions={rowActions}
        emptyText={emptyText}
        loading={list.isFetching}
      />

      <ConfirmDialog
        open={toDelete !== null}
        title={t('content.actions.delete_title')}
        confirmLabel={t('content.actions.delete_forever')}
        danger
        busy={deleting}
        onCancel={() => setToDelete(null)}
        onConfirm={() => {
          const post = toDelete;
          if (!post) return;
          setDeleting(true);
          void actions.deleteForever(post).finally(() => {
            setDeleting(false);
            setToDelete(null);
            keepFocus();
          });
        }}
      >
        <p>{t('content.actions.delete_text', { title: toDelete ? toDelete.title.trim() || t('content.list.untitled') : '' })}</p>
      </ConfirmDialog>
    </div>
  );
}
