// core/button (PLAN 4.5): an <a> that is also the rich text field of its label. The link does nothing on the
// canvas; the toolbar's link button sets the address and the new tab choice in a small dialog.
import type { ButtonAttrs } from '@folio/shared/blocks';
import { isAllowedUrl } from '@folio/shared/util';
import { Link } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import type { BlockEditProps } from '../editor/api';
import { Button, Checkbox, Field, IconButton, Popover, TextInput, useAnnounce } from '../ui';
import styles from './Blocks.module.css';
import { defineModule, mod, useAttrs, useRootProps } from './common';

function LinkControl(p: BlockEditProps<ButtonAttrs>) {
  const a = useAttrs(p);
  const { t } = p.ctx;
  const announce = useAnnounce();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [newTab, setNewTab] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fieldId = `fo-block-${useId()}-link`;
  const show = () => {
    setUrl(a.href);
    setNewTab(a.newTab);
    setError(null);
    setOpen(true);
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    const href = url.trim();
    if (href !== '' && !isAllowedUrl(href)) {
      setError(t('blocks.button.link_invalid'));
      return;
    }
    p.setAttrs({ href, newTab: href === '' ? false : newTab });
    setOpen(false);
    announce(t(href === '' ? 'blocks.button.link_removed' : 'blocks.button.link_saved'));
  };
  const remove = () => {
    p.setAttrs({ href: '', newTab: false });
    setOpen(false);
    announce(t('blocks.button.link_removed'));
  };
  return (
    <>
      <IconButton
        ref={anchor}
        icon={Link}
        label={t(a.href === '' ? 'blocks.button.link_add' : 'blocks.button.link_edit')}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : show())}
      />
      <Popover open={open} onClose={() => setOpen(false)} anchor={anchor} label={t('blocks.button.link')}>
        {/* Keys typed here stay out of the toolbar's arrow-key handling; Escape still closes the popover. */}
        <form
          className={styles.linkForm}
          noValidate
          onSubmit={save}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') event.stopPropagation();
          }}
        >
          <Field label={t('blocks.button.link_url')} help={t('blocks.button.link_help')} error={error} id={fieldId}>
            <TextInput
              value={url}
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => {
                setUrl(event.target.value);
                setError(null);
              }}
            />
          </Field>
          <Checkbox label={t('blocks.button.new_tab')} checked={newTab} onChange={(event) => setNewTab(event.target.checked)} />
          <div className={styles.linkActions}>
            {a.href !== '' ? (
              <Button size="small" variant="danger" onClick={remove}>
                {t('blocks.button.link_remove')}
              </Button>
            ) : null}
            <Button size="small" variant="primary" type="submit">
              {t('blocks.button.link_save')}
            </Button>
          </div>
        </form>
      </Popover>
    </>
  );
}

export const buttonEdit = defineModule<ButtonAttrs>({
  type: 'core/button',
  Edit(p) {
    const a = useAttrs(p);
    const root = useRootProps(p, a, {
      class: [`fo-button-${a.variant}`, mod('button', a.size, 'm'), a.fullWidth ? 'fo-button-full' : null],
    });
    const { RichText } = p;
    return <RichText attr="label" tag="a" rootProps={root} />;
  },
  Toolbar(p) {
    return <LinkControl {...p} />;
  },
});
