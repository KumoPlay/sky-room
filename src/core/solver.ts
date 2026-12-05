import { likedSurfaces, likes, type ItemModel, type RoomModel } from './model';
import { canPlace, placedCentre, resolveDrop, spotsOn, type Placement } from './placement';

/**
 * Can this room be finished? Unpacks it the way a player would (box by box,
 * in order) and puts each thing where it likes to go. Each try is made by
 * "dragging" the thing to the spot with the game's own drop code, so a room
 * that passes can really be finished by hand.
 */
export interface SolveResult {
  ok: boolean;
  placed: Record<string, Placement>;
  /** The first thing that found no liked spot (when not ok). */
  stuck: string | null;
}

/** The order things come out: box by box, as listed. */
export function unpackOrder(model: RoomModel): ItemModel[] {
  const out: ItemModel[] = [];
  for (const box of model.boxes) for (const id of box.items) {
    const item = model.itemById.get(id);
    if (item) out.push(item);
  }
  return out;
}

/** A few spread-out liked spots for a thing, each checked by dropping it there. */
function choices(model: RoomModel, placed: Record<string, Placement>, item: ItemModel, open: ReadonlySet<string>): Placement[] {
  const out: Placement[] = [];
  const seen = new Set<string>();
  // Hooks before bare wall, for a neater fallback layout (coats on pegs). Otherwise the room's own order.
  const rank = (s: { kind: string }) => (s.kind === 'hooks' ? 0 : 1);
  for (const surface of likedSurfaces(model, item).sort((a, b) => rank(a) - rank(b))) {
    const spots = spotsOn(model, placed, item, surface, 8);
    // First, middle and last spot of each surface: different enough to get out of a tight corner.
    const picks = [spots[0], spots[Math.floor(spots.length / 2)], spots[spots.length - 1]];
    for (const spot of picks) {
      if (!spot) continue;
      const centre = placedCentre(model, item, spot);
      if (!centre) continue;
      const landed = resolveDrop(model, placed, item.id, centre[0], centre[1], open);
      if (!landed) continue;
      const surface2 = model.surfaceById.get(landed.surface);
      if (!surface2 || !likes(item, surface2) || !canPlace(model, placed, item.id, landed, open)) continue;
      const key = `${landed.surface}:${landed.x}:${landed.y}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(landed);
    }
  }
  return out;
}

export function solveRoom(model: RoomModel, budget = 4000): SolveResult {
  const order = unpackOrder(model);
  const open = new Set(model.containerByKey.keys());
  const placed: Record<string, Placement> = {};
  let steps = 0;
  let deepest = 0;

  const place = (index: number): boolean => {
    if (index >= order.length) return true;
    deepest = Math.max(deepest, index);
    const item = order[index]!;
    for (const spot of choices(model, placed, item, open)) {
      steps += 1;
      if (steps > budget) return false;
      placed[item.id] = spot;
      if (place(index + 1)) return true;
      delete placed[item.id];
    }
    return false;
  };

  const ok = place(0);
  return { ok, placed: ok ? placed : {}, stuck: ok ? null : (order[deepest]?.id ?? null) };
}
