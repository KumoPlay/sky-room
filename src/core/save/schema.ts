import type { MyRoomState } from '../myroom';
import type { Placement } from '../placement';
import { GAME_ID, newRoomProgress, newSave, type RoomLayout, type RoomProgress, type SaveState } from '../progress';
import type { RoomState } from '../room';

/**
 * The save format version. Raise it by one whenever the shape of SaveState
 * changes, and add a matching step in migrations.ts.
 */
export const SAVE_VERSION = 1;
export const SAVE_APP = GAME_ID;

/** What is written to storage and into backup codes. */
export interface SaveFile {
  app: typeof SAVE_APP;
  /** Save format version this file was written with. */
  v: number;
  /** Counts up with every save. The highest number is the newest save. */
  rev: number;
  state: unknown;
}

/** 'other-game' is a backup from another KumoPlay game, such as Peek-a-Kumo. */
export type SaveErrorCode = 'not-a-save' | 'other-game' | 'corrupt' | 'too-new';

export class SaveError extends Error {
  readonly code: SaveErrorCode;
  constructor(code: SaveErrorCode) {
    super(`Save problem: ${code}`);
    this.name = 'SaveError';
    this.code = code;
  }
}

export function toSaveFile(state: SaveState, rev: number): SaveFile {
  return { app: SAVE_APP, v: SAVE_VERSION, rev, state };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Checks the outer wrapper of a save. Throws SaveError when it is not one of ours. */
export function asSaveFile(raw: unknown): SaveFile {
  if (isRecord(raw) && typeof raw.app === 'string' && raw.app !== SAVE_APP) throw new SaveError('other-game');
  if (!isRecord(raw) || raw.app !== SAVE_APP) throw new SaveError('not-a-save');
  if (!Number.isInteger(raw.v) || (raw.v as number) < 0 || !isRecord(raw.state)) throw new SaveError('corrupt');
  return { app: SAVE_APP, v: raw.v as number, rev: wholeNumber(raw.rev, 0), state: raw.state };
}

function wholeNumber(value: unknown, fallback: number, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(value)));
}

const isNum = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length < 200;
const isDay = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const texts = (value: unknown): string[] => (Array.isArray(value) ? [...new Set(value.filter(isText))] : []);

function readPlacement(raw: unknown): Placement | null {
  if (!isRecord(raw) || !isText(raw.surface) || !isNum(raw.x) || !isNum(raw.y)) return null;
  return { surface: raw.surface, x: raw.x, y: raw.y, flip: raw.flip === true };
}

function readPlaced(raw: unknown): Record<string, Placement> {
  const placed: Record<string, Placement> = {};
  if (!isRecord(raw)) return placed;
  for (const [id, value] of Object.entries(raw)) {
    const p = readPlacement(value);
    if (p && isText(id)) placed[id] = p;
  }
  return placed;
}

function readLayout(raw: unknown): RoomLayout | null {
  if (!isRecord(raw)) return null;
  return { placed: readPlaced(raw.placed), open: texts(raw.open) };
}

function readRoom(raw: unknown): RoomProgress {
  const progress = newRoomProgress();
  if (!isRecord(raw)) return progress;
  progress.done = isDay(raw.done) ? raw.done : '';
  progress.kumo = isDay(raw.kumo) ? raw.kumo : '';
  progress.layout = readLayout(raw.layout);
  return progress;
}

/**
 * An unfinished room, checked for shape only. Whether the things and surfaces
 * still exist is checked when the room opens (restoreRoomState in room.ts),
 * because that needs the room file.
 */
function readPlay(raw: unknown): RoomState | null {
  if (!isRecord(raw)) return null;
  return {
    opened: texts(raw.opened),
    loose: isText(raw.loose) ? raw.loose : null,
    placed: readPlaced(raw.placed),
    open: texts(raw.open),
    kumo: raw.kumo === true,
  };
}

/**
 * My Room, checked piece by piece. Broken pieces and things are left out;
 * things whose room or picture is gone are kept (they are simply not drawn),
 * so an update never empties anyone's room.
 */
function readMyRoom(raw: unknown): MyRoomState | null {
  if (!isRecord(raw)) return null;
  const uids = new Set<string>();
  const fresh = (uid: unknown): uid is string => isText(uid) && !uids.has(uid) && (uids.add(uid), true);
  const furniture: MyRoomState['furniture'] = [];
  for (const f of Array.isArray(raw.furniture) ? raw.furniture : []) {
    if (!isRecord(f) || !isText(f.piece) || !isNum(f.x) || !isNum(f.y) || !fresh(f.uid)) continue;
    furniture.push({ uid: f.uid as string, piece: f.piece, x: f.x, y: f.y, flip: f.flip === true });
  }
  const things: MyRoomState['things'] = [];
  for (const t of Array.isArray(raw.things) ? raw.things : []) {
    if (!isRecord(t) || !isText(t.ref) || !isText(t.surface) || !isNum(t.x) || !isNum(t.y) || !fresh(t.uid)) continue;
    things.push({ uid: t.uid as string, ref: t.ref, surface: t.surface, x: t.x, y: t.y, flip: t.flip === true });
  }
  const highest = [...uids].reduce((n, uid) => Math.max(n, Number(uid.slice(1)) || 0), 0);
  return {
    wallpaper: isText(raw.wallpaper) ? raw.wallpaper : '',
    floor: isText(raw.floor) ? raw.floor : '',
    furniture,
    things,
    open: texts(raw.open),
    next: Math.max(wholeNumber(raw.next, 1, 1), highest + 1),
  };
}

/**
 * Turns loaded data into a SaveState the game can trust: missing or broken
 * values get safe defaults. Progress for rooms this version does not know is
 * kept, in case they come back. Throws SaveError('corrupt') only when there is
 * nothing to work with.
 */
export function normalizeState(raw: unknown): SaveState {
  if (!isRecord(raw)) throw new SaveError('corrupt');
  const save = newSave();
  if (isRecord(raw.rooms)) {
    for (const [id, value] of Object.entries(raw.rooms)) if (isText(id)) save.rooms[id] = readRoom(value);
  }
  if (isRecord(raw.plays)) {
    for (const [id, value] of Object.entries(raw.plays)) {
      const play = readPlay(value);
      if (play && isText(id)) save.plays[id] = play;
    }
  }
  save.myRoom = readMyRoom(raw.myRoom);
  const settings = isRecord(raw.settings) ? raw.settings : {};
  save.settings = { sound: settings.sound !== false, music: settings.music === true };
  const seen = isRecord(raw.seen) ? raw.seen : {};
  save.seen = { installHint: seen.installHint === true, zoomTip: seen.zoomTip === true };
  const stats = isRecord(raw.stats) ? raw.stats : {};
  save.stats = { placed: wholeNumber(stats.placed, 0) };
  return save;
}
