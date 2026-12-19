// The address of core/embed (PLAN 4.5, 12.6, 14.9): a link from an allowed provider, or a pasted <iframe> map
// snippet, resolved with GET /api/v1/embed/resolve into the provider, its id and a suggested aspect. The frame
// title and the aspect are plain fields below.
import type { EmbedAspect, EmbedProvider } from '@folio/shared/util';
import { EMBED_PROVIDER_NAMES, isEmbedProvider } from '@folio/shared/util';
import { useState, type FormEvent } from 'react';
import { api, isApiError } from '../../../app/api';
import { useT } from '../../../app/i18n';
import { Button, Field, TextInput, useAnnounce } from '../../../ui';
import { useEditor } from '../../store/context';
import { useBlock } from '../../store/selectors';
import styles from '../Inspector.module.css';

/** The answer of GET /api/v1/embed/resolve. */
export interface EmbedResolved {
  provider: EmbedProvider;
  embedId: string;
  src: string;
  aspect: EmbedAspect;
}

/** Resolves a pasted address; null when no allowed provider matches it (422 embed_provider_not_allowed). */
export async function resolveEmbed(input: string, signal?: AbortSignal): Promise<EmbedResolved | null> {
  try {
    return await api.get<EmbedResolved>('/embed/resolve', { query: { url: input.trim() }, ...(signal ? { signal } : {}) });
  } catch (error) {
    if (isApiError(error) && error.status === 422) return null;
    throw error;
  }
}

/** The stored url: the address as pasted, or the src of a pasted <iframe> snippet. */
export function embedUrlOf(input: string, resolved: EmbedResolved): string {
  const text = input.trim();
  return text.startsWith('<') ? resolved.src : text;
}

export function EmbedInspector({ blockId }: { blockId: string }) {
  const t = useT();
  const editor = useEditor();
  const announce = useAnnounce();
  const block = useBlock(blockId);
  const stored = typeof block?.attrs['url'] === 'string' ? block.attrs['url'] : '';
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (block === undefined) return null;
  const provider = block.attrs['provider'];
  const value = draft ?? stored;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || value.trim() === '') return;
    setBusy(true);
    try {
      const resolved = await resolveEmbed(value);
      if (resolved === null) {
        setError(t('editor.inspector.embed_not_allowed'));
        return;
      }
      setError(null);
      setDraft(null);
      editor.actions.updateAttrs(blockId, {
        url: embedUrlOf(value, resolved),
        provider: resolved.provider,
        embedId: resolved.embedId,
        aspect: resolved.aspect,
      });
      announce(t('editor.inspector.embed_set', { provider: EMBED_PROVIDER_NAMES[resolved.provider] }));
    } catch (failure) {
      setError(isApiError(failure) && failure.message !== '' ? failure.message : t('editor.inspector.embed_failed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className={styles.embedForm} onSubmit={(event) => void submit(event)} noValidate>
      <Field
        label={t('editor.inspector.attr.url')}
        help={isEmbedProvider(provider) ? t('editor.inspector.embed_from', { provider: EMBED_PROVIDER_NAMES[provider] }) : t('editor.inspector.help.embed_url')}
        error={error}
        id={`fo-inspector-${blockId}-url`}
      >
        <TextInput
          value={value}
          onChange={(event) => {
            setDraft(event.target.value);
            setError(null);
          }}
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
        />
      </Field>
      <Button type="submit" variant="secondary" size="small" busy={busy} disabled={value.trim() === '' || value === stored}>
        {t('editor.inspector.embed_apply')}
      </Button>
    </form>
  );
}
