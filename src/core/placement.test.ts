import { describe, expect, it } from 'vitest';
import { testModel } from './fixtures';
import { canPlace, placedRect, resolveDrop, type Placement } from './placement';
import { pickAt } from './pick';
import { newRoomState } from './room';

const model = testModel();
const none = new Set<string>();
const chestOpen = new Set(['chest.lid']);

/** Drop a thing with its centre at (cx, cy). */
const drop = (id: string, cx: number, cy: number, placed: Record<string, Placement> = {}, open = none) =>
  resolveDrop(model, placed, id, cx, cy, open);

describe('the room model', () => {
  it('puts furniture surfaces where the pieces stand', () => {
    expect(model.problems).toEqual([]);
    const top = model.surfaceById.get('shelf.top');
    expect(top).toMatchObject({ kind: 'line', x1: 105, x2: 295, y: 650 });
    expect(model.surfaceById.get('shelf.middle')).toMatchObject({ slots: [150, 200, 250], headroom: 60 });
    expect(model.surfaceById.get('rail.pegs')).toMatchObject({ points: [[760, 490], [840, 490]] });
    expect(model.surfaceById.get('chest.inside')?.container).toBe('chest.lid');
  });

  it('lists problems in plain words instead of failing', () => {
    const broken = testModel([{ id: 'ghost', art: 'i/none', mount: 'stand', material: 'paper', ok: ['shelf'] }]);
    expect(broken.problems.some((p) => p.includes('no picture'))).toBe(true);
  });
});

describe('dropping on shelves and tops', () => {
  it('snaps a thing onto a top when its bottom is near it', () => {
    // cup is 40 tall: centre 30 above the top line puts its bottom 10 above it.
    expect(drop('cup', 210, 620)).toEqual({ surface: 'shelf.top', x: 210, y: 650, flip: false });
  });

  it('slides along to the nearest gap instead of overlapping a neighbour', () => {
    const placed = { book: { surface: 'shelf.top', x: 200, y: 650, flip: false } };
    const p = drop('cup', 205, 630, placed)!;
    expect(p.surface).toBe('shelf.top');
    // book is 60 wide, cup 40: they may overlap by 14% of 40 = 5.6 at most.
    expect(Math.abs(p.x - 200)).toBeGreaterThanOrEqual(50 - 5.6);
    expect(canPlace(model, placed, 'cup', p)).toBe(true);
  });

  it('uses the nearest free slot on a slotted shelf', () => {
    expect(drop('cup', 190, 730)).toMatchObject({ surface: 'shelf.middle', x: 200 });
    const placed = { jar: { surface: 'shelf.middle', x: 200, y: 750, flip: false } };
    expect([150, 250]).toContain(drop('cup', 205, 730, placed)!.x);
  });

  it('keeps tall things off a shelf with too little headroom', () => {
    const p = drop('lamp', 200, 700);
    expect(p?.surface).not.toBe('shelf.middle');
    expect(canPlace(model, {}, 'lamp', { surface: 'shelf.middle', x: 200, y: 750, flip: false })).toBe(false);
  });

  it('does not let a thing stick far past the end of a shelf', () => {
    expect(canPlace(model, {}, 'cup', { surface: 'shelf.top', x: 290, y: 650, flip: false })).toBe(false);
    expect(canPlace(model, {}, 'cup', { surface: 'shelf.top', x: 280, y: 650, flip: false })).toBe(true);
  });
});

describe('hooks', () => {
  it('hangs a thing on the nearest free peg', () => {
    // coat is 80 tall and hangs from its top-centre, so its centre is 40 below the peg.
    expect(drop('coat', 765, 535)).toEqual({ surface: 'rail.pegs', x: 760, y: 490, flip: false });
    const placed = { coat: { surface: 'rail.pegs', x: 760, y: 490, flip: false } };
    expect(drop('frame', 830, 515, placed)).toMatchObject({ surface: 'rail.pegs', x: 840 });
    expect(drop('frame', 790, 515, placed)).toMatchObject({ surface: 'rail.pegs', x: 840 });
  });
});

describe('walls', () => {
  it('never covers the window', () => {
    const p = drop('poster', 500, 300)!;
    expect(p.surface).toBe('wall');
    const r = placedRect(model, model.itemById.get('poster')!, p)!;
    const clear = r[0] + r[2] <= 403 || r[0] >= 597 || r[1] + r[3] <= 203 || r[1] >= 397;
    expect(clear).toBe(true);
  });

  it('keeps wall things from overlapping each other', () => {
    const placed = { poster: { surface: 'wall', x: 200, y: 300, flip: false } };
    const p = drop('frame', 200, 330, placed)!;
    expect(p.surface).toBe('wall');
    expect(canPlace(model, placed, 'frame', p)).toBe(true);
    expect(canPlace(model, placed, 'frame', { surface: 'wall', x: 200, y: 310, flip: false })).toBe(false);
  });

  it('lets a thing that can stand or hang do either', () => {
    expect(drop('frame', 200, 620)?.surface).toBe('shelf.top');
    expect(drop('frame', 100, 200)?.surface).toBe('wall');
  });
});

describe('wall shelves and sills', () => {
  it('keep things on them clear of pictures on the wall, and the other way round', () => {
    // The sill (y 400) is the room's own, fixed to the wall. A poster hung right above it reaches down over it.
    const poster = { surface: 'wall', x: 300, y: 310, flip: false };
    expect(canPlace(model, { poster }, 'jar', { surface: 'sill', x: 420, y: 400, flip: false })).toBe(true);
    const low = { surface: 'wall', x: 420, y: 330, flip: false };
    expect(canPlace(model, {}, 'poster', low)).toBe(false); // the window is in the way anyway
    const jar = { surface: 'sill', x: 590, y: 400, flip: false };
    expect(canPlace(model, { jar }, 'poster', { surface: 'wall', x: 640, y: 330, flip: false })).toBe(false);
    expect(canPlace(model, {}, 'poster', { surface: 'wall', x: 640, y: 330, flip: false })).toBe(true);
    expect(canPlace(model, { jar }, 'poster', { surface: 'wall', x: 700, y: 330, flip: false })).toBe(true);
  });
});

describe('the floor', () => {
  it('stands things on the floor, not inside furniture', () => {
    const p = drop('lamp', 500, 850)!;
    expect(p).toMatchObject({ surface: 'floor', x: 500, y: 900 });
    // Right where the shelf stands, it moves out of the way.
    const q = drop('lamp', 200, 790)!;
    expect(q.surface).toBe('floor');
    expect(canPlace(model, {}, 'lamp', q)).toBe(true);
  });

  it('never stands a thing behind furniture, where it would be hidden', () => {
    expect(canPlace(model, {}, 'lamp', { surface: 'floor', x: 700, y: 840, flip: false })).toBe(false);
    expect(canPlace(model, {}, 'lamp', { surface: 'floor', x: 700, y: 940, flip: false })).toBe(true);
  });

  it('lays rugs under furniture, but not on top of other rugs', () => {
    const rug = { surface: 'floor', x: 300, y: 880, flip: false };
    expect(canPlace(model, {}, 'rug', rug)).toBe(true);
    const twin = testModel([
      { id: 'rug', art: 'i/rug', mount: 'lie', material: 'fabric', ok: ['floor'] },
      { id: 'rug2', art: 'i/rug', mount: 'lie', material: 'fabric', ok: ['floor'] },
    ]);
    expect(canPlace(twin, { rug }, 'rug2', { ...rug, x: 320 })).toBe(false);
    expect(canPlace(twin, { rug }, 'rug2', { ...rug, x: 600 })).toBe(true);
  });
});

describe('containers', () => {
  it('only takes things while open', () => {
    expect(drop('toy', 700, 850)?.surface).not.toBe('chest.inside');
    expect(drop('toy', 700, 850, {}, chestOpen)).toMatchObject({ surface: 'chest.inside', y: 870 });
    expect(canPlace(model, {}, 'toy', { surface: 'chest.inside', x: 700, y: 870, flip: false }, none)).toBe(false);
  });
});

describe('dropping far from everything', () => {
  it('lands nowhere, so the thing goes back', () => {
    expect(drop('cup', 500, -300)).toBeNull();
    expect(drop('coat', 500, 1400)).toBeNull();
  });

  it('refuses spots a thing physically cannot use', () => {
    expect(canPlace(model, {}, 'poster', { surface: 'shelf.top', x: 200, y: 650, flip: false })).toBe(false);
    expect(canPlace(model, {}, 'cup', { surface: 'wall', x: 100, y: 200, flip: false })).toBe(false);
  });
});

describe('picking things up', () => {
  const state = { ...newRoomState(), placed: { cup: { surface: 'shelf.top', x: 200, y: 650, flip: false } } };

  it('finds the thing under a finger, with a fingertip-sized area for small things', () => {
    expect(pickAt(model, state, 200, 630, 0)).toEqual({ kind: 'item', id: 'cup' });
    expect(pickAt(model, state, 200, 600, 0)).toEqual({ kind: 'none' });
    expect(pickAt(model, state, 200, 600, 80)).toEqual({ kind: 'item', id: 'cup' });
  });

  it('lets furniture cover a rug lying under it', () => {
    const rug = { ...newRoomState(), placed: { rug: { surface: 'floor', x: 700, y: 900, flip: false } } };
    // On the chest: the chest, not the rug under it.
    expect(pickAt(model, rug, 700, 890, 0)).toEqual({ kind: 'container', key: 'chest.lid', owner: 'chest' });
    // Beside the chest, the rug can be picked up.
    expect(pickAt(model, rug, 615, 900, 0)).toEqual({ kind: 'item', id: 'rug' });
  });

  it('keeps the fingertip area for small things on top of furniture', () => {
    // Just beside the cup, on the shelf's own picture: still the cup.
    expect(pickAt(model, state, 230, 655, 80)).toEqual({ kind: 'item', id: 'cup' });
    // Without a fingertip area, the shelf covers that spot.
    expect(pickAt(model, state, 230, 655, 0)).toEqual({ kind: 'furniture', id: 'shelf' });
  });

  it('cannot touch things in a closed chest, and opens the chest instead', () => {
    const inChest = { ...newRoomState(), placed: { toy: { surface: 'chest.inside', x: 700, y: 870, flip: false } } };
    expect(pickAt(model, inChest, 700, 850, 0)).toEqual({ kind: 'container', key: 'chest.lid', owner: 'chest' });
    expect(pickAt(model, { ...inChest, open: ['chest.lid'] }, 700, 850, 0)).toEqual({ kind: 'item', id: 'toy' });
  });
});
