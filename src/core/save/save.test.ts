import { describe, expect, it } from 'vitest';
import { newSave, openRooms, today, type SaveState } from '../progress';
import {
  decodeSaveCode,
  encodeSaveCode,
  exportSaveCode,
  importSaveCode,
  migrateSave,
  normalizeState,
  openSave,
  SAVE_VERSION,
  SaveError,
  toSaveFile,
  type SaveFile,
} from '.';

function errorCode(run: () => unknown): string | null {
  try {
    run();
    return null;
  } catch (error) {
    return error instanceof SaveError ? error.code : 'other';
  }
}

function fullSave(): SaveState {
  const save = newSave();
  save.rooms['rainy-attic'] = {
    done: '2026-11-30',
    kumo: '2026-11-30',
    layout: { placed: { frog: { surface: 'bed.top', x: 700, y: 942, flip: true } }, open: ['chest.lid'] },
  };
  save.plays['bakery-loft'] = {
    opened: ['b1'],
    loose: 'whisk',
    placed: { bowl: { surface: 'counter.top', x: 300, y: 800, flip: false } },
    open: [],
    kumo: false,
  };
  save.myRoom = {
    wallpaper: 'petal-dots',
    floor: 'light-boards',
    furniture: [{ uid: 'f1', piece: 'small-bed', x: 760, y: 1042, flip: false }],
    things: [{ uid: 't2', ref: 'rainy-attic/frog-plush', surface: 'f1.top', x: 700, y: 942, flip: true }],
    open: [],
    next: 3,
  };
  save.settings = { sound: false, music: true };
  save.seen = { installHint: true, zoomTip: true };
  save.stats = { placed: 42 };
  return save;
}

describe('save files', () => {
  it('open again exactly as they were saved, including a room in progress', () => {
    const save = fullSave();
    expect(openSave(JSON.parse(JSON.stringify(toSaveFile(save, 7))))).toEqual({ state: save, rev: 7 });
  });

  it('repair damaged or strange values instead of failing', () => {
    const save = normalizeState({
      rooms: { 'rainy-attic': { done: 'yesterday', kumo: 3, layout: { placed: { a: { surface: 'x', x: 'no' }, b: { surface: 'y', x: 1, y: 2 } } } } },
      plays: { broken: 'nope', ok: { opened: ['b1', 'b1', 5], placed: 'x' } },
      settings: { sound: 'yes', music: 1 },
      stats: { placed: -4 },
    });
    expect(save.rooms['rainy-attic']).toEqual({ done: '', kumo: '', layout: { placed: { b: { surface: 'y', x: 1, y: 2, flip: false } }, open: [] } });
    expect(save.plays).toEqual({ ok: { opened: ['b1'], loose: null, placed: {}, open: [], kumo: false } });
    expect(save.settings).toEqual({ sound: true, music: false });
    expect(save.stats.placed).toBe(0);
  });

  it('keep My Room safe: broken pieces are left out, unknown things are kept', () => {
    const save = normalizeState({
      myRoom: {
        wallpaper: 'petal-dots',
        furniture: [{ uid: 'f1', piece: 'small-bed', x: 1, y: 2 }, { uid: 'f1', piece: 'dup', x: 1, y: 2 }, { piece: 'no-uid', x: 1, y: 2 }],
        things: [{ uid: 't9', ref: 'future-room/lamp', surface: 'f1.top', x: 3, y: 4 }, { uid: 't3', ref: 'x', surface: 'floor', x: 'no' }],
        next: 2,
      },
    });
    expect(save.myRoom?.furniture.map((f) => f.uid)).toEqual(['f1']);
    expect(save.myRoom?.things.map((t) => t.ref)).toEqual(['future-room/lamp']);
    // New uids never clash with ones already used.
    expect(save.myRoom?.next).toBe(10);
    expect(save.myRoom?.floor).toBe('');
  });

  it('keep progress for rooms this version does not know', () => {
    const save = normalizeState({ rooms: { 'future-room': { done: '2027-01-01' } } });
    expect(save.rooms['future-room']?.done).toBe('2027-01-01');
  });

  it('refuse saves that are not ours, or from a newer version', () => {
    expect(errorCode(() => openSave({ hello: 1 }))).toBe('not-a-save');
    expect(errorCode(() => openSave({ app: 'peek-a-kumo', v: 1, rev: 1, state: {} }))).toBe('other-game');
    expect(errorCode(() => openSave({ app: 'sky-room', v: SAVE_VERSION + 1, rev: 1, state: {} }))).toBe('too-new');
    expect(errorCode(() => openSave({ app: 'sky-room', v: 1, rev: 1, state: [] }))).toBe('corrupt');
  });
});

describe('save upgrades', () => {
  const v1: SaveFile = { app: 'sky-room', v: 1, rev: 3, state: { rooms: {} } };

  it('walk an old save through every step, without changing the original', () => {
    const table = {
      1: (s: Record<string, unknown>) => ({ ...s, added: 'two' }),
      2: (s: Record<string, unknown>) => ({ ...s, also: 'three' }),
    };
    const copy = JSON.stringify(v1);
    const out = migrateSave(v1, table, 3);
    expect(out).toEqual({ app: 'sky-room', v: 3, rev: 3, state: { rooms: {}, added: 'two', also: 'three' } });
    expect(JSON.stringify(v1)).toBe(copy);
  });

  it('call a save corrupt when a step is missing or fails', () => {
    expect(errorCode(() => migrateSave(v1, {}, 2))).toBe('corrupt');
    expect(errorCode(() => migrateSave(v1, { 1: () => { throw new Error('x'); } }, 2))).toBe('corrupt');
    expect(errorCode(() => migrateSave({ ...v1, v: 0 }, {}, 1))).toBe('corrupt');
  });
});

describe('backup codes', () => {
  it('carry the whole save, and survive spaces and line breaks', () => {
    const save = fullSave();
    const code = exportSaveCode(save, 9);
    expect(code.startsWith('KUMO1.')).toBe(true);
    const spaced = code.replace(/(.{20})/g, '$1\n ');
    expect(importSaveCode(spaced)).toEqual({ state: save, rev: 9 });
  });

  it('catch codes that were cut short, changed, or come from another game', () => {
    const code = exportSaveCode(fullSave(), 1);
    expect(errorCode(() => importSaveCode(code.slice(0, -3)))).toBe('corrupt');
    expect(errorCode(() => importSaveCode(code.replace('KUMO1.e', 'KUMO1.f')))).toBe('corrupt');
    expect(errorCode(() => importSaveCode('hello'))).toBe('not-a-save');
    const other = encodeSaveCode({ app: 'kumo-cafe', v: 1, rev: 1, state: {} } as unknown as SaveFile);
    expect(errorCode(() => decodeSaveCode(other))).toBe('other-game');
  });
});

describe('opening rooms', () => {
  const ids = ['a', 'b', 'c'];

  it('opens the first room, then each next one when the one before is finished', () => {
    const save = newSave();
    expect([...openRooms(save, ids)]).toEqual(['a']);
    save.rooms.a = { done: '2026-11-30', kumo: '', layout: null };
    expect([...openRooms(save, ids)]).toEqual(['a', 'b']);
  });

  it('writes days as year-month-day', () => {
    expect(today(new Date(2026, 10, 30))).toBe('2026-11-30');
  });
});
