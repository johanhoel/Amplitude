// The row actions of the content lists (PLAN 13.4, 7.4): trash with Undo, restore, delete permanently, duplicate
// and preview. Each result is a toast, which the shell also says in the live region (13.11).
import type { Post, PostSummary } from '@folio/shared/hooks';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../../app/api';
import { errorText } from '../../app/errors';
import { useT } from '../../app/i18n';
import { useToast } from '../../ui/Toast';

/** The query key prefix of every post list, so a change refreshes them all. */
export const POSTS_QUERY_KEY = ['posts'] as const;

type Row = Pick<PostSummary, 'id' | 'title' | 'link'>;

export interface PostActions {
  trash(row: Row): Promise<void>;
  restore(row: Row): Promise<void>;
  deleteForever(row: Row): Promise<void>;
  duplicate(row: Row): Promise<void>;
  /** Opens the site's page for a published or private post. */
  view(row: Row): void;
  /** Opens a preview of a draft, pending or scheduled post (POST /posts/:id/preview, 12.11). */
  preview(row: Row): Promise<void>;
}

export function usePostActions(): PostActions {
  const t = useT();
  const toast = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const refresh = useCallback(() => queryClient.invalidateQueries({ queryKey: POSTS_QUERY_KEY }), [queryClient]);
  const nameOf = useCallback((row: Row) => row.title.trim() || t('content.list.untitled'), [t]);
  const fail = useCallback((error: unknown) => toast.show({ message: errorText(error, t), level: 'error' }), [toast, t]);

  const restore = useCallback(
    async (row: Row) => {
      try {
        await api.post<Post>(`/posts/${row.id}/restore`);
        toast.show({ message: t('content.actions.restored', { title: nameOf(row) }), level: 'success' });
      } catch (error) {
        fail(error);
      } finally {
        await refresh();
      }
    },
    [toast, t, nameOf, fail, refresh],
  );

  const trash = useCallback(
    async (row: Row) => {
      try {
        await api.del(`/posts/${row.id}`);
        toast.show({
          message: t('content.actions.trashed', { title: nameOf(row) }),
          level: 'success',
          action: { label: t('content.actions.undo'), onClick: () => void restore(row) },
        });
      } catch (error) {
        fail(error);
      } finally {
        await refresh();
      }
    },
    [toast, t, nameOf, fail, refresh, restore],
  );

  const deleteForever = useCallback(
    async (row: Row) => {
      try {
        await api.del(`/posts/${row.id}`, { query: { force: 1 } });
        toast.show({ message: t('content.actions.deleted', { title: nameOf(row) }), level: 'success' });
      } catch (error) {
        fail(error);
      } finally {
        await refresh();
      }
    },
    [toast, t, nameOf, fail, refresh],
  );

  const duplicate = useCallback(
    async (row: Row) => {
      try {
        const copy = await api.post<Post>(`/posts/${row.id}/duplicate`);
        toast.show({
          message: t('content.actions.duplicated', { title: nameOf(row) }),
          level: 'success',
          action: { label: t('content.actions.edit_copy'), onClick: () => void navigate(`/edit/${copy.id}`) },
        });
      } catch (error) {
        fail(error);
      } finally {
        await refresh();
      }
    },
    [toast, t, nameOf, fail, refresh, navigate],
  );

  const view = useCallback((row: Row) => {
    window.open(row.link, '_blank', 'noopener');
  }, []);

  const preview = useCallback(
    async (row: Row) => {
      // The window opens during the click, so a popup blocker lets it through; the address follows.
      const win = window.open('', '_blank');
      if (win) win.opener = null;
      try {
        const post = await api.get<Post>(`/posts/${row.id}`, { query: { context: 'edit' } });
        const { url } = await api.post<{ url: string; expiresAt: number }>(`/posts/${row.id}/preview`, {
          title: post.title,
          excerpt: post.excerpt,
          doc: post.doc,
          meta: post.meta,
          layout: post.layout,
        });
        if (win) {
          win.location.replace(url);
        } else {
          toast.show({
            message: t('content.actions.preview_ready', { title: nameOf(row) }),
            action: { label: t('content.actions.open_preview'), onClick: () => void window.open(url, '_blank', 'noopener') },
          });
        }
      } catch (error) {
        win?.close();
        fail(error);
      }
    },
    [toast, t, nameOf, fail],
  );

  return useMemo(
    () => ({ trash, restore, deleteForever, duplicate, view, preview }),
    [trash, restore, deleteForever, duplicate, view, preview],
  );
}
