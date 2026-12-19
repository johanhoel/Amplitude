// The Edit of a site block (PLAN 12.6): the block as the site shows it, rendered on the client from the editor
// context, with a note in the block's own root element while there is nothing to show.
import { createElement, useMemo, type JSX } from 'react';
import type { BlockEditProps } from '../editor/api';
import styles from './Blocks.module.css';
import { cx, useAttrs, useRootProps, type RootExtra } from './common';
import { markupToReact } from './markup';
import { useSiteMarkup } from './site';

export interface SiteBlockProps {
  p: BlockEditProps;
  /** The root element when the block renders nothing, as its render() would write it with content. */
  tag: string;
  extra?: RootExtra;
  /** The attributes the fallback root is built from, when render() passes blockAttrs only some of them. */
  rootAttrs?: Readonly<Record<string, unknown>>;
  /** i18n key of the note shown when the block has nothing to show. Default: the loading note. */
  empty?: string;
  /** Values for the note. */
  vars?: Record<string, string | number>;
}

export function SiteBlock({ p, tag, extra, rootAttrs, empty = 'blocks.site.loading', vars }: SiteBlockProps): JSX.Element {
  const split = useSiteMarkup(p);
  const attrs = useAttrs(p);
  const root = useRootProps(p, rootAttrs ?? attrs, extra);
  const children = useMemo(() => (split === null || split.blank ? null : markupToReact(split.inner)), [split]);
  if (split === null || split.blank || children === null) {
    // i18n-keys: blocks.site.loading
    const key = p.ctx.editor === null ? 'blocks.site.loading' : empty;
    const note = createElement(tag === 'ul' || tag === 'ol' ? 'li' : 'span', { className: styles.note }, p.ctx.t(key, vars));
    return createElement(tag, root, note);
  }
  const props: Record<string, unknown> = { ...p.shellProps, className: cx(split.className, p.shellProps.className) };
  if (split.id !== undefined) props['id'] = split.id;
  if (split.style !== undefined) props['style'] = split.style;
  if (split.tag === 'form') props['onSubmit'] = (event: Event) => event.preventDefault();
  return createElement(split.tag, props, ...children);
}
