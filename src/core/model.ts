import {
  asList,
  type ArrivalDef,
  type BoxDef,
  type FurnitureDef,
  type HooksSurfaceDef,
  type LineSurfaceDef,
  type Material,
  type Mount,
  type Point,
  type Rect,
  type ResidentDef,
  type RoomDef,
  type ShellDef,
  type SurfaceDef,
} from '../content/format';

/**
 * A room ready to play: the room file, its shell and furniture pieces put
 * together, with every surface in room units. Built once when a room opens.
 * Plain data and plain functions, no drawing.
 */

/** A picture's viewBox: [x, y, width, height]. */
export type ArtBox = [number, number, number, number];
/** Looks up a picture's viewBox by name ("items/rainy-attic/frog-plush"). */
export type ArtBoxes = (name: string) => ArtBox | undefined;

interface SurfaceBase {
  /** Full id: "floor", "wall", "bed.top", "chest.inside". */
  id: string;
  group: string;
  /** The furniture this surface belongs to (null for the room's own floor, walls and sills). */
  owner: string | null;
  /** The container ("chest.lid") the surface is inside, or null. */
  container: string | null;
  /** Drawing layer for things on this surface (higher is in front). */
  z: number;
}

export interface LineSurface extends SurfaceBase {
  kind: 'line';
  x1: number;
  x2: number;
  y: number;
  slots: number[] | null;
  headroom: number | null;
}

export interface HooksSurface extends SurfaceBase {
  kind: 'hooks';
  points: Point[];
}

export interface AreaSurface extends SurfaceBase {
  kind: 'floor' | 'wall';
  rect: Rect;
  blocked: Rect[];
}

export type Surface = LineSurface | HooksSurface | AreaSurface;

export interface ContainerModel {
  /** "<furniture id>.<container id>", e.g. "chest.lid". */
  key: string;
  owner: string;
  openArt: string;
  openRect: Rect;
  frontArt: string | null;
  frontRect: Rect | null;
  /** Where a tap opens or closes it, in room units. */
  hit: Rect;
}

export interface FurnitureModel {
  id: string;
  piece: string;
  x: number;
  y: number;
  flip: boolean;
  art: string;
  mount: 'floor' | 'wall';
  /** Where its picture is drawn, in room units. */
  rect: Rect;
  /** The floor it covers (floor pieces only). */
  footprint: Rect | null;
  z: number;
  containers: ContainerModel[];
}

export interface ItemModel {
  id: string;
  art: string;
  w: number;
  h: number;
  mounts: Mount[];
  material: Material;
  tint: string | null;
  ok: string[];
  /** The box it comes in. */
  box: string;
}

export interface BoxModel {
  id: string;
  look: string;
  sticker: string | null;
  items: string[];
  kumo: boolean;
}

export interface RoomModel {
  id: string;
  name: string;
  size: [number, number];
  view: Rect;
  shell: ShellDef;
  wallpaper: string;
  floor: string;
  furniture: FurnitureModel[];
  surfaces: Surface[];
  items: ItemModel[];
  boxes: BoxModel[];
  itemById: Map<string, ItemModel>;
  surfaceById: Map<string, Surface>;
  furnitureById: Map<string, FurnitureModel>;
  containerByKey: Map<string, ContainerModel>;
  /** Who lives here and how they arrive (null in My Room). */
  resident: ResidentDef | null;
  arrival: ArrivalDef | null;
  /** Anything in the files that could not be used, in plain words. Empty when all is well. */
  problems: string[];
}

/** Drawing layers. Higher is in front. */
export const LAYER = {
  rug: 1,
  wallFurniture: 10,
  wallThing: 12,
  sill: 50,
  /** Floor furniture and things standing on the floor: FLOOR + y, so nearer is in front. */
  floor: 100,
  /** Added to a piece's layer for things inside it, its front panel, and things on top. */
  inside: 0.3,
  front: 0.4,
  onTop: 0.5,
} as const;

export interface RoomSources {
  room: RoomDef;
  shell: ShellDef | undefined;
  furniture: (piece: string) => FurnitureDef | undefined;
  artBox: ArtBoxes;
}

function boxRect(box: ArtBox, x: number, y: number, flip: boolean): Rect {
  const [vx, vy, vw, vh] = box;
  return [flip ? x - (vx + vw) : x + vx, y + vy, vw, vh];
}

function mirrorRect(r: Rect, flip: boolean): Rect {
  return flip ? [-(r[0] + r[2]), r[1], r[2], r[3]] : r;
}

function pieceSurface(
  def: LineSurfaceDef | HooksSurfaceDef,
  piece: FurnitureModel,
  problems: string[],
): Surface | null {
  const sx = piece.flip ? -1 : 1;
  const base = {
    id: `${piece.id}.${def.id}`,
    group: def.group ?? piece.id,
    owner: piece.id,
    container: def.in ? `${piece.id}.${def.in}` : null,
  };
  if (def.in && !piece.containers.some((c) => c.key === base.container)) {
    problems.push(`${base.id}: it is inside "${def.in}", but ${piece.piece} has no container with that id.`);
    return null;
  }
  if (def.kind === 'line') {
    const a = piece.x + def.x1 * sx;
    const b = piece.x + def.x2 * sx;
    return {
      ...base,
      kind: 'line',
      x1: Math.min(a, b),
      x2: Math.max(a, b),
      y: piece.y + def.y,
      slots: def.slots ? def.slots.map((s) => piece.x + s * sx).sort((p, q) => p - q) : null,
      headroom: def.headroom ?? null,
      z: piece.z + (base.container ? LAYER.inside : LAYER.onTop),
    };
  }
  return {
    ...base,
    kind: 'hooks',
    points: def.points.map(([px, py]) => [piece.x + px * sx, piece.y + py] as Point),
    z: piece.z + (base.container ? LAYER.inside : LAYER.onTop),
  };
}

function shellSurface(def: SurfaceDef): Surface {
  const base = { id: def.id, group: def.group ?? def.id, owner: null, container: null };
  switch (def.kind) {
    case 'line':
      return {
        ...base,
        kind: 'line',
        x1: Math.min(def.x1, def.x2),
        x2: Math.max(def.x1, def.x2),
        y: def.y,
        slots: def.slots ? [...def.slots].sort((a, b) => a - b) : null,
        headroom: def.headroom ?? null,
        z: LAYER.sill,
      };
    case 'hooks':
      return { ...base, kind: 'hooks', points: def.points.map((p) => [p[0], p[1]] as Point), z: LAYER.wallThing };
    case 'floor':
    case 'wall':
      return {
        ...base,
        kind: def.kind,
        rect: [...def.rect] as Rect,
        blocked: (def.blocked ?? []).map((r) => [...r] as Rect),
        z: def.kind === 'wall' ? LAYER.wallThing : LAYER.floor,
      };
  }
}

const emptyShell = (id: string): ShellDef => ({
  format: 1,
  id,
  size: [1000, 1250],
  view: [0, 0, 1000, 1250],
  art: id,
  surfaces: [],
  kumo: [900, 1150],
  door: [100, 1000],
});

/** Puts a room together. Never throws: anything unusable is skipped and listed in `problems`. */
export function buildRoomModel({ room, shell: shellDef, furniture: findPiece, artBox }: RoomSources): RoomModel {
  const problems: string[] = [];
  if (!shellDef) problems.push(`The room uses shell "${room.shell}", which does not exist.`);
  const shell = shellDef ?? emptyShell(room.shell);

  const surfaces: Surface[] = shell.surfaces.map(shellSurface);
  const furniture: FurnitureModel[] = [];
  for (const placed of room.furniture) {
    const def = findPiece(placed.piece);
    if (!def) {
      problems.push(`Furniture "${placed.id}" uses piece "${placed.piece}", which does not exist.`);
      continue;
    }
    const box = artBox(def.art);
    if (!box) problems.push(`Furniture piece "${def.id}" has no picture "${def.art}".`);
    const flip = placed.flip === true;
    const rect = boxRect(box ?? [-50, -100, 100, 100], placed.x, placed.y, flip);
    const depth = def.depth ?? 40;
    const piece: FurnitureModel = {
      id: placed.id,
      piece: def.id,
      x: placed.x,
      y: placed.y,
      flip,
      art: def.art,
      mount: def.mount,
      rect,
      footprint: def.mount === 'floor' ? [rect[0], placed.y - depth, rect[2], depth] : null,
      z: def.mount === 'floor' ? LAYER.floor + placed.y : LAYER.wallFurniture,
      containers: [],
    };
    for (const c of def.containers ?? []) {
      const openBox = artBox(c.openArt);
      const frontBox = c.frontArt ? artBox(c.frontArt) : undefined;
      if (!openBox) problems.push(`Container "${def.id}.${c.id}" has no picture "${c.openArt}".`);
      if (c.frontArt && !frontBox) problems.push(`Container "${def.id}.${c.id}" has no picture "${c.frontArt}".`);
      const hit = mirrorRect(c.hit, flip);
      piece.containers.push({
        key: `${placed.id}.${c.id}`,
        owner: placed.id,
        openArt: c.openArt,
        openRect: boxRect(openBox ?? box ?? [-50, -100, 100, 100], placed.x, placed.y, flip),
        frontArt: c.frontArt && frontBox ? c.frontArt : null,
        frontRect: frontBox ? boxRect(frontBox, placed.x, placed.y, flip) : null,
        hit: [placed.x + hit[0], placed.y + hit[1], hit[2], hit[3]],
      });
    }
    furniture.push(piece);
    for (const s of def.surfaces) {
      const surface = pieceSurface(s, piece, problems);
      if (surface) surfaces.push(surface);
    }
  }

  const surfaceById = new Map<string, Surface>();
  for (const s of surfaces) {
    if (surfaceById.has(s.id)) problems.push(`Two surfaces are called "${s.id}".`);
    surfaceById.set(s.id, s);
  }

  const boxOf = new Map<string, string>();
  const boxes: BoxModel[] = room.boxes.map((b: BoxDef) => {
    for (const id of b.items) {
      if (boxOf.has(id)) problems.push(`"${id}" is in two boxes.`);
      else boxOf.set(id, b.id);
    }
    return { id: b.id, look: b.look, sticker: b.sticker ?? null, items: [...b.items], kumo: b.kumo === true };
  });
  const kumoBoxes = boxes.filter((b) => b.kumo);
  if (kumoBoxes.length !== 1) problems.push(`Kumo must hide in exactly one box (found ${kumoBoxes.length}).`);

  const items: ItemModel[] = [];
  for (const def of room.items) {
    const box = artBox(def.art);
    if (!box) problems.push(`Item "${def.id}" has no picture "${def.art}".`);
    const [, , vw, vh] = box ?? [0, 0, 60, 60];
    const w = def.w ?? vw;
    const inBox = boxOf.get(def.id);
    if (!inBox) problems.push(`Item "${def.id}" is not in any box.`);
    items.push({
      id: def.id,
      art: def.art,
      w,
      h: (w * vh) / Math.max(1, vw),
      mounts: asList(def.mount),
      material: def.material,
      tint: def.tint ?? null,
      ok: [...def.ok],
      box: inBox ?? boxes[0]?.id ?? '',
    });
  }
  const itemById = new Map(items.map((it) => [it.id, it]));
  for (const b of boxes) {
    for (const id of b.items) if (!itemById.has(id)) problems.push(`Box "${b.id}" lists "${id}", which is not an item.`);
    b.items = b.items.filter((id) => itemById.has(id));
  }

  const containerByKey = new Map<string, ContainerModel>();
  for (const f of furniture) for (const c of f.containers) containerByKey.set(c.key, c);

  return {
    id: room.id,
    name: room.name,
    size: [...shell.size],
    view: [...shell.view],
    shell,
    wallpaper: room.wallpaper,
    floor: room.floor,
    furniture,
    surfaces,
    items,
    boxes,
    itemById,
    surfaceById,
    furnitureById: new Map(furniture.map((f) => [f.id, f])),
    containerByKey,
    resident: room.resident ?? null,
    arrival: room.arrival ?? null,
    problems,
  };
}

/** Does an `ok` entry ("bed", "bed.top", "wall") name this surface? */
export function okMatches(entry: string, surface: Surface): boolean {
  return entry === surface.id || entry === surface.group || surface.id.startsWith(`${entry}.`);
}

/** True when the item likes to be on this surface. */
export function likes(item: ItemModel, surface: Surface): boolean {
  return item.ok.some((entry) => okMatches(entry, surface));
}

/** Every surface the item likes. */
export function likedSurfaces(model: RoomModel, item: ItemModel): Surface[] {
  return model.surfaces.filter((s) => likes(item, s));
}
