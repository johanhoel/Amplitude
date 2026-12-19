// core/embed (PLAN 4.5, 12.6, 14.9): a video, audio or map from an allowed provider. The canvas shows the same
// click-to-load notice as the site, so editing a page loads nothing from the provider until the editor asks for
// it. An embed without an address shows a field for one, resolved with GET /api/v1/embed/resolve.
import type { EmbedAttrs } from '@folio/shared/blocks';
import { buildEmbed, EMBED_PROVIDER_MEDIA, EMBED_PROVIDER_NAMES } from '@folio/shared/util';
import { SquarePlay } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { resolveEmbed, embedUrlOf } from '../editor/inspector/core';
import { Button, useAnnounce } from '../ui';
import styles from './Blocks.module.css';
import { cx, defineModule, isActive, keepKeys, useAttrs, useRootProps, type RootExtra } from './common';

/** The provider names, for "supported providers" texts. */
const PROVIDERS = Object.values(EMBED_PROVIDER_NAMES).join(', ');

function embedOf(attrs: Partial<EmbedAttrs>) {
  return typeof attrs.provider === 'string' && typeof attrs.embedId === 'string' ? buildEmbed(attrs.provider, attrs.embedId) : null;
}

/**
 * The site adds the aspect class when the figure has a caption. The canvas also shows an empty caption while the
 * block is active, so it adds the class whenever the figcaption is there: the box keeps its ratio and the load
 * button does not move between pointerdown and click.
 */
function rootExtra(a: EmbedAttrs, provider: string | null, withCaption: boolean): RootExtra {
  const cls = provider === null ? [] : [`fo-embed--${provider}`];
  if (withCaption) cls.push(`fo-aspect-${a.aspect.replace('/', '-')}`);
  return { class: cls, style: { 'aspect-ratio': /^[1-9]\d{0,2}\/[1-9]\d{0,2}$/.test(a.aspect) ? a.aspect : '16/9' } };
}

export const embedEdit = defineModule<EmbedAttrs>({
  type: 'core/embed',
  needsPlaceholder: (block) => embedOf(block.attrs) === null,
  Placeholder(p) {
    const a = useAttrs(p);
    const root = useRootProps(p, a, { class: [], style: {} });
    const announce = useAnnounce();
    const { t } = p.ctx;
    const [input, setInput] = useState(a.url);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const ids = useId();
    const inputId = `fo-embed-${ids}-url`;
    const helpId = `fo-embed-${ids}-help`;
    const errorId = `fo-embed-${ids}-error`;
    const submit = (event: FormEvent) => {
      event.preventDefault();
      const value = input.trim();
      if (value === '') {
        setError(t('blocks.embed.url_required'));
        return;
      }
      setBusy(true);
      setError(null);
      resolveEmbed(value)
        .then((resolved) => {
          if (resolved === null) {
            setError(t('blocks.embed.not_allowed', { providers: PROVIDERS }));
            return;
          }
          p.setAttrs({ url: embedUrlOf(value, resolved), provider: resolved.provider, embedId: resolved.embedId, aspect: resolved.aspect });
          announce(t('blocks.embed.added', { provider: EMBED_PROVIDER_NAMES[resolved.provider] }));
        })
        .catch(() => setError(t('blocks.embed.resolve_failed')))
        .finally(() => setBusy(false));
    };
    return (
      <figure {...root} className={cx(root.className, styles.placeholder)}>
        <span className={styles.placeholderIcon} aria-hidden="true">
          <SquarePlay size={24} aria-hidden="true" focusable="false" />
        </span>
        <span className={styles.placeholderTitle}>{t('blocks.embed.title')}</span>
        <span id={helpId} className={styles.placeholderHelp}>
          {t('blocks.embed.placeholder_help', { providers: PROVIDERS })}
        </span>
        <form className={styles.embedForm} noValidate onSubmit={submit} onKeyDown={keepKeys}>
          <label className={styles.embedLabel} htmlFor={inputId}>
            {t('blocks.embed.url_label')}
            <input
              id={inputId}
              className={styles.embedInput}
              type="text"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              value={input}
              aria-describedby={error === null ? helpId : `${errorId} ${helpId}`}
              aria-invalid={error === null ? undefined : true}
              onChange={(event) => {
                setInput(event.target.value);
                setError(null);
              }}
            />
          </label>
          <Button type="submit" size="small" variant="primary" busy={busy}>
            {t('blocks.embed.submit')}
          </Button>
          {error !== null ? (
            <p id={errorId} className={styles.embedError} role="alert">
              {error}
            </p>
          ) : null}
        </form>
      </figure>
    );
  },
  Edit(p) {
    const a = useAttrs(p);
    const info = embedOf(a);
    const withCaption = a.caption.length > 0 || isActive(p);
    const root = useRootProps(p, a, rootExtra(a, info?.provider ?? null, withCaption));
    const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
    const { t } = p.ctx;
    const { RichText } = p;
    if (info === null) return <figure {...root} />;
    const provider = EMBED_PROVIDER_NAMES[info.provider];
    const title = a.title.trim() !== '' ? a.title.trim() : t('blocks.embed.frame_title', { provider });
    // i18n-keys: blocks.embed.load_video blocks.embed.load_audio blocks.embed.load_map
    const load = t(`blocks.embed.load_${EMBED_PROVIDER_MEDIA[info.provider]}`);
    return (
      <figure {...root}>
        {loadedSrc === info.src ? (
          <iframe
            src={info.src}
            title={title}
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
            allow="encrypted-media; picture-in-picture; fullscreen"
          />
        ) : (
          <div className="fo-embed-ph">
            <p>{t('blocks.embed.notice', { provider })}</p>
            <button type="button" onKeyDown={keepKeys} onClick={() => setLoadedSrc(info.src)}>
              {load}
            </button>{' '}
            <a href={info.url} target="_blank" rel="noopener noreferrer">
              {t('blocks.embed.open', { provider })}
            </a>
          </div>
        )}
        {withCaption ? <RichText attr="caption" tag="figcaption" /> : null}
      </figure>
    );
  },
});
