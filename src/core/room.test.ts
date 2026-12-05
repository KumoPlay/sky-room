import { describe, expect, it } from 'vitest';
import { testModel } from './fixtures';
import type { Placement } from './placement';
import {
  applyAction,
  boxContents,
  boxGone,
  isComplete,
  isTuckedAway,
  isUnpacked,
  misplaced,
  newRoomState,
  restoreRoomState,
  type RoomAction,
  type RoomState,
} from './room';

const model = testModel();
const b1 = model.boxes[0]!;
const b2 = model.boxes[1]!;

const run = (state: RoomState, ...actions: RoomAction[]): RoomState =>
  actions.reduce((s, a) => {
    const next = applyAction(model, s, a);
    if (!next) throw new Error(`refused: ${JSON.stringify(a)}`);
    return next;
  }, state);

/** A liked spot for every test thing. */
const good: Record<string, Placement> = {
  cup: { surface: 'shelf.middle', x: 150, y: 750, flip: false },
  jar: { surface: 'sill', x: 450, y: 400, flip: false },
  book: { surface: 'shelf.top', x: 160, y: 650, flip: false },
  lamp: { surface: 'floor', x: 500, y: 900, flip: false },
  poster: { surface: 'wall', x: 150, y: 200, flip: false },
  rug: { surface: 'floor', x: 300, y: 880, flip: false },
  coat: { surface: 'rail.pegs', x: 760, y: 490, flip: false },
  frame: { surface: 'shelf.top', x: 240, y: 650, flip: false },
  toy: { surface: 'chest.inside', x: 700, y: 870, flip: false },
};

/** Unpacks everything into the good spots, box by box. */
function unpackAll(spots = good): RoomState {
  let state = run(newRoomState(), { type: 'toggle', container: 'chest.lid' });
  for (const box of model.boxes) {
    state = run(state, { type: 'open-box', box: box.id });
    for (const id of box.items) state = run(state, { type: 'take', box: box.id }, { type: 'place', item: id, at: spots[id]! });
  }
  return state;
}

describe('boxes', () => {
  it('open with a tap, then give their things one at a time, in order', () => {
    let state = newRoomState();
    expect(applyAction(model, state, { type: 'take', box: 'b1' })).toBeNull();
    state = run(state, { type: 'open-box', box: 'b1' }, { type: 'take', box: 'b1' });
    expect(state.loose).toBe(b1.items[0]);
    // Only one thing in hand at a time, from any box.
    state = run(state, { type: 'open-box', box: 'b2' });
    expect(applyAction(model, state, { type: 'take', box: 'b2' })).toBeNull();
    expect(applyAction(model, state, { type: 'take', box: 'b1' })).toBeNull();
    state = run(state, { type: 'place', item: 'cup', at: good.cup! });
    expect(state.loose).toBeNull();
    expect(boxContents(state, b1)).toEqual(b1.items.slice(1));
  });

  it('stay while their last thing is still in hand', () => {
    let state = run(newRoomState(), { type: 'open-box', box: 'b1' });
    for (const id of b1.items.slice(0, -1)) state = run(state, { type: 'take', box: 'b1' }, { type: 'place', item: id, at: good[id]! });
    state = run(state, { type: 'take', box: 'b1' });
    expect(boxContents(state, b1)).toEqual([]);
    expect(boxGone(state, b1)).toBe(false);
    state = run(state, { type: 'place', item: state.loose!, at: good[state.loose!]! });
    expect(boxGone(state, b1)).toBe(true);
  });

  it('disappear when empty, except Kumo’s box, which waits for Kumo', () => {
    const state = unpackAll();
    expect(boxGone(state, b1)).toBe(true);
    expect(boxGone(state, b2)).toBe(false);
    expect(boxGone(run(state, { type: 'find-kumo' }), b2)).toBe(true);
  });
});

describe('Kumo', () => {
  it('can be found once its box is open, and only once', () => {
    let state = newRoomState();
    expect(applyAction(model, state, { type: 'find-kumo' })).toBeNull();
    state = run(state, { type: 'open-box', box: 'b2' }, { type: 'find-kumo' });
    expect(state.kumo).toBe(true);
    expect(applyAction(model, state, { type: 'find-kumo' })).toBeNull();
  });

  it('is optional: the room completes without it', () => {
    const state = unpackAll();
    expect(state.kumo).toBe(false);
    expect(isComplete(model, state)).toBe(true);
  });
});

describe('placing and moving', () => {
  it('refuses spots that do not fit, and things that are still in a box', () => {
    let state = run(newRoomState(), { type: 'open-box', box: 'b1' }, { type: 'take', box: 'b1' });
    expect(applyAction(model, state, { type: 'place', item: 'cup', at: { surface: 'wall', x: 100, y: 200, flip: false } })).toBeNull();
    expect(applyAction(model, state, { type: 'place', item: 'jar', at: good.jar! })).toBeNull();
    state = run(state, { type: 'place', item: 'cup', at: good.cup! });
    // A placed thing can move anywhere it fits.
    state = run(state, { type: 'place', item: 'cup', at: { surface: 'floor', x: 500, y: 900, flip: false } });
    expect(state.placed.cup?.surface).toBe('floor');
  });

  it('flips placed things', () => {
    let state = unpackAll();
    state = run(state, { type: 'flip', item: 'cup' });
    expect(state.placed.cup?.flip).toBe(true);
    state = run(state, { type: 'flip', item: 'cup' });
    expect(state.placed.cup?.flip).toBe(false);
  });

  it('never changes the state it is given', () => {
    const before = run(newRoomState(), { type: 'open-box', box: 'b1' });
    const copy = JSON.stringify(before);
    run(before, { type: 'take', box: 'b1' }, { type: 'place', item: 'cup', at: good.cup! });
    expect(JSON.stringify(before)).toBe(copy);
  });

  it('hides things inside a closed chest', () => {
    let state = unpackAll();
    expect(isTuckedAway(model, state, 'toy')).toBe(false);
    state = run(state, { type: 'toggle', container: 'chest.lid' });
    expect(isTuckedAway(model, state, 'toy')).toBe(true);
  });
});

describe('finishing', () => {
  it('is not complete while anything is in a box or in hand', () => {
    let state = run(newRoomState(), { type: 'open-box', box: 'b1' }, { type: 'take', box: 'b1' });
    expect(isUnpacked(model, state)).toBe(false);
    state = run(state, { type: 'place', item: 'cup', at: good.cup! });
    expect(isComplete(model, state)).toBe(false);
  });

  it('lists things that would rather be elsewhere, and completes once they move', () => {
    const elsewhere = { ...good, lamp: { surface: 'shelf.top', x: 200, y: 650, flip: false }, book: { surface: 'floor', x: 500, y: 900, flip: false } };
    let state = unpackAll(elsewhere);
    expect(isUnpacked(model, state)).toBe(true);
    // The lamp likes the shelf top too; only the book is out of place.
    expect(misplaced(model, state)).toEqual(['book']);
    expect(isComplete(model, state)).toBe(false);
    state = run(state, { type: 'place', item: 'book', at: { surface: 'shelf.top', x: 130, y: 650, flip: false } });
    expect(isComplete(model, state)).toBe(true);
  });
});

describe('restoring a saved room', () => {
  it('keeps everything that still fits exactly where it was', () => {
    const state = run(unpackAll(), { type: 'flip', item: 'jar' });
    expect(restoreRoomState(model, state)).toEqual(state);
  });

  it('copes with a room file that changed: unknown things, boxes and surfaces', () => {
    const raw: RoomState = {
      opened: ['b1', 'old-box'],
      loose: 'ghost',
      placed: {
        cup: good.cup!,
        ghost: { surface: 'shelf.top', x: 200, y: 650, flip: false },
        // A surface that no longer exists: the thing goes back into its box.
        jar: { surface: 'old-table.top', x: 10, y: 10, flip: false },
        // Slightly off after a change: it settles on the nearest spot.
        book: { surface: 'shelf.top', x: 160, y: 655, flip: true },
      },
      open: ['chest.lid', 'old.door'],
      kumo: true,
    };
    const state = restoreRoomState(model, raw);
    expect(state.loose).toBeNull();
    expect(Object.keys(state.placed).sort()).toEqual(['book', 'cup']);
    expect(state.placed.book).toEqual({ surface: 'shelf.top', x: 160, y: 650, flip: true });
    expect(state.opened).toEqual(['b1']);
    expect(state.open).toEqual(['chest.lid']);
    expect(boxContents(state, b1)).toEqual(['jar', 'lamp']);
  });

  it('opens a box that something came out of, whatever the save says', () => {
    const state = restoreRoomState(model, { opened: [], loose: 'poster', placed: {}, open: [], kumo: false });
    expect(state.opened).toEqual(['b2']);
    expect(state.loose).toBe('poster');
  });
});
