// How the list view names a block (PLAN 12.8): its anchor, else the first 40 characters of its text, else the
// block type's title. "Move to" uses the same names for its positions.
import type { Translate } from '@folio/shared/i18n';
import { textOf, type RichTextValue } from '@folio/shared/richtext';
import type { SlotRules } from '../dnd/slots';

export const LABEL_LENGTH = 40;

/** The block type's translated title, or the type itself when no plugin registers it. */
export function typeTitle(rules: Pick<SlotRules, 'registry'>, t: Translate, type: string): string {
  const key = rules.registry.get(type)?.title;
  return key === undefined ? type : t(key);
}

/** The first rich text of a block as one line of plain text, cut at LABEL_LENGTH characters. */
export function blockText(rules: SlotRules, id: string): string {
  const rec = rules.state.byId[id];
  if (rec === undefined) return '';
  const fields = Object.keys(rules.registry.get(rec.type)?.richText ?? {}).filter((key) => !key.includes('*'));
  for (const key of fields) {
    const value = rec.attrs[key];
    if (value === undefined || value === null) continue;
    const text = textOf(value as RichTextValue).replace(/\s+/g, ' ').trim();
    if (text === '') continue;
    return text.length > LABEL_LENGTH ? `${text.slice(0, LABEL_LENGTH).trimEnd()}\u2026` : text;
  }
  return '';
}

/** The anchor of a block, when it has one. */
export function blockAnchor(rules: SlotRules, id: string): string {
  const anchor = rules.state.byId[id]?.attrs['anchor'];
  return typeof anchor === 'string' ? anchor : '';
}

/** The list view label: the anchor, the text, or the title. */
export function blockLabel(rules: SlotRules, t: Translate, id: string): string {
  const anchor = blockAnchor(rules, id);
  if (anchor !== '') return anchor;
  const text = blockText(rules, id);
  if (text !== '') return text;
  const type = rules.state.byId[id]?.type;
  return type === undefined ? id : typeTitle(rules, t, type);
}
