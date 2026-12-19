// The dashboard of phase 1 (PLAN 13.1, 13.3): a welcome line with the site title, quick actions, counts of
// published posts and pages, drafts and media items, and the user's five most recent drafts. Every part shows only
// to users with its capability. The widget area of 13.3 (GET /api/v1/dashboard, plugin widgets, a layout to
// arrange) replaces it in P2.
import type { Media, PostSummary } from '@folio/shared/hooks';
import type { PostStatus } from '@folio/shared/schema';
import { useQuery } from '@tanstack/react-query';
import { ExternalLink, FilePlus, FileText, ImageUp, PenLine } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { api } from '../../app/api';
import { errorText } from '../../app/errors';
import { useI18n } from '../../app/i18n';
import { useCan, useMe } from '../../app/session';
import { SITE_HOME, SITE_TITLE } from '../../app/site';
import { AdminLink } from '../../ui/AdminLink';
import buttonStyles from '../../ui/Button.module.css';
import { Button } from '../../ui/Button';
import { EmptyState } from '../../ui/EmptyState';
import { Notice } from '../../ui/Notice';
import { Spinner } from '../../ui/Spinner';
import { MEDIA_QUERY_KEY } from '../../ui/MediaPicker/media';
import { POSTS_QUERY_KEY } from '../Posts/usePostActions';
import styles from './Dashboard.module.css';

/** How many drafts the dashboard lists. */
export const DRAFTS_SHOWN = 5;

type StatusCounts = Partial<Record<'all' | 'mine' | PostStatus, number>>;

interface PostList {
  items: PostSummary[];
  total: number;
  counts?: StatusCounts;
}

const DASHBOARD_KEY = [...POSTS_QUERY_KEY, 'dashboard'] as const;

/** GET /posts with counts=1 (7.4): the status counts of one post type. */
function useStatusCounts(type: 'post' | 'page', enabled: boolean) {
  return useQuery({
    queryKey: [...DASHBOARD_KEY, 'counts', type],
    queryFn: ({ signal }) => api.get<PostList>('/posts', { query: { type, perPage: 1, counts: 1 }, signal }),
    enabled,
  });
}

/** The user's drafts of the types they may edit, the most recently edited first. */
function useRecentDrafts(userId: number, types: readonly ('post' | 'page')[]) {
  return useQuery({
    queryKey: [...DASHBOARD_KEY, 'drafts', userId, types],
    queryFn: async ({ signal }) => {
      const lists = await Promise.all(
        types.map((type) =>
          api.get<PostList>('/posts', {
            query: { type, status: 'draft', author: userId, orderBy: 'modified', order: 'desc', perPage: DRAFTS_SHOWN },
            signal,
          }),
        ),
      );
      return lists
        .flatMap((list) => list.items)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, DRAFTS_SHOWN);
    },
    enabled: userId > 0 && types.length > 0,
  });
}

function Section({ title, children, busy = false }: { title: string; children: ReactNode; busy?: boolean }) {
  const id = useId();
  return (
    <section className={styles.section} aria-labelledby={id} aria-busy={busy || undefined}>
      <h2 id={id} className={styles.sectionTitle}>
        {title}
      </h2>
      {children}
    </section>
  );
}

function QuickActions({ posts, pages, media }: { posts: boolean; pages: boolean; media: boolean }) {
  const { t } = useI18n();
  return (
    <Section title={t('dashboard.actions')}>
      <ul className={styles.actions}>
        {posts ? (
          <li>
            <AdminLink to="/posts/new" className={styles.action}>
              <PenLine size={20} aria-hidden="true" focusable="false" />
              {t('dashboard.write_post')}
            </AdminLink>
          </li>
        ) : null}
        {pages ? (
          <li>
            <AdminLink to="/posts/new?type=page" className={styles.action}>
              <FilePlus size={20} aria-hidden="true" focusable="false" />
              {t('dashboard.add_page')}
            </AdminLink>
          </li>
        ) : null}
        {media ? (
          <li>
            <AdminLink to="/media" className={styles.action}>
              <ImageUp size={20} aria-hidden="true" focusable="false" />
              {t('dashboard.upload_media')}
            </AdminLink>
          </li>
        ) : null}
        <li>
          <a href={SITE_HOME} className={styles.action}>
            <ExternalLink size={20} aria-hidden="true" focusable="false" />
            {t('dashboard.view_site')}
          </a>
        </li>
      </ul>
    </Section>
  );
}

interface CountProps {
  count: number;
  /** The count as a sentence ("3 published posts"). */
  text: string;
  to: string;
  /** The next step, shown instead of the count when it is 0. */
  empty?: { text: string; to: string };
}

function Count({ count, text, to, empty }: CountProps) {
  if (count === 0 && empty !== undefined) {
    return (
      <li>
        <AdminLink to={empty.to} className={styles.count}>
          {empty.text}
        </AdminLink>
      </li>
    );
  }
  return (
    <li>
      <AdminLink to={to} className={styles.count}>
        {text}
      </AdminLink>
    </li>
  );
}

function AtAGlance({ posts, pages, media }: { posts: boolean; pages: boolean; media: boolean }) {
  const { t } = useI18n();
  const postCounts = useStatusCounts('post', posts);
  const pageCounts = useStatusCounts('page', pages);
  const mediaList = useQuery({
    queryKey: [...MEDIA_QUERY_KEY, 'dashboard', 'count'],
    queryFn: ({ signal }) => api.get<{ items: Media[]; total: number }>('/media', { query: { perPage: 1 }, signal }),
    enabled: media,
  });
  const queries = [posts ? postCounts : null, pages ? pageCounts : null, media ? mediaList : null].filter((q) => q !== null);
  const failed = queries.find((q) => q.isError);

  let body: ReactNode;
  if (failed !== undefined) {
    body = (
      <Notice level="error">
        <p>
          {t('dashboard.counts_failed')} {errorText(failed.error, t)}
        </p>
        <Button size="small" onClick={() => queries.forEach((q) => void q.refetch())}>
          {t('dashboard.retry')}
        </Button>
      </Notice>
    );
  } else if (queries.some((q) => q.isPending)) {
    body = <Spinner />;
  } else {
    const published = postCounts.data?.counts?.published ?? 0;
    const pagesPublished = pageCounts.data?.counts?.published ?? 0;
    const drafts = (posts ? (postCounts.data?.counts?.draft ?? 0) : 0) + (pages ? (pageCounts.data?.counts?.draft ?? 0) : 0);
    const mediaItems = mediaList.data?.total ?? 0;
    body = (
      <ul className={styles.counts}>
        {posts ? (
          <Count
            count={published}
            text={t('dashboard.count_posts', { count: published })}
            to="/posts?view=published"
            empty={{ text: t('dashboard.first_post'), to: '/posts/new' }}
          />
        ) : null}
        {pages ? (
          <Count
            count={pagesPublished}
            text={t('dashboard.count_pages', { count: pagesPublished })}
            to="/pages?view=published"
            empty={{ text: t('dashboard.first_page'), to: '/posts/new?type=page' }}
          />
        ) : null}
        {posts || pages ? (
          <Count count={drafts} text={t('dashboard.count_drafts', { count: drafts })} to={posts ? '/posts?view=draft' : '/pages?view=draft'} />
        ) : null}
        {media ? (
          <Count
            count={mediaItems}
            text={t('dashboard.count_media', { count: mediaItems })}
            to="/media"
            empty={{ text: t('dashboard.first_media'), to: '/media' }}
          />
        ) : null}
      </ul>
    );
  }
  return (
    <Section title={t('dashboard.glance')} busy={failed === undefined && queries.some((q) => q.isPending)}>
      {body}
    </Section>
  );
}

function RecentDrafts({ userId, posts, pages }: { userId: number; posts: boolean; pages: boolean }) {
  const { t, formatDate } = useI18n();
  const types: ('post' | 'page')[] = [...(posts ? (['post'] as const) : []), ...(pages ? (['page'] as const) : [])];
  const drafts = useRecentDrafts(userId, types);

  let body: ReactNode;
  if (drafts.isError) {
    body = (
      <Notice level="error">
        <p>
          {t('dashboard.drafts_failed')} {errorText(drafts.error, t)}
        </p>
        <Button size="small" onClick={() => void drafts.refetch()}>
          {t('dashboard.retry')}
        </Button>
      </Notice>
    );
  } else if (drafts.isPending) {
    body = <Spinner />;
  } else if (drafts.data.length === 0) {
    body = (
      <EmptyState
        title={t('dashboard.drafts_empty')}
        headingLevel={3}
        icon={FileText}
        action={
          <AdminLink to={posts ? '/posts/new' : '/posts/new?type=page'} className={buttonStyles.button}>
            {posts ? t('dashboard.write_post') : t('dashboard.add_page')}
          </AdminLink>
        }
      >
        <p>{t('dashboard.drafts_empty_text')}</p>
      </EmptyState>
    );
  } else {
    body = (
      <ul className={styles.drafts}>
        {drafts.data.map((draft) => (
          <li key={draft.id} className={styles.draft}>
            <AdminLink to={`/edit/${draft.id}`} className={styles.draftTitle}>
              {draft.title.trim() !== '' ? draft.title : t('dashboard.untitled')}
            </AdminLink>
            <span className={styles.draftMeta}>
              {draft.type === 'page' ? t('dashboard.type_page') : t('dashboard.type_post')}
              {' \u00b7 '}
              {t('dashboard.edited', { date: formatDate(draft.updatedAt, 'medium') })}
            </span>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <Section title={t('dashboard.drafts')} busy={drafts.isPending}>
      {body}
    </Section>
  );
}

export function DashboardScreen() {
  const { t } = useI18n();
  const me = useMe();
  const can = useCan();
  const posts = can('edit_posts');
  const pages = can('edit_pages');
  const media = can('upload_files');
  return (
    <div className={styles.screen}>
      <h1 className={styles.heading}>{t('shell.screen.dashboard')}</h1>
      <p className={styles.welcome}>{t('dashboard.welcome', { site: SITE_TITLE, name: me?.displayName ?? '' })}</p>
      <QuickActions posts={posts} pages={pages} media={media} />
      {posts || pages || media ? (
        <div className={styles.columns}>
          <AtAGlance posts={posts} pages={pages} media={media} />
          {(posts || pages) && me !== null ? <RecentDrafts userId={me.id} posts={posts} pages={pages} /> : null}
        </div>
      ) : null}
    </div>
  );
}
