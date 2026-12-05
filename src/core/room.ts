import { likes, type BoxModel, type RoomModel } from './model';
import { canPlace, placedCentre, resolveDrop, type Placement } from './placement';

/**
 * One room being unpacked or rearranged. Plain data, saved as it is.
 * What is still in each box is not stored: it is worked out from the room file
 * (everything in the box that is neither placed nor in hand), so a room file
 * that changes in an update never leaves a box out of step.
 */
export interface RoomState {
  /** Boxes whose flaps are open. */
  opened: string[];
  /** The thing taken out of a box and not put anywhere yet (floats above its box). */
  loose: string | null;
  /** Where every put-away thing is. */
  placed: Record<string, Placement>;
  /** Containers (cabinets, chests) standing open. */
  open: string[];
  /** Kumo has been found in this room. */
  kumo: boolean;
}

export type RoomAction =
  | { type: 'open-box'; box: string }
  | { type: 'take'; box: string }
  | { type: 'place'; item: string; at: Placement }
  | { type: 'flip'; item: string }
  | { type: 'toggle'; container: string }
  | { type: 'find-kumo' };

export const newRoomState = (): RoomState => ({ opened: [], loose: null, placed: {}, open: [], kumo: false });

/** A finished room, rearranged freely: everything placed, every box opened (only Kumo's can still be waiting). */
export const freeRoomState = (placed: Record<string, Placement>, open: string[], kumo: boolean, boxes: string[]): RoomState => ({
  opened: [...boxes],
  loose: null,
  placed: { ...placed },
  open: [...open],
  kumo,
});

/** What is still in a box, in the order it comes out. */
export function boxContents(state: RoomState, box: BoxModel): string[] {
  return box.items.filter((id) => !(id in state.placed) && id !== state.loose);
}

/**
 * A box disappears once it is empty and its last thing has been put down,
 * except Kumo's, which waits until Kumo is found.
 */
export function boxGone(state: RoomState, box: BoxModel): boolean {
  if (!state.opened.includes(box.id) || (state.loose !== null && box.items.includes(state.loose))) return false;
  return boxContents(state, box).length === 0 && (!box.kumo || state.kumo);
}

/** Every box is empty and nothing is in hand. */
export function isUnpacked(model: RoomModel, state: RoomState): boolean {
  return state.loose === null && model.items.every((it) => it.id in state.placed);
}

/** Placed things that are not where they like to be. */
export function misplaced(model: RoomModel, state: RoomState): string[] {
  const out: string[] = [];
  for (const [id, p] of Object.entries(state.placed)) {
    const item = model.itemById.get(id);
    const surface = model.surfaceById.get(p.surface);
    if (item && (!surface || !likes(item, surface))) out.push(id);
  }
  return out;
}

/** All unpacked and everything somewhere it likes. Kumo does not matter. */
export function isComplete(model: RoomModel, state: RoomState): boolean {
  return isUnpacked(model, state) && misplaced(model, state).length === 0;
}

const openSet = (state: RoomState): ReadonlySet<string> => new Set(state.open);

/**
 * Applies one action. Returns the new state, or null when the action does not
 * make sense right now (the caller then gives a gentle wiggle instead).
 * Never changes the state it is given.
 */
export function applyAction(model: RoomModel, state: RoomState, action: RoomAction): RoomState | null {
  switch (action.type) {
    case 'open-box': {
      const box = model.boxes.find((b) => b.id === action.box);
      if (!box || state.opened.includes(box.id)) return null;
      return { ...state, opened: [...state.opened, box.id] };
    }
    case 'take': {
      const box = model.boxes.find((b) => b.id === action.box);
      if (!box || !state.opened.includes(box.id) || state.loose !== null) return null;
      const next = boxContents(state, box)[0];
      return next ? { ...state, loose: next } : null;
    }
    case 'place': {
      const { item, at } = action;
      if (!model.itemById.has(item)) return null;
      if (state.loose !== item && !(item in state.placed)) return null;
      if (!canPlace(model, state.placed, item, at, openSet(state))) return null;
      return { ...state, loose: state.loose === item ? null : state.loose, placed: { ...state.placed, [item]: { ...at } } };
    }
    case 'flip': {
      const p = state.placed[action.item];
      if (!p) return null;
      return { ...state, placed: { ...state.placed, [action.item]: { ...p, flip: !p.flip } } };
    }
    case 'toggle': {
      if (!model.containerByKey.has(action.container)) return null;
      const open = state.open.includes(action.container)
        ? state.open.filter((c) => c !== action.container)
        : [...state.open, action.container];
      return { ...state, open };
    }
    case 'find-kumo': {
      const box = model.boxes.find((b) => b.kumo);
      if (state.kumo || !box || !state.opened.includes(box.id)) return null;
      return { ...state, kumo: true };
    }
  }
}

/** Is the container this placed thing is inside closed? (Then it is hidden.) */
export function isTuckedAway(model: RoomModel, state: RoomState, itemId: string): boolean {
  const p = state.placed[itemId];
  const container = p ? model.surfaceById.get(p.surface)?.container : null;
  return !!container && !state.open.includes(container);
}

/**
 * Makes a saved state fit the current room file, keeping as much as possible:
 * things stay where they were when that is still fine, settle nearby when the
 * room changed a little, and go back into their box otherwise. Unknown boxes,
 * things and containers are dropped. Never throws.
 */
export function restoreRoomState(model: RoomModel, raw: RoomState): RoomState {
  const state = newRoomState();
  state.kumo = raw.kumo === true;
  state.open = raw.open.filter((c) => model.containerByKey.has(c));
  // Let things settle even inside containers that are closed now; they are only hidden.
  const all = new Set(model.containerByKey.keys());
  for (const [id, p] of Object.entries(raw.placed)) {
    const item = model.itemById.get(id);
    if (!item) continue;
    if (canPlace(model, state.placed, id, p, all)) {
      state.placed[id] = { surface: p.surface, x: p.x, y: p.y, flip: p.flip === true };
      continue;
    }
    // The surface moved or changed: find the nearest spot to where it used to be.
    const centre = model.surfaceById.has(p.surface) ? placedCentre(model, item, p) : null;
    const spot = centre ? resolveDrop(model, state.placed, id, centre[0], centre[1], all, p.flip === true) : null;
    if (spot) state.placed[id] = spot;
  }
  if (raw.loose && model.itemById.has(raw.loose) && !(raw.loose in state.placed)) state.loose = raw.loose;
  // A box that something came out of is open, whatever the save says.
  for (const box of model.boxes) {
    const touched = box.items.some((id) => id in state.placed || id === state.loose);
    if (raw.opened.includes(box.id) || touched) state.opened.push(box.id);
  }
  return state;
}
