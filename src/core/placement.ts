import type { Mount, Rect } from '../content/format';
import { clamp, overlapLength, rectContains, rectsOverlap, shrinkRect } from './geometry';
import { LAYER, type AreaSurface, type HooksSurface, type ItemModel, type LineSurface, type RoomModel, type Surface } from './model';

/**
 * Where things can go, and where a dragged thing lands. The game, the editor's
 * checker and the tests all use these same functions.
 *
 * A placement says which surface a thing is on and where:
 *  - on a line (shelf, top, sill): x is its centre, y is the line;
 *  - on a hook: x, y is the hook;
 *  - on a wall: x, y is its top-centre (where it hangs from);
 *  - on the floor: x, y is its bottom-centre (standing) or its centre (rugs).
 */
export interface Placement {
  surface: string;
  x: number;
  y: number;
  flip: boolean;
}

export type Placed = Readonly<Record<string, Placement>>;

/** How forgiving placing is. Bigger numbers = snappier and more generous. */
export const PLACEMENT = {
  /** A thing may stick out past the end of a shelf by this share of its width… */
  lineOverhang: 0.15,
  /** …but never more than this many units. */
  lineOverhangMax: 10,
  /** Neighbours on a shelf may overlap by this share of the narrower one. */
  lineOverlap: 0.14,
  /** Extra height allowed under a shelf above. */
  headroomSlack: 4,
  /** Things on the floor may overlap by this share of their width on each side. */
  floorOverlap: 0.12,
  /** Wall things may overlap each other by this many units. */
  wallOverlap: 3,
  /** A dragged thing snaps to a line when its bottom is this far above it… */
  lineAbove: 70,
  /** …or this far below it. */
  lineBelow: 45,
  /** A dragged thing hangs on a hook within this distance of it. */
  hookReach: 75,
  /** A dragged thing can be this far outside the floor or a wall and still land on it. */
  areaReach: 40,
  /** How far a thing may slide along a shelf to find room. */
  lineMaxShift: 140,
  /** Steps and reach of the search for a free place on the floor or a wall. */
  ringStep: 8,
  ringMax: 140,
  /** Added to the distance for the floor and walls, so shelves, tops and hooks win when they are near. */
  floorPenalty: 24,
  wallPenalty: 30,
} as const;

/** The way a thing sits on a surface, or null if it cannot go there at all. */
export function modeOn(item: ItemModel, surface: Surface): Mount | null {
  switch (surface.kind) {
    case 'line':
      return item.mounts.includes('stand') ? 'stand' : null;
    case 'hooks':
    case 'wall':
      return item.mounts.includes('hang') ? 'hang' : null;
    case 'floor':
      return item.mounts.includes('lie') ? 'lie' : item.mounts.includes('stand') ? 'stand' : null;
  }
}

/** The rectangle a thing covers when it sits at x, y in this mode. */
export function rectFor(item: ItemModel, mode: Mount, x: number, y: number): Rect {
  const { w, h } = item;
  if (mode === 'stand') return [x - w / 2, y - h, w, h];
  if (mode === 'hang') return [x - w / 2, y, w, h];
  return [x - w / 2, y - h / 2, w, h];
}

/** The rectangle a placed thing covers (null when the placement makes no sense). */
export function placedRect(model: RoomModel, item: ItemModel, p: Placement): Rect | null {
  const surface = model.surfaceById.get(p.surface);
  const mode = surface ? modeOn(item, surface) : null;
  return mode ? rectFor(item, mode, p.x, p.y) : null;
}

/** How much floor a standing thing covers, front to back. */
export const footDepth = (item: ItemModel): number => clamp(item.w * 0.3, 14, 40);

/** The drawing layer of a placed thing. */
export function placedLayer(model: RoomModel, item: ItemModel, p: Placement): number {
  const surface = model.surfaceById.get(p.surface);
  if (!surface) return LAYER.floor;
  if (surface.kind === 'floor') return modeOn(item, surface) === 'lie' ? LAYER.rug + p.y / 10000 : LAYER.floor + p.y;
  return surface.z;
}

interface Other {
  item: ItemModel;
  p: Placement;
  surface: Surface;
  mode: Mount;
  rect: Rect;
}

/** Everything already placed, except one thing (the one being moved). */
function others(model: RoomModel, placed: Placed, except: string): Other[] {
  const list: Other[] = [];
  for (const [id, p] of Object.entries(placed)) {
    if (id === except) continue;
    const item = model.itemById.get(id);
    const surface = model.surfaceById.get(p.surface);
    if (!item || !surface) continue;
    const mode = modeOn(item, surface);
    if (!mode) continue;
    list.push({ item, p, surface, mode, rect: rectFor(item, mode, p.x, p.y) });
  }
  return list;
}

/** Room context shared by the checks: what is where, worked out once per check or drag step. */
interface Scene {
  model: RoomModel;
  others: Other[];
  /** Rectangles wall things must stay clear of. */
  wallBlocks: Rect[];
  /** Floor already covered by furniture and standing things. */
  floorBlocks: Rect[];
  /** Floor furniture pictures: nothing may stand behind them, where it would be hidden. */
  floorFronts: { rect: Rect; y: number }[];
}

function makeScene(model: RoomModel, placed: Placed, except: string): Scene {
  const list = others(model, placed, except);
  const wallBlocks: Rect[] = [];
  const floorBlocks: Rect[] = [];
  const floorFronts: { rect: Rect; y: number }[] = [];
  for (const s of model.surfaces) {
    if (s.kind === 'wall') wallBlocks.push(...s.blocked);
    if (s.kind === 'floor') floorBlocks.push(...s.blocked);
  }
  for (const f of model.furniture) {
    wallBlocks.push(shrinkRect(f.rect, 2));
    if (f.footprint) {
      floorBlocks.push(shrinkFloor(f.footprint));
      floorFronts.push({ rect: shrinkRect(f.rect, f.rect[2] * PLACEMENT.floorOverlap, 0), y: f.y });
    }
  }
  for (const o of list) {
    if (o.surface.kind === 'wall' || o.surface.kind === 'hooks' || onWall(model, o.surface))
      wallBlocks.push(shrinkRect(o.rect, PLACEMENT.wallOverlap));
    if (o.surface.kind === 'floor' && o.mode === 'stand') floorBlocks.push(shrinkFloor(footprint(o.item, o.p.x, o.p.y)));
  }
  return { model, others: list, wallBlocks, floorBlocks, floorFronts };
}

/** A shelf or sill fixed to the wall: things on it and pictures on the wall must not overlap. */
function onWall(model: RoomModel, s: Surface): boolean {
  if (s.kind !== 'line') return false;
  if (s.owner === null) return true;
  return model.furnitureById.get(s.owner)?.mount === 'wall';
}

const footprint = (item: ItemModel, x: number, y: number): Rect => {
  const d = footDepth(item);
  return [x - item.w / 2, y - d, item.w, d];
};

const shrinkFloor = (r: Rect): Rect => shrinkRect(r, r[2] * PLACEMENT.floorOverlap, 1);

function lineFits(scene: Scene, item: ItemModel, s: LineSurface, x: number): boolean {
  const over = Math.min(item.w * PLACEMENT.lineOverhang, PLACEMENT.lineOverhangMax);
  if (x - item.w / 2 < s.x1 - over - 0.01 || x + item.w / 2 > s.x2 + over + 0.01) return false;
  if (s.headroom !== null && item.h > s.headroom + PLACEMENT.headroomSlack) return false;
  if (s.slots && !s.slots.some((slot) => Math.abs(slot - x) < 0.5)) return false;
  if (onWall(scene.model, s)) {
    // On a wall shelf or sill: keep clear of pictures and hanging things.
    const mine = shrinkRect(rectFor(item, 'stand', x, s.y), PLACEMENT.wallOverlap);
    for (const o of scene.others) {
      if ((o.surface.kind === 'wall' || o.surface.kind === 'hooks') && rectsOverlap(mine, o.rect)) return false;
    }
  }
  for (const o of scene.others) {
    if (o.surface !== s) continue;
    const allowed = Math.min(item.w, o.item.w) * PLACEMENT.lineOverlap;
    if (overlapLength(x - item.w / 2, x + item.w / 2, o.p.x - o.item.w / 2, o.p.x + o.item.w / 2) > allowed + 0.01)
      return false;
  }
  return true;
}

function hookFits(scene: Scene, item: ItemModel, s: HooksSurface, x: number, y: number): boolean {
  if (!s.points.some(([px, py]) => Math.abs(px - x) < 0.5 && Math.abs(py - y) < 0.5)) return false;
  for (const o of scene.others) {
    if (o.surface === s && Math.abs(o.p.x - x) < 0.5 && Math.abs(o.p.y - y) < 0.5) return false;
    // Hanging things may overlap each other on a rail, but not pictures on the wall.
    if (o.surface.kind === 'wall' && rectsOverlap(shrinkRect(rectFor(item, 'hang', x, y), PLACEMENT.wallOverlap), o.rect))
      return false;
  }
  return true;
}

function areaFits(scene: Scene, item: ItemModel, s: AreaSurface, mode: Mount, x: number, y: number): boolean {
  const rect = rectFor(item, mode, x, y);
  if (s.kind === 'wall') {
    if (!rectContains(s.rect, rect, 0.5)) return false;
    const mine = shrinkRect(rect, PLACEMENT.wallOverlap);
    return !scene.wallBlocks.some((b) => rectsOverlap(mine, b));
  }
  if (mode === 'lie') {
    if (!rectContains(s.rect, rect, 2)) return false;
    const mine = shrinkRect(rect, rect[2] * 0.1, 0);
    return !scene.others.some((o) => o.mode === 'lie' && rectsOverlap(mine, o.rect));
  }
  const foot = footprint(item, x, y);
  if (!rectContains(s.rect, foot, 2)) return false;
  const mine = shrinkFloor(foot);
  if (scene.floorBlocks.some((b) => rectsOverlap(mine, b))) return false;
  // Standing behind a piece of furniture would hide it.
  const body = shrinkRect(rect, rect[2] * PLACEMENT.floorOverlap, 0);
  return !scene.floorFronts.some((f) => y < f.y && rectsOverlap(body, f.rect));
}

function fitsIn(scene: Scene, item: ItemModel, surface: Surface, x: number, y: number): boolean {
  const mode = modeOn(item, surface);
  if (!mode) return false;
  switch (surface.kind) {
    case 'line':
      return Math.abs(y - surface.y) < 0.5 && lineFits(scene, item, surface, x);
    case 'hooks':
      return hookFits(scene, item, surface, x, y);
    default:
      return areaFits(scene, item, surface, mode, x, y);
  }
}

/** True when the thing can sit exactly there, with everything else where it is. */
export function canPlace(
  model: RoomModel,
  placed: Placed,
  itemId: string,
  p: Placement,
  open: ReadonlySet<string> | null = null,
): boolean {
  const item = model.itemById.get(itemId);
  const surface = model.surfaceById.get(p.surface);
  if (!item || !surface) return false;
  if (open && surface.container && !open.has(surface.container)) return false;
  return fitsIn(makeScene(model, placed, itemId), item, surface, p.x, p.y);
}

interface Candidate {
  placement: Placement;
  score: number;
}

/** The nearest x on a line where the thing fits, or null. */
function lineSpot(scene: Scene, item: ItemModel, s: LineSurface, ax: number): number | null {
  if (s.headroom !== null && item.h > s.headroom + PLACEMENT.headroomSlack) return null;
  let options: number[];
  if (s.slots) {
    options = s.slots;
  } else {
    const over = Math.min(item.w * PLACEMENT.lineOverhang, PLACEMENT.lineOverhangMax);
    const lo = s.x1 - over + item.w / 2;
    const hi = s.x2 + over - item.w / 2;
    if (lo > hi + 0.01) return null;
    options = [clamp(Math.round(ax), Math.ceil(lo), Math.floor(hi))];
    // Next to each neighbour, on both sides.
    for (const o of scene.others) {
      if (o.surface !== s) continue;
      const gap = (o.item.w + item.w) / 2 - Math.min(item.w, o.item.w) * PLACEMENT.lineOverlap;
      for (const x of [Math.ceil(o.p.x + gap), Math.floor(o.p.x - gap)]) if (x >= lo - 0.01 && x <= hi + 0.01) options.push(x);
    }
  }
  let best: number | null = null;
  for (const x of options) {
    if (Math.abs(x - ax) > PLACEMENT.lineMaxShift + item.w / 2) continue;
    if (best !== null && Math.abs(x - ax) >= Math.abs(best - ax)) continue;
    if (lineFits(scene, item, s, x)) best = x;
  }
  return best;
}

/** The free spot on the floor or a wall nearest to (ax, ay), searching outwards in rings. */
function areaSpot(scene: Scene, item: ItemModel, s: AreaSurface, mode: Mount, ax: number, ay: number): [number, number] | null {
  const { w, h } = item;
  const [rx, ry, rw, rh] = s.rect;
  let yLo: number;
  let yHi: number;
  if (s.kind === 'wall') {
    yLo = ry;
    yHi = ry + rh - h;
  } else if (mode === 'lie') {
    yLo = ry + h / 2;
    yHi = ry + rh - h / 2;
  } else {
    yLo = ry + footDepth(item);
    yHi = ry + rh;
  }
  const xLo = rx + w / 2;
  const xHi = rx + rw - w / 2;
  if (xLo > xHi || yLo > yHi) return null;
  const sx = clamp(Math.round(ax), Math.ceil(xLo), Math.floor(xHi));
  const sy = clamp(Math.round(ay), Math.ceil(yLo), Math.floor(yHi));
  const step = PLACEMENT.ringStep;
  for (let r = 0; r <= PLACEMENT.ringMax; r += step) {
    const count = r === 0 ? 1 : Math.max(8, Math.round((2 * Math.PI * r) / step));
    let best: [number, number] | null = null;
    let bestD = Infinity;
    for (let i = 0; i < count; i += 1) {
      const a = (i / count) * Math.PI * 2;
      const x = Math.round(sx + Math.cos(a) * r);
      const y = Math.round(sy + Math.sin(a) * r);
      if (x < xLo - 0.01 || x > xHi + 0.01 || y < yLo - 0.01 || y > yHi + 0.01) continue;
      const d = Math.hypot(x - ax, y - ay);
      if (d >= bestD) continue;
      if (areaFits(scene, item, s, mode, x, y)) {
        best = [x, y];
        bestD = d;
      }
    }
    if (best) return best;
  }
  return null;
}

/** Where on this surface a dragged thing would land, scored by how near it is (lower is better). */
function candidateOn(scene: Scene, item: ItemModel, s: Surface, cx: number, cy: number, flip: boolean): Candidate | null {
  const mode = modeOn(item, s);
  if (!mode) return null;
  // The point that rests on the surface: bottom-centre, top-centre or centre of the dragged thing.
  const ax = cx;
  const ay = mode === 'stand' ? cy + item.h / 2 : mode === 'hang' ? cy - item.h / 2 : cy;
  switch (s.kind) {
    case 'line': {
      const dy = ay - s.y;
      if (dy < -PLACEMENT.lineAbove || dy > PLACEMENT.lineBelow) return null;
      if (ax < s.x1 - item.w / 2 || ax > s.x2 + item.w / 2) return null;
      const x = lineSpot(scene, item, s, ax);
      if (x === null) return null;
      return { placement: { surface: s.id, x, y: s.y, flip }, score: Math.abs(dy) * 0.5 + Math.abs(x - ax) * 0.6 };
    }
    case 'hooks': {
      let best: Candidate | null = null;
      for (const [px, py] of s.points) {
        const d = Math.hypot(px - ax, py - ay);
        if (d > PLACEMENT.hookReach || (best && d * 0.5 >= best.score)) continue;
        if (hookFits(scene, item, s, px, py)) best = { placement: { surface: s.id, x: px, y: py, flip }, score: d * 0.5 };
      }
      return best;
    }
    default: {
      const reach = PLACEMENT.areaReach;
      const [rx, ry, rw, rh] = s.rect;
      // How far the resting point is outside the area.
      const outX = Math.max(rx - ax, 0, ax - (rx + rw));
      const outY = Math.max(ry - ay, 0, ay - (ry + rh));
      if (outX > reach + item.w / 2 || outY > reach + (s.kind === 'wall' ? item.h : 0)) return null;
      const spot = areaSpot(scene, item, s, mode, ax, ay);
      if (!spot) return null;
      const penalty = s.kind === 'floor' ? PLACEMENT.floorPenalty : PLACEMENT.wallPenalty;
      return {
        placement: { surface: s.id, x: spot[0], y: spot[1], flip },
        score: Math.hypot(spot[0] - ax, spot[1] - ay) + penalty,
      };
    }
  }
}

/**
 * Where a dragged thing would land if let go now: the best nearby spot on any
 * surface it can physically go on (liked or not; the rules only matter at the
 * end). `cx, cy` is the centre of the thing as drawn under the finger.
 * Null means "nowhere near enough": it goes back where it came from.
 */
export function resolveDrop(
  model: RoomModel,
  placed: Placed,
  itemId: string,
  cx: number,
  cy: number,
  open: ReadonlySet<string>,
  flip = false,
): Placement | null {
  const item = model.itemById.get(itemId);
  if (!item) return null;
  const scene = makeScene(model, placed, itemId);
  let best: Candidate | null = null;
  for (const s of model.surfaces) {
    if (s.container && !open.has(s.container)) continue;
    const c = candidateOn(scene, item, s, cx, cy, flip);
    if (c && (!best || c.score < best.score)) best = c;
  }
  return best?.placement ?? null;
}

/** The centre of a placed thing: what resolveDrop needs to find the same spot again. */
export function placedCentre(model: RoomModel, item: ItemModel, p: Placement): [number, number] | null {
  const r = placedRect(model, item, p);
  return r ? [r[0] + r[2] / 2, r[1] + r[3] / 2] : null;
}

/** Every exact spot on a surface where the thing could go (for the solver and the editor's checker). */
export function spotsOn(model: RoomModel, placed: Placed, item: ItemModel, surface: Surface, step = 6): Placement[] {
  const scene = makeScene(model, placed, item.id);
  const mode = modeOn(item, surface);
  if (!mode) return [];
  const out: Placement[] = [];
  const add = (x: number, y: number) => {
    if (fitsIn(scene, item, surface, x, y)) out.push({ surface: surface.id, x, y, flip: false });
  };
  if (surface.kind === 'line') {
    if (surface.slots) surface.slots.forEach((x) => add(x, surface.y));
    else for (let x = Math.ceil(surface.x1); x <= surface.x2; x += step) add(x, surface.y);
  } else if (surface.kind === 'hooks') {
    surface.points.forEach(([x, y]) => add(x, y));
  } else {
    const [rx, ry, rw, rh] = surface.rect;
    for (let y = Math.ceil(ry); y <= ry + rh; y += step) for (let x = Math.ceil(rx); x <= rx + rw; x += step) add(x, y);
  }
  return out;
}
