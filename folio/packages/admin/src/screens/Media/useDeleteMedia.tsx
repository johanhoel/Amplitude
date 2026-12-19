// Delete to the trash (PLAN 7.4, 13.6): one confirm, and when the server answers 409 `in_use`, a second one that
// names the posts that use the item before it goes anyway (?force=1). Files move to uploads/.trash/.
import type { Media } from '@folio/shared/hooks';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { api, isApiError, type ApiErrorDetail } from '../../app/api';
import { errorText } from '../../app/errors';
import { useT } from '../../app/i18n';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { MEDIA_QUERY_KEY, mediaName } from '../../ui/MediaPicker';
import { useToast } from '../../ui/Toast';
import styles from './Media.module.css';

type Target = Pick<Media, 'id' | 'title' | 'originalName'>;

interface DeleteState {
  media: Target;
  /** Set once the server said the item is in use: the texts of its usage. */
  usedIn: string[] | null;
}

export interface DeleteMedia {
  /** Asks, then moves the item to the trash; `onDeleted` runs after it went. */
  request(media: Target, onDeleted?: () => void): void;
  /** The confirm dialogs; render it once on the screen. */
  dialog: ReactNode;
}

export function useDeleteMedia(): DeleteMedia {
  const t = useT();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [state, setState] = useState<DeleteState | null>(null);
  const [after, setAfter] = useState<{ run?: () => void }>({});
  const [busy, setBusy] = useState(false);

  const run = async (force: boolean) => {
    if (!state) return;
    const { media } = state;
    setBusy(true);
    try {
      await api.del(`/media/${media.id}`, force ? { query: { force: 1 } } : undefined);
      setState(null);
      toast.show({ message: t('media.delete.done', { name: mediaName(media) }), level: 'success' });
      // The details dialog closes first. While it is open its query for the item is live, and refreshing or
      // removing that query would load the trashed item again: a 404.
      after.run?.();
      const itemKey = [...MEDIA_QUERY_KEY, 'item', media.id];
      await queryClient.invalidateQueries({
        queryKey: MEDIA_QUERY_KEY,
        predicate: (query) => !(query.queryKey[1] === itemKey[1] && query.queryKey[2] === itemKey[2]),
      });
      queryClient.removeQueries({ queryKey: itemKey, type: 'inactive' });
    } catch (error) {
      if (!force && isApiError(error) && error.code === 'in_use') {
        const usedIn = error.details.map((d: ApiErrorDetail) => d.message).filter((m) => m !== '');
        setState({ media, usedIn });
      } else {
        setState(null);
        toast.show({ message: errorText(error, t), level: 'error' });
      }
    } finally {
      setBusy(false);
    }
  };

  const name = state ? mediaName(state.media) : '';
  const dialog = (
    <ConfirmDialog
      open={state !== null}
      title={state?.usedIn ? t('media.delete.in_use_title') : t('media.delete.title')}
      confirmLabel={state?.usedIn ? t('media.delete.anyway') : t('media.delete.confirm')}
      danger
      busy={busy}
      onCancel={() => setState(null)}
      onConfirm={() => void run(state?.usedIn !== null && state?.usedIn !== undefined)}
    >
      {state?.usedIn ? (
        <>
          <p>{t('media.delete.in_use_text', { name, count: state.usedIn.length })}</p>
          {state.usedIn.length > 0 ? (
            <ul className={styles.usedInList}>
              {state.usedIn.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          ) : null}
        </>
      ) : (
        <p>{t('media.delete.text', { name })}</p>
      )}
    </ConfirmDialog>
  );

  return {
    request: (media, onDeleted) => {
      setAfter({ run: onDeleted });
      setState({ media, usedIn: null });
    },
    dialog,
  };
}
