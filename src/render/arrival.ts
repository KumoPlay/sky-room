import { hasArt } from '../art';
import type { Beat, Rect } from '../content/format';
import { LAYER, placedRect, pointInRect, type RoomModel, type RoomState } from '../core';
import type { RoomView } from './roomView';
import { placeEl } from './svg';

/**
 * The wordless arrival scene: the resident comes in at the door, walks to
 * their spot (and sits down, if they sit), a little heart pops up, and their
 * room's moment plays (see BEATS in content/format.ts). About eight seconds;
 * a tap skips to the end. With reduced motion it is a few soft fades instead.
 * Afterwards the resident stays in the room.
 */
export interface ArrivalRun {
  done: Promise<void>;
  skip(): void;
}

/** Walking speed in room units per second. */
const WALK_SPEED = 190;

/** Where the resident ends up, and how they are layered: in front of the seat they sit on. */
export function residentPlace(model: RoomModel): { x: number; y: number; z: number; pose: 'stand' | 'sit' } | null {
  const a = model.arrival;
  if (!a || !model.resident) return null;
  const [x, y] = a.spot;
  if (a.pose === 'stand') return { x, y, z: LAYER.floor + y + 0.05, pose: 'stand' };
  // Sitting: in front of whatever piece the seat belongs to (and the things on it).
  let z = LAYER.floor + y + 0.05;
  for (const f of model.furniture) if (pointInRect(x, y, f.rect, 4)) z = Math.max(z, f.z + 0.55);
  return { x, y, z, pose: 'sit' };
}

/** Swaps the favourite thing's picture for its "-done" picture, when there is one. */
export function applyDoneArt(view: RoomView, model: RoomModel): void {
  const id = model.arrival?.favorite;
  const item = id ? model.itemById.get(id) : undefined;
  if (item && hasArt(`${item.art}-done`)) view.setArt(item.id, `${item.art}-done`);
}

/** The resident standing or sitting at their spot, as in a finished room. */
export function placeResident(view: RoomView, model: RoomModel, state: RoomState): void {
  const place = residentPlace(model);
  if (!place || !model.resident) return;
  view.showResident(model.resident.id, place.pose, place.x, place.y, place.z, state);
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The inside of the room (its walls and floor together), for dimming or warming the room only. */
function interior(model: RoomModel): Rect {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const s of model.surfaces) {
    if (s.kind !== 'floor' && s.kind !== 'wall') continue;
    x0 = Math.min(x0, s.rect[0]);
    y0 = Math.min(y0, s.rect[1]);
    x1 = Math.max(x1, s.rect[0] + s.rect[2]);
    y1 = Math.max(y1, s.rect[1] + s.rect[3]);
  }
  if (!Number.isFinite(x0)) return [...model.view];
  return [x0 - 20, y0 - 20, x1 - x0 + 40, y1 - y0 + 30];
}

export function playArrival(view: RoomView, model: RoomModel, state: RoomState, reduced: boolean): ArrivalRun {
  let skipped = false;
  let finish: () => void = () => undefined;
  const skipSignal = new Promise<void>((resolve) => {
    finish = resolve;
  });
  /** Waits, unless the player skips (then it returns at once). */
  const pause = (ms: number) => Promise.race([wait(ms), skipSignal]);
  const fx = view.effects;
  const made: HTMLElement[] = [];
  const add = (cls: string, r: Rect, parent: HTMLElement = fx): HTMLDivElement => {
    const el = document.createElement('div');
    el.className = cls;
    placeEl(el, r);
    parent.append(el);
    made.push(el);
    return el;
  };

  const run = async () => {
    const place = residentPlace(model);
    const a = model.arrival;
    if (!place || !a || !model.resident) return;
    const id = model.resident.id;
    const [doorX, doorY] = model.shell.door;
    // Where they walk to: their standing spot, or the floor in front of their seat.
    const floor = model.surfaces.find((s) => s.kind === 'floor');
    const floorFront = floor && floor.kind === 'floor' ? floor.rect[1] + floor.rect[3] - 18 : doorY;
    const walkTo: [number, number] = place.pose === 'stand' ? [place.x, place.y] : [place.x, Math.min(floorFront, Math.max(doorY, place.y + 110))];

    if (reduced) {
      const el = view.showResident(id, place.pose, place.x, place.y, place.z, state);
      el.classList.add('fade-in');
      await pause(900);
    } else {
      // The door glows, and in they come.
      add('door-glow', [doorX - 90, doorY - 270, 180, 280]);
      await pause(500);
      const el = view.showResident(id, 'stand', doorX, doorY, LAYER.floor + doorY + 0.05, state);
      el.classList.add('arrive-in');
      await pause(600);
      // Walk over, bobbing along.
      const distance = Math.hypot(walkTo[0] - doorX, walkTo[1] - doorY);
      const ms = Math.max(600, (distance / WALK_SPEED) * 1000);
      el.classList.add('walking');
      el.classList.toggle('face-left', walkTo[0] < doorX);
      el.style.transition = `left ${ms}ms ease-in-out, top ${ms}ms ease-in-out`;
      view.showResident(id, 'stand', walkTo[0], walkTo[1], LAYER.floor + walkTo[1] + 0.05, state);
      await pause(ms + 50);
      el.style.transition = '';
      el.classList.remove('walking', 'face-left');
      if (place.pose === 'sit') {
        // A little hop up onto the seat.
        view.showResident(id, 'sit', place.x, place.y, place.z, state);
        el.classList.remove('hop-up');
        void el.offsetWidth;
        el.classList.add('hop-up');
        await pause(500);
      }
    }
    if (skipped) return;
    // A happy heart.
    add('heart-pop', [place.x - 22, place.y - (place.pose === 'sit' ? 190 : 270), 44, 40]);
    await pause(900);
    if (skipped) return;
    playBeat(a.beat);
    await pause(reduced ? 1600 : 3200);
  };

  /** The room's moment. */
  const playBeat = (beat: Beat) => {
    const fav = model.arrival ? model.itemById.get(model.arrival.favorite) : undefined;
    const p = fav ? state.placed[fav.id] : undefined;
    const r = fav && p ? placedRect(model, fav, p) : null;
    if (r) {
      add('fav-glow', [r[0] - r[2] * 0.4, r[1] - r[3] * 0.4, r[2] * 1.8, r[3] * 1.8]);
      if (!reduced) for (let i = 0; i < 8; i += 1) {
        const s = add('sparkle', [r[0] + r[2] * Math.random(), r[1] + r[3] * Math.random(), 0, 0]);
        s.style.animationDelay = `${i * 0.12}s`;
      }
    }
    setTimeout(() => applyDoneArt(view, model), reduced ? 0 : 700);
    const windows = model.shell.windows ?? [];
    if (beat === 'rain' || beat === 'night') {
      for (const w of windows) {
        const pane = add(`window-fx window-${beat}${w.round ? ' round' : ''}`, w.rect);
        if (beat === 'rain') {
          const count = Math.max(8, Math.round(w.rect[2] / 14));
          for (let i = 0; i < count; i += 1) {
            const d = document.createElement('div');
            d.className = 'raindrop';
            d.style.left = `${(i / count) * 100 + Math.random() * 4}%`;
            d.style.animationDelay = `${Math.random() * 0.9}s`;
            d.style.animationDuration = `${0.6 + Math.random() * 0.4}s`;
            pane.append(d);
          }
        } else {
          for (let i = 0; i < 9; i += 1) {
            const st = document.createElement('div');
            st.className = 'night-star';
            st.style.left = `${10 + Math.random() * 80}%`;
            st.style.top = `${8 + Math.random() * 70}%`;
            st.style.animationDelay = `${Math.random() * 1.5}s`;
            pane.append(st);
          }
          const shoot = document.createElement('div');
          shoot.className = 'shooting-star';
          pane.append(shoot);
        }
      }
      if (beat === 'night') add('room-dim', interior(model));
    }
    if (!r) return;
    const cx = r[0] + r[2] / 2;
    const top = r[1];
    if (beat === 'bake') {
      add('room-warm', interior(model));
      add('loaf-pop', [cx - 30, top - 70, 60, 44]);
    }
    if (beat === 'paint' || beat === 'bloom') {
      for (let i = 0; i < 7; i += 1) {
        const el = add(beat === 'paint' ? `paint-heart paint-${i % 4}` : `petal petal-${i % 3}`, [cx - 12 + (i - 3) * 16, top - 10, 24, 22]);
        el.style.animationDelay = `${i * 0.18}s`;
      }
    }
  };

  const done = (async () => {
    await run();
    // Leave the room as it should stay: resident in place, the favourite's "-done" picture, no effects.
    placeResident(view, model, state);
    applyDoneArt(view, model);
    const el = fx.querySelectorAll('.window-fx, .room-dim, .room-warm');
    el.forEach((e) => e.classList.add('fade-out'));
    await wait(skipped ? 0 : 600);
    made.forEach((e) => e.remove());
  })();

  return {
    done,
    skip: () => {
      if (skipped) return;
      skipped = true;
      finish();
    },
  };
}
