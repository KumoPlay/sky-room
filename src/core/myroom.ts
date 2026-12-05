import type { FurnitureDef, ItemDef, Rect, RoomDef, ShellDef } from '../content/format';
import { clamp, rectContains, rectsOverlap, shrinkRect } from './geometry';
import { buildRoomModel, type ArtBox, type ArtBoxes, type RoomModel } from './model';
import { footDepth, modeOn, placedRect, PLACEMENT } from './placement';
import type { SaveState } from './progress';
import type { RoomState } from './room';

/**
 * My Room: the player's own room, decorated freely with no rules. It is
 * built as an ordinary room (so the same snapping applies) from the player's
 * layout: which furniture stands where, which things are where.
 *
 * A thing in My Room is a copy of an unlocked thing, named by a `ref`:
 * "<room id>/<item id>" for things from residents' rooms, "my-room/<id>" for
 * the starter things, "kumo/<id>" for Kumo keepsakes. Every copy has its own
 * `uid`, so the same thing can be placed many times.
 */
export interface MyRoomPiece {
  uid: string;
  piece: string;
  x: number;
  y: number;
  flip: boolean;
}

export interface MyRoomThing {
  uid: string;
  ref: string;
  surface: string;
  x: number;
  y: number;
  flip: boolean;
}

export interface MyRoomState {
  wallpaper: string;
  floor: string;
  furniture: MyRoomPiece[];
  things: MyRoomThing[];
  open: string[];
  /** The next number for a uid. */
  next: number;
}

/** What My Room starts with and what Kumo finds give (src/content/myroom.json). */
export interface MyRoomContent {
  shell: string;
  wallpaper: string;
  floor: string;
  starter: { furniture: string[]; items: ItemDef[]; wallpapers: string[]; floors: string[] };
  /** The first layout: furniture placed, and some starter things on it. */
  start: { furniture: Omit<MyRoomPiece, 'uid'>[]; things: Omit<MyRoomThing, 'uid'>[] };
  /** One keepsake per room, in room order: finding Kumo in the n-th room unlocks the n-th keepsake. */
  kumo: ItemDef[];
}

export interface Catalog {
  /** Things by ref, in the order they appear in the drawer. */
  things: { ref: string; def: ItemDef }[];
  pieces: string[];
  wallpapers: string[];
  floors: string[];
}

/** Most things and pieces My Room holds, so it stays smooth on phones. */
export const MY_ROOM_LIMITS = { things: 120, furniture: 16 } as const;

/** Everything the player has unlocked for My Room so far. Worked out from progress, never stored. */
export function myRoomCatalog(save: SaveState, rooms: readonly RoomDef[], content: MyRoomContent): Catalog {
  const things: { ref: string; def: ItemDef }[] = content.starter.items.map((def) => ({ ref: `my-room/${def.id}`, def }));
  const pieces = new Set(content.starter.furniture);
  const wallpapers = new Set(content.starter.wallpapers);
  const floors = new Set(content.starter.floors);
  rooms.forEach((room, i) => {
    const progress = save.rooms[room.id];
    if (progress?.kumo && content.kumo[i]) things.push({ ref: `kumo/${content.kumo[i]!.id}`, def: content.kumo[i]! });
    if (!progress?.done) return;
    for (const id of room.unlocks.items) {
      const def = room.items.find((it) => it.id === id);
      if (def) things.push({ ref: `${room.id}/${id}`, def });
    }
    room.unlocks.furniture.forEach((p) => pieces.add(p));
    room.unlocks.wallpapers.forEach((w) => wallpapers.add(w));
    room.unlocks.floors.forEach((f) => floors.add(f));
  });
  return { things, pieces: [...pieces], wallpapers: [...wallpapers], floors: [...floors] };
}

/** What finishing one room (and finding its Kumo) adds, for the "new for My Room" row. */
export function roomUnlocks(room: RoomDef, index: number, kumo: boolean, content: MyRoomContent): { things: ItemDef[]; pieces: string[] } {
  const things = room.unlocks.items.map((id) => room.items.find((it) => it.id === id)).filter((d): d is ItemDef => !!d);
  if (kumo && content.kumo[index]) things.push(content.kumo[index]!);
  return { things, pieces: [...room.unlocks.furniture] };
}

/** Finds the definition of a thing by its ref. */
export function thingDef(ref: string, rooms: readonly RoomDef[], content: MyRoomContent): ItemDef | undefined {
  const [source, id] = ref.split('/');
  if (source === 'my-room') return content.starter.items.find((d) => d.id === id);
  if (source === 'kumo') return content.kumo.find((d) => d.id === id);
  return rooms.find((r) => r.id === source)?.items.find((d) => d.id === id);
}

export function newMyRoom(content: MyRoomContent): MyRoomState {
  let n = 0;
  const furniture = content.start.furniture.map((f) => ({ ...f, uid: `f${(n += 1)}` }));
  // Starter things name the furniture they stand on by its place in the list ("#1.top"); turn that into uids.
  const things = content.start.things.map((t) => ({
    ...t,
    uid: `t${(n += 1)}`,
    surface: t.surface.replace(/^#(\d+)\./, (_m, i: string) => `${furniture[Number(i) - 1]?.uid ?? 'gone'}.`),
  }));
  return { wallpaper: content.wallpaper, floor: content.floor, furniture, things, open: [], next: n + 1 };
}

/** My Room as a room model, ready for the same drawing and snapping as every room. */
export function buildMyRoomModel(
  state: MyRoomState,
  shell: ShellDef | undefined,
  findPiece: (id: string) => FurnitureDef | undefined,
  findThing: (ref: string) => ItemDef | undefined,
  artBox: ArtBoxes,
): RoomModel {
  const items: ItemDef[] = [];
  for (const t of state.things) {
    const def = findThing(t.ref);
    if (def) items.push({ ...def, id: t.uid, ok: [] });
  }
  const room: RoomDef = {
    format: 1,
    id: 'my-room',
    order: 0,
    name: 'My Room',
    shell: shell?.id ?? 'my-room',
    wallpaper: state.wallpaper,
    floor: state.floor,
    resident: undefined as unknown as RoomDef['resident'],
    furniture: state.furniture.map((f) => ({ id: f.uid, piece: f.piece, x: f.x, y: f.y, flip: f.flip })),
    items,
    // One box holding everything keeps the model's bookkeeping happy; My Room never shows boxes.
    boxes: [{ id: 'all', look: 'wide', items: items.map((i) => i.id), kumo: true }],
    unlocks: { items: [], furniture: [], wallpapers: [], floors: [] },
    arrival: undefined as unknown as RoomDef['arrival'],
  };
  const model = buildRoomModel({ room, shell, furniture: findPiece, artBox });
  model.boxes = [];
  model.resident = null;
  model.arrival = null;
  return model;
}

/** My Room's things as a room state (every thing placed). */
export function myRoomRoomState(state: MyRoomState): RoomState {
  const placed: RoomState['placed'] = {};
  for (const t of state.things) placed[t.uid] = { surface: t.surface, x: t.x, y: t.y, flip: t.flip };
  return { opened: [], loose: null, placed, open: [...state.open], kumo: false };
}

/** Copies a room state's placements back into My Room's things (after a thing moved or flipped). */
export function withRoomState(state: MyRoomState, room: RoomState): MyRoomState {
  return {
    ...state,
    open: [...room.open],
    things: state.things.flatMap((t) => {
      const p = room.placed[t.uid];
      return p ? [{ ...t, surface: p.surface, x: p.x, y: p.y, flip: p.flip }] : [];
    }),
  };
}

// ─── Furniture ─────────────────────────────────────────────────────────────

/** Where a piece's picture and floor footprint are when it stands at x, y. */
export function pieceRects(def: FurnitureDef, box: ArtBox, x: number, y: number, flip: boolean): { rect: Rect; foot: Rect | null } {
  const [vx, vy, vw, vh] = box;
  const rect: Rect = [flip ? x - (vx + vw) : x + vx, y + vy, vw, vh];
  const depth = def.depth ?? 40;
  return { rect, foot: def.mount === 'floor' ? [rect[0], y - depth, vw, depth] : null };
}

/**
 * Can this piece stand at x, y? Floor pieces need floor under their footprint,
 * no other piece or standing thing in the way, and nothing standing behind
 * them where it would be hidden. Wall pieces need free wall. Things on the
 * piece itself move with it, so they never get in the way. `uid` is the piece
 * being moved (null for a new one).
 */
export function pieceFits(
  model: RoomModel,
  room: RoomState,
  def: FurnitureDef,
  box: ArtBox,
  uid: string | null,
  x: number,
  y: number,
  flip: boolean,
): boolean {
  const { rect, foot } = pieceRects(def, box, x, y, flip);
  const own = (surface: string) => uid !== null && surface.startsWith(`${uid}.`);
  if (def.mount === 'floor') {
    const floor = model.surfaces.find((s) => s.kind === 'floor');
    if (!floor || floor.kind !== 'floor' || !foot || !rectContains(floor.rect, foot, 2)) return false;
    // Pictures stay inside the room: not through the walls.
    if (rect[0] < floor.rect[0] - 6 || rect[0] + rect[2] > floor.rect[0] + floor.rect[2] + 6) return false;
    const mine = shrinkRect(foot, foot[2] * PLACEMENT.floorOverlap, 1);
    const body = shrinkRect(rect, rect[2] * PLACEMENT.floorOverlap, 0);
    for (const f of model.furniture) {
      if (f.id === uid) continue;
      if (f.footprint && rectsOverlap(mine, shrinkRect(f.footprint, f.footprint[2] * PLACEMENT.floorOverlap, 1))) return false;
    }
    for (const [id, p] of Object.entries(room.placed)) {
      if (own(p.surface)) continue;
      const item = model.itemById.get(id);
      const surface = model.surfaceById.get(p.surface);
      if (!item || !surface) continue;
      const r = placedRect(model, item, p);
      if (!r) continue;
      if (surface.kind === 'floor' && modeOn(item, surface) === 'stand') {
        const d = footDepth(item);
        const itemFoot = shrinkRect([p.x - item.w / 2, p.y - d, item.w, d], item.w * PLACEMENT.floorOverlap, 1);
        if (rectsOverlap(mine, itemFoot)) return false;
        // Something standing behind this piece would be hidden.
        if (p.y < y && rectsOverlap(body, r)) return false;
      }
      if ((surface.kind === 'wall' || surface.kind === 'hooks') && rectsOverlap(shrinkRect(rect, 2), r)) return false;
    }
    return true;
  }
  // A wall piece.
  const walls = model.surfaces.filter((s) => s.kind === 'wall');
  if (!walls.some((w) => w.kind === 'wall' && rectContains(w.rect, rect, 1))) return false;
  const mine = shrinkRect(rect, 2);
  for (const w of walls) if (w.kind === 'wall' && w.blocked.some((b) => rectsOverlap(mine, b))) return false;
  for (const f of model.furniture) if (f.id !== uid && rectsOverlap(mine, shrinkRect(f.rect, 2))) return false;
  for (const [id, p] of Object.entries(room.placed)) {
    if (own(p.surface)) continue;
    const item = model.itemById.get(id);
    const surface = model.surfaceById.get(p.surface);
    if (!item || !surface || (surface.kind !== 'wall' && surface.kind !== 'hooks')) continue;
    const r = placedRect(model, item, p);
    if (r && rectsOverlap(mine, r)) return false;
  }
  return true;
}

/**
 * Where a dragged piece would land: the free spot nearest to where its
 * picture's centre is (cx, cy), or null. Returns where the piece stands
 * (its bottom-centre).
 */
export function resolvePieceDrop(
  model: RoomModel,
  room: RoomState,
  def: FurnitureDef,
  box: ArtBox,
  uid: string | null,
  cx: number,
  cy: number,
  flip: boolean,
): { x: number; y: number } | null {
  const [vx, vy, vw, vh] = box;
  // The point the piece stands on, from its picture's centre.
  const ax = Math.round(flip ? cx + (vx + vw / 2) : cx - (vx + vw / 2));
  const ay = Math.round(cy - (vy + vh / 2));
  let xLo = -Infinity;
  let xHi = Infinity;
  let yLo = -Infinity;
  let yHi = Infinity;
  if (def.mount === 'floor') {
    const floor = model.surfaces.find((s) => s.kind === 'floor');
    if (!floor || floor.kind !== 'floor') return null;
    const depth = def.depth ?? 40;
    yLo = floor.rect[1] + depth;
    yHi = floor.rect[1] + floor.rect[3];
    if (ay < yLo - 260 || ay > yHi + 120) return null;
  }
  const sx = clamp(ax, xLo, xHi);
  const sy = clamp(ay, yLo, yHi);
  const step = 10;
  for (let r = 0; r <= 180; r += step) {
    const count = r === 0 ? 1 : Math.max(8, Math.round((2 * Math.PI * r) / step));
    let best: { x: number; y: number; d: number } | null = null;
    for (let i = 0; i < count; i += 1) {
      const a = (i / count) * Math.PI * 2;
      const x = Math.round(sx + Math.cos(a) * r);
      const y = Math.round(sy + Math.sin(a) * r);
      if (y < yLo - 0.01 || y > yHi + 0.01) continue;
      const d = Math.hypot(x - ax, y - ay);
      if (best && d >= best.d) continue;
      if (pieceFits(model, room, def, box, uid, x, y, flip)) best = { x, y, d };
    }
    if (best) return { x: best.x, y: best.y };
  }
  return null;
}

/** Moves (or flips) a piece; everything on it moves (or mirrors) along. */
export function movePiece(state: MyRoomState, uid: string, x: number, y: number, flip: boolean): MyRoomState {
  const piece = state.furniture.find((f) => f.uid === uid);
  if (!piece) return state;
  const dx = x - piece.x;
  const dy = y - piece.y;
  const mirror = flip !== piece.flip;
  return {
    ...state,
    furniture: state.furniture.map((f) => (f.uid === uid ? { ...f, x, y, flip } : f)),
    things: state.things.map((t) => {
      if (!t.surface.startsWith(`${uid}.`)) return t;
      const nx = mirror ? piece.x - (t.x - piece.x) : t.x;
      return { ...t, x: nx + dx, y: t.y + dy, flip: mirror ? !t.flip : t.flip };
    }),
  };
}

/** Takes a piece away, with everything on it. */
export function removePiece(state: MyRoomState, uid: string): MyRoomState {
  return {
    ...state,
    furniture: state.furniture.filter((f) => f.uid !== uid),
    things: state.things.filter((t) => !t.surface.startsWith(`${uid}.`)),
    open: state.open.filter((c) => !c.startsWith(`${uid}.`)),
  };
}

export function addPiece(state: MyRoomState, piece: string, x: number, y: number, flip = false): MyRoomState {
  return { ...state, furniture: [...state.furniture, { uid: `f${state.next}`, piece, x, y, flip }], next: state.next + 1 };
}

export function addThing(state: MyRoomState, uid: string, ref: string, p: { surface: string; x: number; y: number; flip: boolean }): MyRoomState {
  return { ...state, things: [...state.things, { uid, ref, ...p }], next: Math.max(state.next, Number(uid.slice(1)) + 1) };
}

export function removeThing(state: MyRoomState, uid: string): MyRoomState {
  return { ...state, things: state.things.filter((t) => t.uid !== uid) };
}
