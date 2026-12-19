// The drag announcements (PLAN 12.7, 12.14, 13.11): every event in all five shipped languages, with the same
// placeholders as English, and the English texts of the plan.
import { isPluralMessage, type Message } from '@folio/shared/i18n';
import { describe, expect, it } from 'vitest';
import {
  ANNOUNCEMENT_PARTS,
  ANNOUNCEMENTS,
  cancelMessage,
  dropMessage,
  liftMessage,
  moveMessage,
  refusedMessage,
  type AnnounceContext,
  type DndEvent,
} from '../../../src/editor/dnd/announcements';
import type { Dragged } from '../../../src/editor/dnd/slots';
import { bid, columns, heading, makeEditor, para } from '../store/fixtures';
import { editorI18n, LANGUAGES, nestedCatalog } from './catalogs';

const EVENTS: DndEvent[] = ['lift', 'move', 'drop', 'cancel', 'refused'];

/** The {placeholders} of a message, every plural form together. */
function placeholdersOf(message: Message): string[] {
  const texts = isPluralMessage(message) ? Object.values(message).filter((v): v is string => typeof v === 'string') : [message as string];
  const names = new Set<string>();
  for (const text of texts) for (const m of text.matchAll(/\{(\w+)\}/g)) names.add(m[1] as string);
  return [...names].sort();
}

describe('announcement catalogs', () => {
  const keys = [...EVENTS.flatMap((e) => ANNOUNCEMENTS[e]), ...ANNOUNCEMENT_PARTS];

  it('names every event', () => {
    for (const event of EVENTS) expect(ANNOUNCEMENTS[event].length).toBeGreaterThan(0);
  });

  describe.each(LANGUAGES)('%s', (lang) => {
    const catalog = nestedCatalog(lang, 'dnd');

    it.each(keys.map((k) => [k.key, k.placeholders] as const))('%s has the placeholders %j', (key, placeholders) => {
      const message = catalog[key];
      expect(message, `${lang} lacks ${key}`).toBeDefined();
      expect(placeholdersOf(message as Message)).toEqual([...placeholders].sort());
    });

    it('has the same keys as English, and no empty text', () => {
      expect(Object.keys(catalog).sort()).toEqual(Object.keys(nestedCatalog('en', 'dnd')).sort());
      for (const [key, message] of Object.entries(catalog)) {
        const texts = isPluralMessage(message) ? Object.values(message) : [message];
        for (const text of texts) expect(String(text).trim(), key).not.toBe('');
      }
    });
  });
});

describe('announcement texts', () => {
  const H1 = bid('h1');
  const P1 = bid('p1');
  const C1 = bid('c1');

  /** Heading at position 3 of 12 in the first column of a columns block. */
  function setup() {
    const first = [para(bid('a0')), para(bid('a1')), heading(H1, 'Title'), ...Array.from({ length: 9 }, (_, i) => para(bid(`a${i + 3}`)))];
    const second = Array.from({ length: 11 }, (_, i) => para(bid(`b${i}`)));
    const h = makeEditor([para(P1), columns(C1, [first, second])]);
    const [col1, col2] = h.s().children[C1] ?? [];
    return { h, col1: col1 as string, col2: col2 as string };
  }

  const ctxOf = (h: ReturnType<typeof makeEditor>, lang: (typeof LANGUAGES)[number] = 'en'): AnnounceContext => ({
    state: h.s(),
    registry: h.editor.registry,
    t: editorI18n(lang).t,
  });

  it('says the English of the plan', () => {
    const { h, col2 } = setup();
    const ctx = ctxOf(h);
    const dragged: Dragged = { kind: 'move', ids: [H1] };
    expect(liftMessage(ctx, dragged)).toBe('Picked up Heading. Position 3 of 12 in Columns, column 1.');
    expect(moveMessage(ctx, dragged, { parentId: col2, index: 3 })).toBe('Heading moved to position 4 of 12 in Columns, column 2.');
    expect(dropMessage(ctx, dragged, { parentId: col2, index: 3 })).toBe('Heading dropped at position 4 of 12 in Columns, column 2.');
    expect(cancelMessage(ctx, dragged)).toBe('Move canceled. Heading is back at position 3 of 12 in Columns, column 1.');
    expect(refusedMessage(ctx, dragged, C1)).toBe('Heading cannot go into Columns.');
    expect(refusedMessage(ctx, dragged, col2)).toBe('Heading cannot go into Columns, column 2.');
  });

  it('names several blocks with a count and the page as the page', () => {
    const { h } = setup();
    const ctx = ctxOf(h);
    const many: Dragged = { kind: 'move', ids: [bid('a0'), bid('a1')] };
    expect(moveMessage(ctx, many, { parentId: 'root', index: 0 })).toBe('2 blocks moved to position 1 of 4 on the page.');
    const fresh: Dragged = { kind: 'insert', blocks: [para(bid('new'))] };
    expect(liftMessage(ctx, fresh)).toBe('Picked up Paragraph.');
    expect(cancelMessage(ctx, fresh)).toBe('Move canceled. Paragraph was not added.');
  });

  it.each(LANGUAGES)('fills every placeholder in %s', (lang) => {
    const { h, col2 } = setup();
    const ctx = ctxOf(h, lang);
    const dragged: Dragged = { kind: 'move', ids: [H1] };
    const many: Dragged = { kind: 'move', ids: [bid('a0'), bid('a1')] };
    const fresh: Dragged = { kind: 'insert', blocks: [para(bid('new'))] };
    const texts = [
      liftMessage(ctx, dragged),
      moveMessage(ctx, dragged, { parentId: col2, index: 3 }),
      dropMessage(ctx, dragged, { parentId: col2, index: 3 }),
      cancelMessage(ctx, dragged),
      refusedMessage(ctx, dragged, col2),
      moveMessage(ctx, many, { parentId: 'root', index: 0 }),
      liftMessage(ctx, fresh),
      cancelMessage(ctx, fresh),
    ];
    for (const text of texts) {
      expect(text).not.toMatch(/[{}]/);
      expect(text).not.toMatch(/editor\.dnd\./);
    }
    // The numbers reach the text in every language.
    expect(texts[0]).toContain('3');
    expect(texts[0]).toContain('12');
    expect(texts[1]).toContain('4');
    // The English and the translation differ: the catalog was used.
    if (lang !== 'en') expect(texts[0]).not.toBe(liftMessage(ctxOf(h, 'en'), dragged));
  });
});
