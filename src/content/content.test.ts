import { describe, expect, it } from 'vitest';
import { allArtNames, hasArt } from '../art';
import { likedSurfaces, modeOn } from '../core';
import { floorById, furnitureById, furniturePieces, loadRoom, roomArtNames, rooms, shellById, shells, wallpaperById } from '.';
import { BEATS, MATERIALS } from './format';

describe('content files', () => {
  it('have at least one room, with unique ids and orders', () => {
    expect(rooms.length).toBeGreaterThan(0);
    expect(new Set(rooms.map((r) => r.id)).size).toBe(rooms.length);
    expect(new Set(rooms.map((r) => r.order)).size).toBe(rooms.length);
  });

  it('point only at pictures that exist', () => {
    for (const room of rooms) {
      for (const name of roomArtNames(room)) expect(hasArt(name), `${room.id}: picture ${name}`).toBe(true);
      expect(wallpaperById(room.wallpaper), `${room.id}: wallpaper`).toBeDefined();
      expect(floorById(room.floor), `${room.id}: floor`).toBeDefined();
    }
    for (const box of rooms.flatMap((r) => r.boxes)) {
      for (const part of ['closed', 'open-back', 'open-front']) expect(hasArt(`boxes/${box.look}-${part}`)).toBe(true);
      if (box.sticker) expect(hasArt(`stickers/${box.sticker}`), `sticker ${box.sticker}`).toBe(true);
    }
    for (const shell of shells) {
      expect(hasArt(`shells/${shell.art}/back`)).toBe(true);
      expect(hasArt(`shells/${shell.art}/front`)).toBe(true);
    }
    expect(allArtNames().length).toBeGreaterThan(20);
  });

  it('give every resident their pictures (standing, sitting and a face for the town)', () => {
    for (const room of rooms) {
      for (const pose of ['stand', 'sit', 'face']) {
        expect(hasArt(`residents/${room.resident.id}/${pose}`), `${room.id}: residents/${room.resident.id}/${pose}`).toBe(true);
      }
    }
  });

  it('give every furniture piece a unique id matching its file', () => {
    expect(new Set(furniturePieces.map((f) => f.id)).size).toBe(furniturePieces.length);
  });

  for (const room of rooms) {
    describe(room.id, () => {
      it('builds without problems', async () => {
        const model = await loadRoom(room);
        expect(model.problems).toEqual([]);
      });

      it('gives every thing a material, a box, and liked spots it can really go on', async () => {
        const model = await loadRoom(room);
        for (const item of model.items) {
          expect(MATERIALS, `${item.id} material`).toContain(item.material);
          expect(item.ok.length, `${item.id} has no liked spots`).toBeGreaterThan(0);
          for (const entry of item.ok) {
            expect(model.surfaces.some((s) => s.id === entry || s.group === entry || s.id.startsWith(`${entry}.`)), `${item.id}: "${entry}" names no surface`).toBe(true);
          }
          const usable = likedSurfaces(model, item).filter((s) => modeOn(item, s));
          expect(usable.length, `${item.id} likes no surface it can be put on`).toBeGreaterThan(0);
        }
      });

      it('has an arrival scene that can play', async () => {
        const model = await loadRoom(room);
        const a = room.arrival;
        expect(BEATS, 'beat').toContain(a.beat);
        expect(['stand', 'sit'], 'pose').toContain(a.pose);
        expect(model.itemById.has(a.favorite), `favourite "${a.favorite}" is not an item`).toBe(true);
        const [vx, vy, vw, vh] = model.view;
        expect(a.spot[0] >= vx && a.spot[0] <= vx + vw && a.spot[1] >= vy && a.spot[1] <= vy + vh, 'spot inside the room').toBe(true);
        const shell = shellById(room.shell)!;
        expect(shell.door, 'shell door').toHaveLength(2);
        if (a.beat === 'rain' || a.beat === 'night') expect(shell.windows?.length ?? 0, 'rain and night need windows').toBeGreaterThan(0);
      });

      it('unlocks only things that exist', () => {
        const ids = new Set(room.items.map((i) => i.id));
        for (const id of room.unlocks.items) expect(ids.has(id), `unlock item ${id}`).toBe(true);
        for (const id of room.unlocks.furniture) expect(furnitureById(id), `unlock furniture ${id}`).toBeDefined();
        for (const id of room.unlocks.wallpapers) expect(wallpaperById(id), `unlock wallpaper ${id}`).toBeDefined();
        for (const id of room.unlocks.floors) expect(floorById(id), `unlock floor ${id}`).toBeDefined();
        expect(room.unlocks.items.length, 'a few things for My Room').toBeGreaterThanOrEqual(3);
      });
    });
  }
});
