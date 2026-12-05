import { pointInRect } from './geometry';
import type { RoomModel } from './model';
import { placedLayer, placedRect } from './placement';
import { isTuckedAway, type RoomState } from './room';

/** What a finger landed on inside the room. */
export type RoomTarget =
  | { kind: 'item'; id: string }
  | { kind: 'container'; key: string; owner: string }
  | { kind: 'furniture'; id: string }
  | { kind: 'none' };

/**
 * The thing under a point (room units): whatever is drawn on top there wins,
 * so a rug half under the chest is not picked up by a tap on the chest.
 * Furniture counts as a cover (a tap on a container opens or closes it; other
 * furniture is reported as furniture, which only My Room uses). Small things get a bigger touch area
 * (`minSize` units across, about a fingertip) when nothing else is right
 * under the finger, or when they sit on top of the furniture that is.
 * Things in closed containers cannot be touched.
 */
export function pickAt(model: RoomModel, state: RoomState, x: number, y: number, minSize: number): RoomTarget {
  let top: { target: RoomTarget; layer: number } | null = null;
  const offer = (target: RoomTarget, layer: number) => {
    if (!top || layer >= top.layer) top = { target, layer };
  };
  for (const f of model.furniture) {
    for (const c of f.containers) {
      const open = state.open.includes(c.key);
      if (open && c.frontRect && pointInRect(x, y, c.frontRect)) offer({ kind: 'container', key: c.key, owner: f.id }, f.z + 0.4);
      else if (pointInRect(x, y, c.hit)) offer({ kind: 'container', key: c.key, owner: f.id }, f.z);
    }
    if (pointInRect(x, y, f.rect) && !f.containers.some((c) => pointInRect(x, y, c.hit))) offer({ kind: 'furniture', id: f.id }, f.z);
  }
  let near: { id: string; d: number } | null = null;
  for (const [id, p] of Object.entries(state.placed)) {
    const item = model.itemById.get(id);
    if (!item || isTuckedAway(model, state, id)) continue;
    const r = placedRect(model, item, p);
    if (!r) continue;
    const layer = placedLayer(model, item, p);
    if (pointInRect(x, y, r)) {
      offer({ kind: 'item', id }, layer);
      continue;
    }
    const mx = Math.max(0, (minSize - r[2]) / 2);
    const my = Math.max(0, (minSize - r[3]) / 2);
    if (x < r[0] - mx || x > r[0] + r[2] + mx || y < r[1] - my || y > r[1] + r[3] + my) continue;
    // A fingertip near a small thing: only if nothing drawn above it is right under the finger.
    const covered = top !== null && (top as { layer: number }).layer > layer;
    const d = Math.hypot(x - (r[0] + r[2] / 2), y - (r[1] + r[3] / 2));
    if (!covered && (!near || d < near.d)) near = { id, d };
  }
  const exact = top as { target: RoomTarget; layer: number } | null;
  if (exact?.target.kind === 'item') return exact.target;
  if (near) {
    const item = model.itemById.get(near.id)!;
    const layer = placedLayer(model, item, state.placed[near.id]!);
    if (!exact || layer > exact.layer) return { kind: 'item', id: near.id };
  }
  return exact?.target ?? { kind: 'none' };
}
