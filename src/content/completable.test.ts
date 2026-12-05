import { describe, expect, it } from 'vitest';
import {
  applyAction,
  boxContents,
  isComplete,
  isUnpacked,
  likes,
  misplaced,
  newRoomState,
  solveRoom,
  unpackOrder,
  type RoomState,
} from '../core';
import { loadRoom, rooms } from '.';

/**
 * The promise every room makes: it can be finished. For each room, the solver
 * unpacks box by box, in order, and finds a liked spot for each thing by
 * dragging it there with the game's own drop code. Then the same moves are
 * played through the game's rules, from opening the first box to "complete".
 */
describe.each(rooms.map((r) => [r.id, r] as const))('room %s', (_id, room) => {
  it('can be finished with the things and spots it defines', async () => {
    const model = await loadRoom(room);
    const solved = solveRoom(model);
    expect(solved.stuck, `stuck on "${solved.stuck}"`).toBeNull();
    expect(solved.ok).toBe(true);

    let state: RoomState = newRoomState();
    // Open every container, as a player would to put things inside.
    for (const key of model.containerByKey.keys()) state = applyAction(model, state, { type: 'toggle', container: key })!;
    for (const item of unpackOrder(model)) {
      const box = model.boxes.find((b) => b.id === item.box)!;
      if (!state.opened.includes(box.id)) state = applyAction(model, state, { type: 'open-box', box: box.id })!;
      expect(boxContents(state, box)[0]).toBe(item.id);
      state = applyAction(model, state, { type: 'take', box: box.id })!;
      expect(state.loose).toBe(item.id);
      const next = applyAction(model, state, { type: 'place', item: item.id, at: solved.placed[item.id]! });
      expect(next, `placing ${item.id}`).not.toBeNull();
      state = next!;
      expect(likes(item, model.surfaceById.get(state.placed[item.id]!.surface)!)).toBe(true);
    }
    expect(isUnpacked(model, state)).toBe(true);
    expect(misplaced(model, state)).toEqual([]);
    expect(isComplete(model, state)).toBe(true);
  });
});
