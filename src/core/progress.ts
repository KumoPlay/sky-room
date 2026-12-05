import type { MyRoomState } from './myroom';
import type { Placement } from './placement';
import type { RoomState } from './room';

/** This game's name inside saves and backup codes. Every KumoPlay game has its own. */
export const GAME_ID = 'sky-room';

/** How a finished room was left, so it looks the same on the next visit. */
export interface RoomLayout {
  placed: Record<string, Placement>;
  open: string[];
}

export interface RoomProgress {
  /** The day the room was finished ("2026-11-30"), or '' while it is not. */
  done: string;
  /** The day Kumo was found in this room, or ''. */
  kumo: string;
  /** The finished room as the player last left it. */
  layout: RoomLayout | null;
}

export interface Settings {
  sound: boolean;
  music: boolean;
}

/** Everything that is saved. Change its shape only together with a save upgrade step (see save/migrations.ts). */
export interface SaveState {
  rooms: Record<string, RoomProgress>;
  /** Rooms being unpacked, by room id. */
  plays: Record<string, RoomState>;
  /** The player's own room (null until it is first opened). */
  myRoom: MyRoomState | null;
  settings: Settings;
  /** One-time tips already shown. */
  seen: { installHint: boolean; zoomTip: boolean };
  stats: { placed: number };
}

export const newRoomProgress = (): RoomProgress => ({ done: '', kumo: '', layout: null });

export const newSave = (): SaveState => ({
  rooms: {},
  plays: {},
  myRoom: null,
  settings: { sound: true, music: false },
  seen: { installHint: false, zoomTip: false },
  stats: { placed: 0 },
});

/** Today as "YYYY-MM-DD" on this device. */
export function today(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export const roomProgress = (save: SaveState, roomId: string): RoomProgress => save.rooms[roomId] ?? newRoomProgress();

export const isRoomDone = (save: SaveState, roomId: string): boolean => roomProgress(save, roomId).done !== '';

/**
 * Which rooms are open. The first is always open; each next one opens when
 * the one before it is finished. Worked out from what was finished, never
 * stored, so new rooms slot in by themselves.
 */
export function openRooms(save: SaveState, roomIdsInOrder: readonly string[]): Set<string> {
  const open = new Set<string>();
  for (const [i, id] of roomIdsInOrder.entries()) {
    if (i === 0 || isRoomDone(save, roomIdsInOrder[i - 1]!) || isRoomDone(save, id)) open.add(id);
    else break;
  }
  return open;
}
