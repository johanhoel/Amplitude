// One column of block changes (PLAN 12.11): every block that was added, removed, changed or moved, with its
// title and a status written out, so color is never the only cue. Changed text shows a word diff in <ins> and
// <del> with visually hidden "added" and "removed" labels; other attribute changes are listed by name; a moved
// block says where it came from. Unchanged blocks are counted, not listed.
import type { BlockRegistry } from '@folio/shared/registry';
import { textOf, type RichTextValue } from '@folio/shared/richtext';
import type { Block, BlockDiff, FolioDoc } from '@folio/shared/schema';
import { Fragment, useMemo } from 'react';
import { useT } from '../../app/i18n';
import { blocksById, type WordOp } from './diff';
import styles from './History.module.css';

export interface BlockDiffViewProps {
  diff: readonly BlockDiff[];
  from: FolioDoc;
  to: FolioDoc;
  registry: Pick<BlockRegistry, 'get'>;
  /** The changes of the title and the excerpt, shown first. */
  fields?: readonly { label: string; words: readonly WordOp[] }[];
  className?: string;
}

const PREVIEW_LENGTH = 160;

/** The first text of a block, for added and removed rows. */
function previewText(block: Block | undefined, registry: Pick<BlockRegistry, 'get'>): string {
  if (block === undefined) return '';
  const def = registry.get(block.type);
  const keys = [...Object.keys(def?.richText ?? {}).filter((k) => !k.includes('*')), ...(def?.translatable ?? [])];
  for (const key of keys) {
    const value = block.attrs[key];
    const text = typeof value === 'string' ? value : value === undefined || value === null ? '' : textOf(value as RichTextValue);
    const line = text.replace(/\s+/g, ' ').trim();
    if (line !== '') return line.length > PREVIEW_LENGTH ? `${line.slice(0, PREVIEW_LENGTH).trimEnd()}\u2026` : line;
  }
  return '';
}

export function Words({ words }: { words: readonly WordOp[] }) {
  const t = useT();
  return (
    <p className={styles.words}>
      {words.map((w, i) => (
        <Fragment key={i}>
          {w.op === 'eq' ? (
            w.text
          ) : w.op === 'ins' ? (
            <ins className={styles.ins}>
              <span className="fo-visually-hidden">{t('editor.diff.ins_start')}</span>
              {w.text}
              <span className="fo-visually-hidden">{t('editor.diff.ins_end')}</span>
            </ins>
          ) : (
            <del className={styles.del}>
              <span className="fo-visually-hidden">{t('editor.diff.del_start')}</span>
              {w.text}
              <span className="fo-visually-hidden">{t('editor.diff.del_end')}</span>
            </del>
          )}
        </Fragment>
      ))}
    </p>
  );
}

/** 'Columns > Column 2 > 3' as "position 3 in Columns > Column 2"; a top-level '3' as "position 3". */
function placeText(path: string, t: (key: string, vars?: Record<string, string | number>) => string): string {
  const parts = path.split(' > ');
  const position = parts.pop() ?? path;
  return parts.length === 0 ? t('editor.diff.place_top', { position }) : t('editor.diff.place_in', { position, container: parts.join(' > ') });
}

function shortValue(value: unknown): string {
  if (value === undefined || value === null || value === '') return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  return '';
}

export function BlockDiffView({ diff, from, to, registry, fields = [], className }: BlockDiffViewProps) {
  const t = useT();
  const before = useMemo(() => blocksById(from), [from]);
  const after = useMemo(() => blocksById(to), [to]);
  const changed = diff.filter((d) => d.status !== 'same');
  const unchanged = diff.length - changed.length;
  const fieldRows = fields.filter((f) => f.words.some((w) => w.op !== 'eq'));
  const title = (type: string) => {
    const key = registry.get(type)?.title;
    return key === undefined ? type : t(key);
  };

  // i18n-keys: editor.diff.status_added editor.diff.status_removed editor.diff.status_changed editor.diff.status_moved
  return (
    <div className={[styles.diff, className].filter(Boolean).join(' ')} data-fo-diff="">
      {fieldRows.length === 0 && changed.length === 0 ? <p className={styles.none}>{t('editor.diff.no_changes')}</p> : null}
      {fieldRows.length > 0 ? (
        <ul className={styles.rows}>
          {fieldRows.map((f) => (
            <li key={f.label} className={`${styles.row} ${styles.changed}`} data-status="changed">
              <p className={styles.rowHead}>
                <span className={styles.rowTitle}>{f.label}</span>
                <span className={styles.badge}>{t('editor.diff.status_changed')}</span>
              </p>
              <Words words={f.words} />
            </li>
          ))}
        </ul>
      ) : null}
      {changed.length > 0 ? (
        <ol className={styles.rows}>
          {changed.map((d) => {
            const block = d.status === 'removed' ? before.get(d.id) : after.get(d.id);
            const preview = d.status === 'added' || d.status === 'removed' || (d.status === 'moved' && !d.words) ? previewText(block, registry) : '';
            return (
              <li key={d.id} className={`${styles.row} ${styles[d.status] ?? ''}`} data-status={d.status} data-block-diff={d.id}>
                <p className={styles.rowHead}>
                  <span className={styles.rowTitle}>{title(d.type)}</span>
                  <span className={styles.badge}>{t(`editor.diff.status_${d.status}`)}</span>
                </p>
                {d.fromPath !== undefined && d.toPath !== undefined ? (
                  <p className={styles.movedLine}>
                    <span aria-hidden="true">{'\u2192'} </span>
                    {t('editor.diff.moved', { from: placeText(d.fromPath, t), to: placeText(d.toPath, t) })}
                  </p>
                ) : null}
                {preview !== '' ? <p className={d.status === 'removed' ? styles.removedText : styles.preview}>{preview}</p> : null}
                {d.words ? <Words words={d.words} /> : null}
                {d.attrs && d.attrs.length > 0 ? (
                  <ul className={styles.attrs}>
                    {d.attrs.map((a) => {
                      const fromText = shortValue(a.from);
                      const toText = shortValue(a.to);
                      return (
                        <li key={a.name}>
                          {fromText !== '' || toText !== ''
                            ? t('editor.diff.attr_from_to', { block: title(d.type), name: a.name, from: fromText || t('editor.diff.empty'), to: toText || t('editor.diff.empty') })
                            : t('editor.diff.attr_changed', { block: title(d.type), name: a.name })}
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : null}
      {unchanged > 0 ? <p className={styles.none}>{t('editor.diff.unchanged', { count: unchanged })}</p> : null}
    </div>
  );
}
