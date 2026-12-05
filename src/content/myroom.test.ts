import { describe, expect, it } from 'vitest';
import { hasArt, loadArt } from '../art';
import {
  canPlace,
  myRoomRoomState,
  movePiece,
  newSave,
  pieceFits,
  removePiece,
  resolvePieceDrop,
  roomUnlocks,
  type SaveState,
} from '../core';
import { artBox } from '../art';
import {
  catalogFor,
  floorById,
  freshMyRoom,
  furnitureById,
  myRoomArtNames,
  myRoomContent,
  myRoomModel,
  rooms,
  shellById,
  thingByRef,
  wallpaperById,
} from '.';

const withDone = (ids: string[], kumo: string[] = []): SaveState => {
  const save = newSave();
  for (const id of ids) save.rooms[id] = { done: '2026-11-30', kumo: kumo.includes(id) ? '2026-11-30' : '', layout: null };
  for (const id of kumo) save.rooms[id] ??= { done: '', kumo: '2026-11-30', layout: null };
  return save;
};

describe('My Room content', () => {
  it('names only things, pieces, patterns and pictures that exist', () => {
    const c = myRoomContent;
    expect(shellById(c.shell)).toBeDefined();
    expect(wallpaperById(c.wallpaper)).toBeDefined();
    expect(floorById(c.floor)).toBeDefined();
    for (const p of c.starter.furniture) expect(furnitureById(p), p).toBeDefined();
    for (const w of c.starter.wallpapers) expect(wallpaperById(w), w).toBeDefined();
    for (const f of c.starter.floors) expect(floorById(f), f).toBeDefined();
    for (const d of [...c.starter.items, ...c.kumo]) expect(hasArt(d.art), d.art).toBe(true);
    expect(c.kumo.length, 'one Kumo keepsake per room').toBeGreaterThanOrEqual(rooms.length);
  });

  it('starts with a layout where everything fits', async () => {
    const state = freshMyRoom();
    await loadArt(myRoomArtNames(state, catalogFor(newSave())));
    const model = myRoomModel(state);
    const room = myRoomRoomState(state);
    expect(model.furniture).toHaveLength(state.furniture.length);
    for (const t of state.things) {
      const { [t.uid]: self, ...others } = room.placed;
      expect(canPlace(model, others, t.uid, self!, null), `${t.ref} on ${t.surface}`).toBe(true);
    }
  });
});

describe('the My Room drawer', () => {
  it('starts with the starter set, and grows with finished rooms and Kumo finds', () => {
    const first = catalogFor(newSave());
    expect(first.things.map((t) => t.ref)).toEqual(myRoomContent.starter.items.map((d) => `my-room/${d.id}`));
    const room = rooms[0]!;
    const later = catalogFor(withDone([room.id], [room.id]));
    for (const id of room.unlocks.items) expect(later.things.some((t) => t.ref === `${room.id}/${id}`), id).toBe(true);
    for (const p of room.unlocks.furniture) expect(later.pieces).toContain(p);
    expect(later.things.some((t) => t.ref === `kumo/${myRoomContent.kumo[0]!.id}`)).toBe(true);
  });

  it('finds every thing by its ref, and lists what a room adds', () => {
    const save = withDone(rooms.map((r) => r.id), rooms.map((r) => r.id));
    for (const t of catalogFor(save).things) expect(thingByRef(t.ref), t.ref).toBeDefined();
    const gained = roomUnlocks(rooms[0]!, 0, true, myRoomContent);
    expect(gained.things.length).toBe(rooms[0]!.unlocks.items.length + 1);
  });
});

describe('furniture in My Room', () => {
  it('moves with everything on it, and mirrors it when flipped', async () => {
    const state = freshMyRoom();
    await loadArt(myRoomArtNames(state, catalogFor(newSave())));
    const shelf = state.furniture[0]!;
    const moved = movePiece(state, shelf.uid, shelf.x + 50, shelf.y, shelf.flip);
    for (const t of state.things.filter((t) => t.surface.startsWith(`${shelf.uid}.`))) {
      expect(moved.things.find((m) => m.uid === t.uid)!.x).toBe(t.x + 50);
    }
    const flipped = movePiece(state, shelf.uid, shelf.x, shelf.y, !shelf.flip);
    const plant = state.things.find((t) => t.surface === `${shelf.uid}.top`)!;
    expect(flipped.things.find((t) => t.uid === plant.uid)!.x).toBe(shelf.x - (plant.x - shelf.x));
    const gone = removePiece(state, shelf.uid);
    expect(gone.things.some((t) => t.surface.startsWith(`${shelf.uid}.`))).toBe(false);
  });

  it('only stands where there is floor and nothing in the way', async () => {
    const state = freshMyRoom();
    await loadArt(myRoomArtNames(state, catalogFor(newSave())));
    const model = myRoomModel(state);
    const room = myRoomRoomState(state);
    const bed = furnitureById('small-bed')!;
    const box = artBox(bed.art)!;
    // Right on top of the shelf: no. A free spot nearby: yes.
    const shelf = state.furniture[0]!;
    expect(pieceFits(model, room, bed, box, null, shelf.x, shelf.y, false)).toBe(false);
    const spot = resolvePieceDrop(model, removeAllBut(room), bed, box, null, 500, 950, false);
    expect(spot).not.toBeNull();
    // Hanging pieces go on the wall, not the floor.
    const rail = furnitureById('peg-rail')!;
    expect(pieceFits(model, room, rail, artBox(rail.art)!, null, 300, 1060, false)).toBe(false);
    expect(pieceFits(model, room, rail, artBox(rail.art)!, null, 300, 520, false)).toBe(true);
  });
});

/** The room with only its rug left (so a big piece has room to land in the test). */
function removeAllBut(room: ReturnType<typeof myRoomRoomState>) {
  const placed = Object.fromEntries(Object.entries(room.placed).filter(([, p]) => p.surface === 'floor'));
  return { ...room, placed };
}
