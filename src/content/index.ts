import { artBox, hasArt, loadArt } from '../art';
import { buildRoomModel, type RoomModel } from '../core/model';
import { buildMyRoomModel, myRoomCatalog, newMyRoom, thingDef, type Catalog, type MyRoomContent, type MyRoomState } from '../core/myroom';
import type { SaveState } from '../core/progress';
import myRoomData from './myroom.json';
import floorList from './floors.json';
import type { FurnitureDef, ItemDef, PatternDef, RoomDef, ShellDef } from './format';
import wallpaperList from './wallpapers.json';

export * from './format';

/**
 * All content, read from the JSON files in this folder. Adding a room is
 * adding a file to rooms/ (and its pictures to src/art/): nothing here changes.
 */
const roomFiles = import.meta.glob<RoomDef>('./rooms/*.json', { eager: true, import: 'default' });
const furnitureFiles = import.meta.glob<FurnitureDef>('./furniture/*.json', { eager: true, import: 'default' });
const shellFiles = import.meta.glob<ShellDef>('./shells/*.json', { eager: true, import: 'default' });

/** Rooms in unlock order. */
export const rooms: RoomDef[] = Object.values(roomFiles).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
export const furniturePieces: FurnitureDef[] = Object.values(furnitureFiles);
export const shells: ShellDef[] = Object.values(shellFiles);
export const wallpapers: PatternDef[] = wallpaperList;
export const floors: PatternDef[] = floorList;

const byId = <T extends { id: string }>(list: readonly T[]) => new Map(list.map((x) => [x.id, x]));
const roomMap = byId(rooms);
const furnitureMap = byId(furniturePieces);
const shellMap = byId(shells);
const wallpaperMap = byId(wallpapers);
const floorMap = byId(floors);

export const roomById = (id: string): RoomDef | undefined => roomMap.get(id);
export const furnitureById = (id: string): FurnitureDef | undefined => furnitureMap.get(id);
export const shellById = (id: string): ShellDef | undefined => shellMap.get(id);
export const wallpaperById = (id: string): PatternDef | undefined => wallpaperMap.get(id);
export const floorById = (id: string): PatternDef | undefined => floorMap.get(id);
export const roomIds = (): string[] => rooms.map((r) => r.id);

/** Every picture a room needs, so they can all load before it opens. */
export function roomArtNames(room: RoomDef): string[] {
  const names = new Set<string>();
  const shell = shellById(room.shell);
  if (shell) {
    names.add(`shells/${shell.art}/back`);
    names.add(`shells/${shell.art}/front`);
  }
  const wp = wallpaperById(room.wallpaper);
  const fl = floorById(room.floor);
  if (wp) names.add(wp.art);
  if (fl) names.add(fl.art);
  for (const placed of room.furniture) {
    const piece = furnitureById(placed.piece);
    if (!piece) continue;
    names.add(piece.art);
    for (const c of piece.containers ?? []) {
      names.add(c.openArt);
      if (c.frontArt) names.add(c.frontArt);
    }
  }
  for (const item of room.items) {
    names.add(item.art);
    // A "-done" picture is swapped in at the end of the arrival scene, when it exists.
    if (item.id === room.arrival?.favorite && hasArt(`${item.art}-done`)) names.add(`${item.art}-done`);
  }
  if (room.resident) for (const pose of ['stand', 'sit']) names.add(`residents/${room.resident.id}/${pose}`);
  return [...names];
}

/** Builds a room from its definition, with its pictures already loaded. */
export function modelFor(room: RoomDef): RoomModel {
  return buildRoomModel({ room, shell: shellById(room.shell), furniture: furnitureById, artBox });
}

/** Loads a room's pictures and builds it, ready to play. */
export async function loadRoom(room: RoomDef): Promise<RoomModel> {
  await loadArt(roomArtNames(room));
  return modelFor(room);
}

// ─── My Room ───────────────────────────────────────────────────────────────

/** What My Room starts with, and the Kumo keepsakes (myroom.json). */
export const myRoomContent = myRoomData as MyRoomContent;

export const catalogFor = (save: SaveState): Catalog => myRoomCatalog(save, rooms, myRoomContent);
export const thingByRef = (ref: string): ItemDef | undefined => thingDef(ref, rooms, myRoomContent);
export const freshMyRoom = (): MyRoomState => newMyRoom(myRoomContent);

/** Every picture My Room needs: the room, and everything in the drawer. */
export function myRoomArtNames(state: MyRoomState, catalog: Catalog): string[] {
  const names = new Set<string>();
  const shell = shellById(myRoomContent.shell);
  if (shell) {
    names.add(`shells/${shell.art}/back`);
    names.add(`shells/${shell.art}/front`);
  }
  for (const id of new Set([...catalog.wallpapers, state.wallpaper])) {
    const p = wallpaperById(id);
    if (p) names.add(p.art);
  }
  for (const id of new Set([...catalog.floors, state.floor])) {
    const p = floorById(id);
    if (p) names.add(p.art);
  }
  for (const id of new Set([...catalog.pieces, ...state.furniture.map((f) => f.piece)])) {
    const piece = furnitureById(id);
    if (!piece) continue;
    names.add(piece.art);
    for (const c of piece.containers ?? []) {
      names.add(c.openArt);
      if (c.frontArt) names.add(c.frontArt);
    }
  }
  for (const t of catalog.things) names.add(t.def.art);
  for (const t of state.things) {
    const def = thingByRef(t.ref);
    if (def) names.add(def.art);
  }
  return [...names];
}

/** My Room as a room model (its pictures must be loaded). */
export function myRoomModel(state: MyRoomState): RoomModel {
  return buildMyRoomModel(state, shellById(myRoomContent.shell), furnitureById, thingByRef, artBox);
}
