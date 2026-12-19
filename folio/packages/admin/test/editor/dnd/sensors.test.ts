// The dnd ids, the keyboard path's keys, the text guard of the pointer sensors and folioCollision (PLAN 12.7).
import type { ClientRect, Collision, DroppableContainer } from '@dnd-kit/core';
import { describe, expect, it } from 'vitest';
import { folioCollision, NO_PICK, type CollisionData, type CollisionRuntime } from '../../../src/editor/dnd/collision';
import {
  blockDragId,
  dropId,
  libraryDragId,
  mediaDragId,
  parseDragId,
  parseDropId,
  patternDragId,
  rowDragId,
} from '../../../src/editor/dnd/ids';
import { isLiftKey, keyboardDragAction } from '../../../src/editor/dnd/keyboard';
import { startsOnText } from '../../../src/editor/dnd/pointer';
import { containerAxis, type Rect, type SlotEnv } from '../../../src/editor/dnd/slots';
import { bid, group, makeEditor, para } from '../store/fixtures';

describe('dnd ids', () => {
  it('prefixes each kind of draggable and droppable', () => {
    expect(blockDragId('b_abc')).toBe('blk:b_abc');
    expect(rowDragId('b_abc')).toBe('row:b_abc');
    expect(libraryDragId('core/heading')).toBe('lib:core/heading');
    expect(patternDragId('hero')).toBe('pat:hero');
    expect(mediaDragId(12)).toBe('med:12');
    expect(dropId('canvas', 'b_abc')).toBe('ctr:b_abc');
    expect(dropId('list', 'root')).toBe('lst:root');
  });

  it('parses them back, and nothing else', () => {
    expect(parseDragId('row:b_abc')).toEqual({ kind: 'row', value: 'b_abc' });
    expect(parseDragId('lib:core/heading')).toEqual({ kind: 'lib', value: 'core/heading' });
    expect(parseDragId('xyz:1')).toBeNull();
    expect(parseDragId(5)).toBeNull();
    expect(parseDropId('lst:b_abc')).toEqual({ surface: 'list', containerId: 'b_abc' });
    expect(parseDropId('ctr:root')).toEqual({ surface: 'canvas', containerId: 'root' });
    expect(parseDropId('row:b_abc')).toBeNull();
  });
});

describe('keyboard path', () => {
  const key = (k: string, mods: Partial<KeyboardEvent> = {}) =>
    ({ key: k, code: k === ' ' ? 'Space' : k, altKey: false, ctrlKey: false, metaKey: false, ...mods }) as KeyboardEvent;

  it('lifts with Space only', () => {
    expect(isLiftKey(key(' '))).toBe(true);
    expect(isLiftKey(key('Enter'))).toBe(false);
  });

  it.each([
    [' ', 'drop'],
    ['Enter', 'drop'],
    ['Escape', 'cancel'],
    ['ArrowUp', 'up'],
    ['ArrowLeft', 'up'],
    ['ArrowDown', 'down'],
    ['ArrowRight', 'down'],
    ['Tab', 'hold'],
    ['a', null],
  ])('%j while lifted does %s', (k, action) => {
    expect(keyboardDragAction(key(k))).toBe(action);
  });

  it('leaves keys with Ctrl, Alt or Meta to the page', () => {
    expect(keyboardDragAction(key('ArrowDown', { ctrlKey: true }))).toBeNull();
    expect(keyboardDragAction(key(' ', { altKey: true }))).toBeNull();
  });
});

describe('text never starts a drag', () => {
  it('skips fields and editable text', () => {
    document.body.innerHTML = `
      <div id="handle"><span id="icon"></span></div>
      <input id="field" />
      <textarea id="area"></textarea>
      <div contenteditable="true"><p id="text">x</p></div>
      <div contenteditable="false"><span id="locked"></span></div>`;
    const el = (id: string) => document.getElementById(id);
    expect(startsOnText(el('handle'))).toBe(false);
    expect(startsOnText(el('icon'))).toBe(false);
    expect(startsOnText(el('field'))).toBe(true);
    expect(startsOnText(el('area'))).toBe(true);
    expect(startsOnText(el('text'))).toBe(true);
    expect(startsOnText(el('locked'))).toBe(false);
    expect(startsOnText(null)).toBe(false);
  });
});

describe('folioCollision', () => {
  const P1 = bid('p1');
  const P2 = bid('p2');
  const G1 = bid('g1');

  function setup(over: Partial<CollisionRuntime> = {}) {
    const h = makeEditor([para(P1), group(G1, [para(P2)])]);
    const rules = { state: h.s(), registry: h.editor.registry };
    const canvasRects: Record<string, Rect> = { [P1]: { left: 0, top: 0, right: 800, bottom: 100 }, [G1]: { left: 0, top: 100, right: 800, bottom: 300 } };
    const listRects: Record<string, Rect> = { [P1]: { left: 900, top: 0, right: 1100, bottom: 30 }, [G1]: { left: 900, top: 30, right: 1100, bottom: 90 } };
    const env = (surface: 'canvas' | 'list'): SlotEnv => ({
      ...rules,
      rect: (id) => (surface === 'canvas' ? canvasRects : listRects)[id],
      orientation: (id) => (surface === 'list' ? 'vertical' : containerAxis(rules, id)),
    });
    const drops: Record<string, Rect> = {
      'canvas:root': { left: 0, top: 0, right: 800, bottom: 400 },
      [`canvas:${G1}`]: { left: 0, top: 100, right: 800, bottom: 300 },
      'list:root': { left: 900, top: 0, right: 1100, bottom: 400 },
      [`list:${G1}`]: { left: 900, top: 30, right: 1100, bottom: 90 },
    };
    const runtime: CollisionRuntime = {
      dragged: { kind: 'insert', blocks: [para(bid('new'))] },
      keyboardPick: null,
      dropRect: (surface, id) => drops[`${surface}:${id}`],
      env,
      ...over,
    };
    const containers = ['ctr:root', `ctr:${G1}`, 'lst:root', `lst:${G1}`].map((id) => ({ id }) as unknown as DroppableContainer);
    const detect = folioCollision(() => runtime);
    const run = (x: number, y: number): Collision[] =>
      detect({
        active: {} as never,
        collisionRect: {} as ClientRect,
        droppableRects: new Map(),
        droppableContainers: containers,
        pointerCoordinates: { x, y },
      });
    return { run, h };
  }

  it('names the surface root and carries the slot in data', () => {
    const { run } = setup();
    const [hit] = run(100, 30);
    expect(hit?.id).toBe('ctr:root');
    expect((hit?.data as CollisionData).pick.slot).toEqual({ parentId: 'root', index: 0 });
    expect((hit?.data as CollisionData).surface).toBe('canvas');
  });

  it('uses the list view when the pointer is over it', () => {
    const { run } = setup();
    const [hit] = run(1000, 60);
    expect(hit?.id).toBe('lst:root');
    expect((hit?.data as CollisionData).pick.containerId).toBe(G1);
  });

  it('gives nothing outside every drop area', () => {
    const { run } = setup();
    expect(run(5000, 5000)).toEqual([]);
  });

  it('returns the keyboard pick during a keyboard drag', () => {
    const pick = { ...NO_PICK, containerId: 'root', slot: { parentId: 'root', index: 1 } };
    const { run } = setup({ keyboardPick: { pick, surface: 'list' } });
    const [hit] = run(100, 30);
    expect(hit?.id).toBe('lst:root');
    expect((hit?.data as CollisionData).pick).toBe(pick);
  });
});
