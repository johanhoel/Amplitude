// A rich text field that is not being edited (PLAN 12.4): the markup of the same renderInline, renderParagraphs
// and renderList the server uses, written with dangerouslySetInnerHTML (this file is the one place in the editor
// the ESLint allowlist permits it; the markup is escaped by those renderers). A click mounts the live editor in
// its place with the caret where the click was.
import { escapeHtml } from '@folio/shared/render';
import {
  renderInline,
  renderList,
  renderParagraphs,
  type InlineRenderContext,
  type RichTextKind,
} from '@folio/shared/richtext';
import { useMemo, type ElementType, type HTMLAttributes, type MouseEvent, type Ref } from 'react';
import { fieldValue, isEmptyValue } from '../store/text';
import { labelIn, useTokens } from './token-node';

/** The inner markup of a field: for a list, its items without the `<ul>` or `<ol>` (the field's tag is that). */
export function staticMarkup(kind: RichTextKind, value: unknown, placeholder: string | null, ctx?: InlineRenderContext): string {
  const empty = isEmptyValue(kind, value);
  const hint = placeholder !== null && empty ? ` data-fo-placeholder="${escapeHtml(placeholder)}"` : '';
  if (kind === 'list') {
    if (empty && hint !== '') return `<li${hint}></li>`;
    return renderList(fieldValue('list', value), ctx)
      .value.replace(/^<(ul|ol)\b[^>]*>/, '')
      .replace(/<\/(ul|ol)>$/, '');
  }
  if (kind === 'paragraphs') {
    if (empty && hint !== '') return `<p${hint}></p>`;
    return renderParagraphs(fieldValue('paragraphs', value), ctx).value;
  }
  return renderInline(fieldValue('inline', value), ctx).value;
}

export interface StaticInlineProps extends Omit<HTMLAttributes<HTMLElement>, 'children' | 'dangerouslySetInnerHTML' | 'onClick'> {
  tag: string;
  kind: RichTextKind;
  value: unknown;
  /** Translated placeholder, shown while the field is empty; null hides it. */
  placeholder: string | null;
  ref?: Ref<HTMLElement>;
  /** `start` of an ordered list field. */
  start?: number;
  /** Called with the click position; the caller mounts the live editor. */
  onActivate(point: { x: number; y: number }): void;
}

export function StaticInline({ tag, kind, value, placeholder, onActivate, ref, ...rest }: StaticInlineProps) {
  // Re-render when the token labels arrive.
  const tokens = useTokens();
  const html = useMemo(
    () => staticMarkup(kind, value, placeholder, { token: (name) => labelIn(tokens, name) }),
    [kind, value, placeholder, tokens],
  );
  const empty = isEmptyValue(kind, value);
  const onClick = (event: MouseEvent<HTMLElement>) => {
    if (event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
    // A text selection made by dragging stays a selection.
    const selection = window.getSelection();
    if (selection !== null && !selection.isCollapsed && event.currentTarget.contains(selection.anchorNode)) return;
    event.preventDefault();
    onActivate({ x: event.clientX, y: event.clientY });
  };
  const Tag = tag as ElementType;
  return (
    <Tag
      {...rest}
      ref={ref}
      onClick={onClick}
      data-fo-rich-text={kind}
      data-fo-placeholder={kind === 'inline' && empty && placeholder !== null ? placeholder : undefined}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
