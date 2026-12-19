// The revisions screen's block diff (PLAN 12.11) is diffDocs of @folio/shared/schema, given the editor's registry
// and the admin's translations: word changes in text, attribute changes, added and removed blocks in place, and
// moves with their translated 'Columns > Column 2 > 1' paths. The cases of diffDocs itself are in the shared tests.
import { diffDocs } from '@folio/shared/schema';
import { describe, expect, it } from 'vitest';
import { createEnglishTranslate } from '../../../src/app/i18n';
import { blocksById } from '../../../src/editor/history/diff';
import { TITLES, nestedCatalog } from '../dnd/catalogs';
import { bid, columns, doc, heading, image, para, testRegistry } from '../store/fixtures';

const t = createEnglishTranslate({ ...nestedCatalog('en'), ...TITLES });
const registry = testRegistry();

const P1 = bid('p1');
const P2 = bid('p2');
const P3 = bid('p3');
const H1 = bid('h1');
const I1 = bid('i1');
const C1 = bid('c1');

describe('the revisions diff', () => {
  it('lists added, removed, changed and unchanged blocks in order, with the word diff of the changed text', () => {
    const from = doc(heading(H1, 'Welcome'), para(P1, 'First paragraph'), para(P2, 'Going away'));
    const to = doc(heading(H1, 'Welcome'), para(P1, 'First new paragraph'), para(P3, 'Fresh'));
    const diff = diffDocs(from, to, registry, t);
    expect(diff.map((d) => [d.id, d.status])).toEqual([
      [H1, 'same'],
      [P1, 'changed'],
      [P2, 'removed'],
      [P3, 'added'],
    ]);
    expect(diff[1]?.words?.filter((w) => w.op === 'ins').map((w) => w.text.trim())).toEqual(['new']);
  });

  it('names the containers of a move in the admin language', () => {
    const from = doc(image(I1), columns(C1, [[para(P1, 'Left')], []]));
    const to = doc(columns(C1, [[para(P1, 'Left')], [image(I1)]]));
    const moved = diffDocs(from, to, registry, t).find((d) => d.id === I1);
    expect(moved).toMatchObject({ status: 'moved', fromPath: '1', toPath: 'Columns > Column 2 > 1' });
  });

  it('finds the blocks of both documents by id for the rows', () => {
    const blocks = blocksById(doc(columns(C1, [[para(P1, 'Left')], [image(I1)]])));
    expect(blocks.get(I1)?.type).toBe('core/image');
    expect(blocks.get(P1)?.type).toBe('core/paragraph');
    expect(blocks.get(C1)?.inner).toHaveLength(2);
  });
});
