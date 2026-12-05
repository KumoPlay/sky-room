import { artBox } from '../art';
import { floorById, wallpaperById } from '../content';
import type { Rect } from '../content/format';
import {
  isTuckedAway,
  placedLayer,
  placedRect,
  type ItemModel,
  type Placement,
  type RoomModel,
  type RoomState,
  type Surface,
} from '../core';
import { nextId, pictureSvg, placeEl, shellSvg, tintCss } from './svg';

/**
 * Draws one room: the shell behind, furniture and things as separate layers
 * (stacked by depth, so moving a thing in front of the bed is just a new
 * stacking order), and the cut-away frame in front. Positions are in room
 * units, which are CSS pixels inside this element; the camera scales the
 * whole element.
 *
 * Nothing here redraws while a finger moves: dragging moves one element in
 * the layer above (see held.ts) and the ghost below.
 */
interface ThingEl {
  el: HTMLDivElement;
  pose: HTMLDivElement;
  flip: boolean | null;
}

export class RoomView {
  readonly el: HTMLDivElement;
  private readonly things: HTMLDivElement;
  private readonly fx: HTMLDivElement;
  private readonly ghost: HTMLDivElement;
  private readonly kumo: HTMLDivElement;
  private readonly items = new Map<string, ThingEl>();
  private readonly furniture = new Map<string, HTMLDivElement>();
  private readonly fronts = new Map<string, HTMLDivElement>();
  private readonly containerOpen = new Map<string, boolean>();
  private ghostFor: string | null = null;
  private hintTimer: ReturnType<typeof setTimeout> | null = null;
  private hidden: string | null = null;
  private resident: { el: HTMLDivElement; z: number } | null = null;
  private readonly artOverride = new Map<string, string>();

  constructor(private readonly model: RoomModel) {
    const [w, h] = model.size;
    const ids = nextId();
    this.el = document.createElement('div');
    this.el.className = 'room';
    this.el.style.width = `${w}px`;
    this.el.style.height = `${h}px`;
    const wallpaper = wallpaperById(model.wallpaper);
    const floor = floorById(model.floor);
    this.el.innerHTML = shellSvg(model.shell.art, 'back', model.size, wallpaper, floor, ids);

    this.things = document.createElement('div');
    this.things.className = 'things';
    this.el.append(this.things);

    for (const f of model.furniture) {
      const el = document.createElement('div');
      el.className = 'furn';
      el.dataset.furn = f.id;
      if (f.flip) el.classList.add('flip');
      el.innerHTML = pictureSvg(f.art);
      placeEl(el, f.rect);
      this.things.append(el);
      this.furniture.set(f.id, el);
      for (const c of f.containers) {
        this.containerOpen.set(c.key, false);
        if (!c.frontArt || !c.frontRect) continue;
        const front = document.createElement('div');
        front.className = 'furn furn-front';
        if (f.flip) front.classList.add('flip');
        front.innerHTML = pictureSvg(c.frontArt);
        placeEl(front, c.frontRect);
        front.hidden = true;
        this.things.append(front);
        this.fronts.set(c.key, front);
      }
    }

    this.ghost = document.createElement('div');
    this.ghost.className = 'ghost';
    this.ghost.hidden = true;
    this.things.append(this.ghost);

    this.el.insertAdjacentHTML('beforeend', shellSvg(model.shell.art, 'front', model.size, undefined, undefined, ids));

    this.kumo = document.createElement('div');
    this.kumo.className = 'kumo-rest';
    this.kumo.innerHTML = pictureSvg('kumo/front');
    const [kx, ky] = model.shell.kumo;
    placeEl(this.kumo, [kx - 40, ky - 80, 80, 80]);
    this.kumo.hidden = true;
    this.el.append(this.kumo);

    this.fx = document.createElement('div');
    this.fx.className = 'fx';
    this.el.append(this.fx);
  }

  /** Brings the drawing in line with the state. Cheap enough to call after every change. */
  sync(state: RoomState): void {
    const { model } = this;
    // Containers: open or closed pictures.
    for (const f of model.furniture) {
      for (const c of f.containers) {
        const open = state.open.includes(c.key);
        if (this.containerOpen.get(c.key) === open) continue;
        this.containerOpen.set(c.key, open);
        const el = this.furniture.get(f.id)!;
        el.innerHTML = pictureSvg(open ? c.openArt : f.art);
        placeEl(el, open ? c.openRect : f.rect);
        const front = this.fronts.get(c.key);
        if (front) front.hidden = !open;
      }
    }

    const layers: { el: HTMLElement; z: number }[] = [];
    for (const f of model.furniture) {
      layers.push({ el: this.furniture.get(f.id)!, z: f.z });
      for (const c of f.containers) {
        const front = this.fronts.get(c.key);
        if (front && !front.hidden) layers.push({ el: front, z: f.z + 0.4 });
      }
    }
    for (const item of model.items) {
      const p = state.placed[item.id];
      const view = this.items.get(item.id);
      if (!p || isTuckedAway(model, state, item.id)) {
        if (view) view.el.hidden = true;
        continue;
      }
      const thing = view ?? this.makeItem(item);
      const rect = placedRect(model, item, p);
      if (!rect) continue;
      placeEl(thing.el, rect);
      thing.el.hidden = item.id === this.hidden;
      thing.el.dataset.mode = model.surfaceById.get(p.surface)?.kind === 'floor' && item.mounts.includes('lie') ? 'lie' : '';
      if (thing.flip !== p.flip) {
        thing.pose.classList.toggle('flip', p.flip);
        thing.flip = p.flip;
      }
      layers.push({ el: thing.el, z: placedLayer(model, item, p) });
    }
    if (this.resident) layers.push(this.resident);
    layers.sort((a, b) => a.z - b.z);
    layers.forEach((layer, i) => {
      const z = String(i + 1);
      if (layer.el.style.zIndex !== z) layer.el.style.zIndex = z;
    });
    this.ghost.style.zIndex = String(layers.length + 2);
    this.kumo.hidden = !state.kumo;
  }

  private makeItem(item: ItemModel): ThingEl {
    const el = document.createElement('div');
    el.className = 'item';
    el.dataset.item = item.id;
    const pose = document.createElement('div');
    pose.className = 'pose';
    pose.innerHTML = pictureSvg(this.artOverride.get(item.id) ?? item.art);
    const tint = tintCss(item.tint);
    if (tint) pose.setAttribute('style', tint);
    el.append(pose);
    this.things.append(el);
    const view = { el, pose, flip: null };
    this.items.set(item.id, view);
    return view;
  }

  /** Draws a thing with another picture (the "-done" picture after an arrival scene). */
  setArt(id: string, art: string): void {
    this.artOverride.set(id, art);
    const view = this.items.get(id);
    if (view) view.pose.innerHTML = pictureSvg(art);
  }

  /** Puts the resident in the room (or moves them). Returns their element, for the arrival scene to animate. */
  showResident(residentId: string, pose: 'stand' | 'sit', x: number, y: number, z: number, state: RoomState): HTMLDivElement {
    if (!this.resident) {
      const el = document.createElement('div');
      el.className = 'resident';
      el.innerHTML = '<div class="resident-body"></div>';
      this.things.append(el);
      this.resident = { el, z };
    }
    const { el } = this.resident;
    this.resident.z = z;
    const art = `residents/${residentId}/${pose}`;
    const body = el.firstElementChild as HTMLDivElement;
    if (el.dataset.art !== art) {
      body.innerHTML = pictureSvg(art);
      el.dataset.art = art;
    }
    const box = artBox(art) ?? [-50, -200, 100, 200];
    placeEl(el, [x + box[0], y + box[1], box[2], box[3]]);
    el.hidden = false;
    this.sync(state);
    return el;
  }

  hideResident(): void {
    if (this.resident) this.resident.el.hidden = true;
  }

  /** The effects layer (above everything in the room), for the arrival scene. */
  get effects(): HTMLDivElement {
    return this.fx;
  }

  /** Hides a thing while it is being dragged (it is drawn in the layer above instead). */
  setHidden(id: string | null, state: RoomState): void {
    this.hidden = id;
    this.sync(state);
  }

  /** The faint picture showing where a dragged thing would land (null: nowhere). */
  showGhost(item: ItemModel | null, p: Placement | null): void {
    if (!item || !p) {
      this.ghost.hidden = true;
      return;
    }
    const rect = placedRect(this.model, item, p);
    if (!rect) {
      this.ghost.hidden = true;
      return;
    }
    if (this.ghostFor !== item.id) {
      this.ghost.innerHTML = `<div class="pose">${pictureSvg(item.art)}</div>`;
      const tint = tintCss(item.tint);
      (this.ghost.firstElementChild as HTMLElement).setAttribute('style', tint);
      this.ghostFor = item.id;
    }
    (this.ghost.firstElementChild as HTMLElement).classList.toggle('flip', p.flip);
    placeEl(this.ghost, rect);
    this.ghost.hidden = false;
  }

  /** The faint picture of a piece of furniture where it would land (null: nowhere). */
  showPieceGhost(art: string | null, rect: Rect | null, flip: boolean): void {
    if (!art || !rect) {
      this.ghost.hidden = true;
      return;
    }
    const key = `piece:${art}`;
    if (this.ghostFor !== key) {
      this.ghost.innerHTML = `<div class="pose">${pictureSvg(art)}</div>`;
      this.ghostFor = key;
    }
    (this.ghost.firstElementChild as HTMLElement).classList.toggle('flip', flip);
    placeEl(this.ghost, rect);
    this.ghost.hidden = false;
  }

  /** Hides a piece of furniture (and the things on it) while it is dragged. */
  setPieceHidden(id: string | null, state: RoomState): void {
    for (const [fid, el] of this.furniture) el.style.visibility = fid === id ? 'hidden' : '';
    for (const [key, el] of this.fronts) el.style.visibility = id && key.startsWith(`${id}.`) ? 'hidden' : '';
    for (const [itemId, view] of this.items) {
      const p = state.placed[itemId];
      view.el.style.visibility = id && p?.surface.startsWith(`${id}.`) ? 'hidden' : '';
    }
  }

  /** A tiny bounce as a thing settles into place. */
  settle(id: string, reduced: boolean): void {
    const view = this.items.get(id);
    if (!view || reduced) return;
    const pose = view.pose;
    pose.classList.remove('settle', 'settle-hang');
    void pose.offsetWidth;
    const hang = this.model.itemById.get(id)?.mounts[0] === 'hang';
    pose.classList.add(hang ? 'settle-hang' : 'settle');
    pose.addEventListener('animationend', () => pose.classList.remove('settle', 'settle-hang'), { once: true });
  }

  /** The soft glow on things that would rather be elsewhere (a closed container glows for what is inside). */
  setGlow(ids: readonly string[], state: RoomState): void {
    const glowing = new Set(ids);
    for (const [id, view] of this.items) view.el.classList.toggle('glow', glowing.has(id));
    const closedWithGlow = new Set<string>();
    for (const id of ids) {
      const p = state.placed[id];
      const container = p ? this.model.surfaceById.get(p.surface)?.container : null;
      if (container && !state.open.includes(container)) closedWithGlow.add(this.model.containerByKey.get(container)!.owner);
    }
    for (const [id, el] of this.furniture) el.classList.toggle('glow', closedWithGlow.has(id));
  }

  /** Gently shows the surfaces a thing likes, for a few seconds. */
  showHint(surfaces: readonly Surface[], state: RoomState, ms = 2800): void {
    this.clearHint();
    const add = (cls: string, r: Rect) => {
      const el = document.createElement('div');
      el.className = `hint ${cls}`;
      placeEl(el, r);
      this.fx.append(el);
    };
    for (const s of surfaces) {
      if (s.container && !state.open.includes(s.container)) {
        const c = this.model.containerByKey.get(s.container);
        if (c) add('hint-area', c.hit);
        continue;
      }
      if (s.kind === 'line') add('hint-line', [s.x1, s.y - 6, s.x2 - s.x1, 12]);
      else if (s.kind === 'hooks') for (const [x, y] of s.points) add('hint-dot', [x - 13, y - 13, 26, 26]);
      else add(s.kind === 'floor' ? 'hint-area hint-floor' : 'hint-area', s.rect);
    }
    this.hintTimer = setTimeout(() => this.clearHint(), ms);
  }

  clearHint(): void {
    if (this.hintTimer) clearTimeout(this.hintTimer);
    this.hintTimer = null;
    this.fx.replaceChildren();
  }

  /** A little twirl when Kumo pops out and floats to its spot. */
  kumoArrive(reduced: boolean): void {
    this.kumo.hidden = false;
    if (reduced) return;
    this.kumo.classList.remove('arrive');
    void this.kumo.offsetWidth;
    this.kumo.classList.add('arrive');
  }

  /** A burst of sparkles over the room (the room is done). */
  celebrate(reduced: boolean): void {
    if (reduced) return;
    const [x, y, w, h] = this.model.view;
    for (let i = 0; i < 18; i += 1) {
      const el = document.createElement('div');
      el.className = 'sparkle';
      el.style.left = `${x + w * (0.1 + Math.random() * 0.8)}px`;
      el.style.top = `${y + h * (0.25 + Math.random() * 0.6)}px`;
      el.style.animationDelay = `${Math.random() * 0.6}s`;
      this.fx.append(el);
      setTimeout(() => el.remove(), 2200);
    }
  }

  destroy(): void {
    this.clearHint();
    this.el.remove();
  }
}

/** The SVG of a thing on its own (for the held thing and the box porch). */
export function itemSvg(item: ItemModel): { html: string; style: string } {
  return { html: pictureSvg(item.art), style: tintCss(item.tint) };
}

