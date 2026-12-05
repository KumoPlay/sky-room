import {
  applyAction,
  boxContents,
  boxGone,
  clamp,
  Gestures,
  isComplete,
  isUnpacked,
  likedSurfaces,
  misplaced,
  modeOn,
  pickAt,
  placedRect,
  resolveDrop,
  type GestureEvent,
  type ItemModel,
  type Placement,
  type PointerKind,
  type RoomAction,
  type RoomModel,
  type RoomState,
} from '../../core';
import { artBox, hasArt } from '../../art';
import { applyDoneArt, placeResident, playArrival, residentPlace, type ArrivalRun } from '../../render/arrival';
import { composeRoom } from '../../render/compose';
import { Camera } from '../../render/camera';
import { HeldView } from '../../render/held';
import { PorchView } from '../../render/porchView';
import { RoomView } from '../../render/roomView';
import { blockTouchDefaults } from '../../platform/input';
import { sfx, wake } from '../../sound/sfx';

/**
 * Runs one room on screen: turns fingers into room actions (core/room.ts),
 * keeps the drawing in step, plays the sounds, and tells the screen around it
 * what changed so it can save. All the rules live in core/; this file is the
 * glue between them and the page.
 */
export type PlayMode = 'unpack' | 'free';

export interface ControllerInfo {
  canUndo: boolean;
  zoomed: boolean;
}

export interface ControllerHooks {
  /** After every change to the room (save it). */
  onState(state: RoomState): void;
  /** The undo button or zoom changed. */
  onInfo(info: ControllerInfo): void;
  /** Everything is unpacked and in a liked spot. */
  onComplete(state: RoomState): void;
  onKumo(): void;
  onPlaced(): void;
}

export interface ControllerEls {
  /** Takes every finger: the room and the porch. */
  area: HTMLElement;
  /** The window onto the room (the camera moves the room inside it). */
  stage: HTMLElement;
  /** Where the box porch goes. */
  porch: HTMLElement;
  /** The layer the held thing is drawn in (covers the screen). */
  overlay: HTMLElement;
}

type Target =
  | { kind: 'item'; id: string }
  | { kind: 'loose' }
  | { kind: 'box'; id: string }
  | { kind: 'kumo' }
  | { kind: 'container'; key: string }
  | { kind: 'room' }
  | { kind: 'outside' };

interface Drag {
  item: ItemModel;
  /** Where it came from: a placed spot, or the box porch. */
  from: Placement | null;
  kind: PointerKind;
  flip: boolean;
  /** The finger, in screen pixels. */
  px: number;
  py: number;
  /** Offset from finger to the thing's centre: at the start, and lifted. */
  grab: { x: number; y: number };
  lift: { x: number; y: number };
  startSize: { w: number; h: number };
  started: number;
  placement: Placement | null;
  hoverContainer: string | null;
  hoverSince: number;
}

/** How far above the finger a dragged thing floats on touch screens (pixels between finger and its bottom). */
const LIFT_GAP = 26;
/** Dragged things are drawn a little bigger, as if picked up. */
const LIFT_SCALE = 1.08;
const LIFT_MS = 140;
/** Hold a thing over a closed chest or cabinet this long and it opens. */
const SPRING_OPEN_MS = 450;
/** A fingertip, in screen pixels: small things are this easy to touch. */
const TOUCH_SIZE = 44;
/** Zoom range: from the whole room to this many times closer. */
const MAX_ZOOM = 3;
/** Dragging this close to the edge of a zoomed-in room scrolls it. */
const EDGE = 36;

export class RoomController {
  private state: RoomState;
  private prev: RoomState | null = null;
  private readonly room: RoomView;
  private readonly porch: PorchView;
  private readonly held: HeldView;
  private readonly camera: Camera;
  private readonly gestures = new Gestures<Target>((t) => t.kind === 'item' || t.kind === 'loose');
  private drag: Drag | null = null;
  private frame = 0;
  private completed = false;
  private glowing = false;
  private lastTouched: string | null = null;
  private zoomed = false;
  private arrival: ArrivalRun | null = null;
  private readonly cleanups: (() => void)[] = [];

  constructor(
    private readonly els: ControllerEls,
    private readonly model: RoomModel,
    initial: RoomState,
    private mode: PlayMode,
    private readonly reduced: boolean,
    private readonly hooks: ControllerHooks,
  ) {
    this.state = initial;
    this.room = new RoomView(model);
    els.stage.append(this.room.el);
    // In a finished room the porch only ever shows Kumo's box, while Kumo is still hiding in it.
    this.porch = new PorchView(model, reduced);
    els.porch.append(this.porch.el);
    this.held = new HeldView(els.overlay);
    this.camera = new Camera(this.room.el, model.size[0], model.size[1], {
      maxZoom: MAX_ZOOM,
      reducedMotion: reduced,
      margin: 6,
      fit: model.view,
    });
    this.camera.onChange(() => this.onCamera());
    this.room.sync(this.state);
    this.porch.sync(this.state);
    this.completed = mode === 'unpack' && isComplete(model, this.state);
    // A finished room: its resident lives here now.
    if (mode === 'free' && model.resident) {
      placeResident(this.room, model, this.state);
      applyDoneArt(this.room, model);
    }
    this.updateGlow(false);
    this.listen();
    this.resize();
  }

  // ─── Fingers ─────────────────────────────────────────────────────────────

  private listen(): void {
    const { area, stage } = this.els;
    const kindOf = (e: PointerEvent): PointerKind => (e.pointerType === 'mouse' ? 'mouse' : e.pointerType === 'pen' ? 'pen' : 'touch');
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      wake();
      try {
        area.setPointerCapture(e.pointerId);
      } catch {
        // The pointer is already gone.
      }
      const target = this.targetAt(e);
      this.handle(this.gestures.down(e.pointerId, e.clientX, e.clientY, e.timeStamp, kindOf(e), target));
    };
    const move = (e: PointerEvent) => {
      const events = this.gestures.move(e.pointerId, e.clientX, e.clientY, e.timeStamp);
      if (events.length) this.handle(events);
    };
    const up = (e: PointerEvent) => this.handle(this.gestures.up(e.pointerId, e.clientX, e.clientY, e.timeStamp));
    const cancel = (e: PointerEvent) => this.handle(this.gestures.cancel(e.pointerId));
    const wheel = (e: WheelEvent) => {
      if (this.drag) return;
      e.preventDefault();
      const r = stage.getBoundingClientRect();
      const amount = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      this.camera.stop();
      this.camera.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-amount * (e.ctrlKey ? 0.01 : 0.0015)));
    };
    area.addEventListener('pointerdown', down);
    area.addEventListener('pointermove', move);
    area.addEventListener('pointerup', up);
    area.addEventListener('pointercancel', cancel);
    stage.addEventListener('wheel', wheel, { passive: false });
    const unblock = blockTouchDefaults(area);
    const observer = new ResizeObserver(() => this.resize());
    observer.observe(stage);
    this.cleanups.push(() => {
      area.removeEventListener('pointerdown', down);
      area.removeEventListener('pointermove', move);
      area.removeEventListener('pointerup', up);
      area.removeEventListener('pointercancel', cancel);
      stage.removeEventListener('wheel', wheel);
      unblock();
      observer.disconnect();
    });
  }

  private targetAt(e: PointerEvent): Target {
    const el = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-kumo],[data-loose],[data-box]') : null;
    if (el && this.porch.el.contains(el)) {
      if (el.dataset.kumo) return { kind: 'kumo' };
      if (el.dataset.loose) return this.state.loose ? { kind: 'loose' } : { kind: 'outside' };
      return { kind: 'box', id: el.dataset.box! };
    }
    const r = this.els.stage.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return { kind: 'outside' };
    const p = this.camera.toScene(e.clientX - r.left, e.clientY - r.top);
    const hit = pickAt(this.model, this.state, p.x, p.y, TOUCH_SIZE / this.camera.scale);
    if (hit.kind === 'item') return { kind: 'item', id: hit.id };
    if (hit.kind === 'container') return { kind: 'container', key: hit.key };
    return { kind: 'room' };
  }

  private handle(events: GestureEvent<Target>[]): void {
    if (this.arrival) {
      // During the arrival scene a tap skips it; nothing else happens.
      if (events.some((e) => e.type === 'tap')) this.arrival.skip();
      return;
    }
    for (const e of events) {
      switch (e.type) {
        case 'tap':
          this.tap(e.target);
          break;
        case 'drag-start':
          this.startDrag(e.target, e.x0, e.y0, e.x, e.y, e.kind);
          break;
        case 'drag-move':
          if (this.drag) {
            this.drag.px = e.x;
            this.drag.py = e.y;
            this.requestFrame();
          }
          break;
        case 'drop':
          if (this.drag) {
            this.drag.px = e.x;
            this.drag.py = e.y;
            this.updateDrag(performance.now());
            this.endDrag(true);
          }
          break;
        case 'drag-cancel':
          this.endDrag(false);
          break;
        case 'view-start':
          this.camera.stop();
          break;
        case 'pan':
          this.camera.panBy(e.dx, e.dy);
          break;
        case 'pinch': {
          const r = this.els.stage.getBoundingClientRect();
          this.camera.zoomAt(e.x - r.left, e.y - r.top, e.scale);
          this.camera.panBy(e.dx, e.dy);
          break;
        }
        case 'view-end':
          this.camera.glide(e.vx, e.vy);
          break;
      }
    }
  }

  // ─── Taps ────────────────────────────────────────────────────────────────

  private tap(target: Target): void {
    switch (target.kind) {
      case 'item':
        if (this.act({ type: 'flip', item: target.id }, true)) {
          this.lastTouched = target.id;
          sfx.flip();
        }
        break;
      case 'loose':
        this.porch.hopLoose();
        break;
      case 'box':
        this.tapBox(target.id);
        break;
      case 'kumo':
        this.findKumo();
        break;
      case 'container': {
        const open = !this.state.open.includes(target.key);
        if (this.act({ type: 'toggle', container: target.key }, false)) sfx.container(open);
        break;
      }
      default:
        break;
    }
  }

  private tapBox(id: string): void {
    const box = this.model.boxes.find((b) => b.id === id);
    if (!box) return;
    if (!this.state.opened.includes(id)) {
      if (this.act({ type: 'open-box', box: id }, false)) sfx.boxOpen();
      return;
    }
    if (this.state.loose) {
      this.porch.hopLoose();
      this.porch.wiggle(id);
      return;
    }
    if (boxContents(this.state, box).length > 0) {
      if (this.act({ type: 'take', box: id }, true)) sfx.takeOut();
      return;
    }
    if (box.kumo && !this.state.kumo) this.findKumo();
  }

  private findKumo(): void {
    if (!this.act({ type: 'find-kumo' }, false)) return;
    this.porch.kumoFound();
    this.room.kumoArrive(this.reduced);
    sfx.kumo();
    this.hooks.onKumo();
  }

  // ─── Dragging ────────────────────────────────────────────────────────────

  private startDrag(target: Target, x0: number, y0: number, x: number, y: number, kind: PointerKind): void {
    const id = target.kind === 'item' ? target.id : this.state.loose;
    const item = id ? this.model.itemById.get(id) : undefined;
    if (!item) return;
    const from = target.kind === 'item' ? (this.state.placed[item.id] ?? null) : null;
    const stage = this.els.stage.getBoundingClientRect();
    let start: { cx: number; cy: number; w: number; h: number } | null = null;
    if (from) {
      const r = placedRect(this.model, item, from);
      if (r) {
        const tl = this.camera.toView(r[0], r[1]);
        start = { cx: stage.left + tl.x + (r[2] * this.camera.scale) / 2, cy: stage.top + tl.y + (r[3] * this.camera.scale) / 2, w: r[2] * this.camera.scale, h: r[3] * this.camera.scale };
      }
    } else {
      const r = this.porch.looseRect();
      if (r) start = { cx: r.left + r.width / 2, cy: r.top + r.height / 2, w: r.width, h: r.height };
    }
    if (!start) return;
    const w = item.w * this.camera.scale * LIFT_SCALE;
    const h = item.h * this.camera.scale * LIFT_SCALE;
    const grab = { x: start.cx - x0, y: start.cy - y0 };
    const k = w / Math.max(1, start.w);
    const lift =
      kind === 'touch'
        ? { x: 0, y: -(h / 2 + LIFT_GAP) }
        : { x: clamp(grab.x * k, -w / 2, w / 2), y: clamp(grab.y * k, -h / 2, h / 2) };
    this.drag = {
      item,
      from,
      kind,
      flip: from?.flip ?? false,
      px: x,
      py: y,
      grab,
      lift,
      startSize: { w: start.w, h: start.h },
      started: performance.now(),
      placement: null,
      hoverContainer: null,
      hoverSince: 0,
    };
    this.held.show(item, this.drag.flip, start.cx, start.cy, start.w, start.h);
    if (from) this.room.setHidden(item.id, this.state);
    else this.porch.setLooseVisible(false);
    this.room.clearHint();
    this.lastTouched = item.id;
    sfx.lift();
    this.requestFrame();
  }

  private requestFrame(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame((now) => {
      this.frame = 0;
      if (this.updateDrag(now)) this.requestFrame();
    });
  }

  /** Moves the held thing and finds where it would land. Returns true while it needs more frames. */
  private updateDrag(now: number): boolean {
    const d = this.drag;
    if (!d) return false;
    const t = this.reduced ? 1 : clamp((now - d.started) / LIFT_MS, 0, 1);
    const e = 1 - (1 - t) ** 3;
    const w = d.item.w * this.camera.scale * LIFT_SCALE;
    const h = d.item.h * this.camera.scale * LIFT_SCALE;
    this.held.resize(d.startSize.w + (w - d.startSize.w) * e, d.startSize.h + (h - d.startSize.h) * e);
    const ox = d.grab.x + (d.lift.x - d.grab.x) * e;
    const oy = d.grab.y + (d.lift.y - d.grab.y) * e;
    this.held.moveTo(d.px + ox, d.py + oy);

    // Near the edge of a zoomed-in room: scroll along.
    const stage = this.els.stage.getBoundingClientRect();
    let panning = false;
    if (this.camera.zoom > 1.02) {
      const dx = d.px < stage.left + EDGE ? 8 : d.px > stage.right - EDGE ? -8 : 0;
      const dy = d.py < stage.top + EDGE ? 8 : d.py > stage.bottom - EDGE && d.py < stage.bottom ? -8 : 0;
      if (dx || dy) {
        const before = { x: this.camera.x, y: this.camera.y };
        this.camera.panBy(dx, dy);
        panning = before.x !== this.camera.x || before.y !== this.camera.y;
      }
    }

    const centre = this.camera.toScene(d.px + ox - stage.left, d.py + oy - stage.top);
    const open = new Set(this.state.open);
    d.placement = resolveDrop(this.model, this.state.placed, d.item.id, centre.x, centre.y, open, d.flip);
    this.room.showGhost(d.item, d.placement);

    // Hovering over a closed chest or cabinet opens it.
    const over = [...this.model.containerByKey.values()].find(
      (c) => !open.has(c.key) && centre.x >= c.hit[0] && centre.x <= c.hit[0] + c.hit[2] && centre.y + d.item.h / 2 >= c.hit[1] && centre.y - d.item.h / 2 <= c.hit[1] + c.hit[3],
    );
    if (over?.key !== d.hoverContainer) {
      d.hoverContainer = over?.key ?? null;
      d.hoverSince = now;
    } else if (over && now - d.hoverSince > SPRING_OPEN_MS) {
      if (this.act({ type: 'toggle', container: over.key }, false)) sfx.container(true);
      d.hoverContainer = null;
    }
    return t < 1 || panning || !!d.hoverContainer;
  }

  private endDrag(drop: boolean): void {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.room.showGhost(null, null);
    const stage = this.els.stage.getBoundingClientRect();
    const flyMs = this.reduced ? 0 : 130;
    const placement = drop ? d.placement : null;
    const next = placement ? applyAction(this.model, this.state, { type: 'place', item: d.item.id, at: placement }) : null;
    if (next && placement) {
      const r = placedRect(this.model, d.item, placement)!;
      const tl = this.camera.toView(r[0], r[1]);
      const s = this.camera.scale;
      this.room.setHidden(d.item.id, this.state);
      this.commit(next, true);
      sfx.place(d.item.material, Math.max(d.item.w, d.item.h));
      this.hooks.onPlaced();
      void this.held.flyTo(stage.left + tl.x + (r[2] * s) / 2, stage.top + tl.y + (r[3] * s) / 2, r[2] * s, r[3] * s, flyMs).then(() => {
        this.room.setHidden(null, this.state);
        this.room.settle(d.item.id, this.reduced);
      });
      this.porch.setLooseVisible(true);
      return;
    }
    // Nowhere to land: back where it came from.
    if (drop) sfx.back();
    if (d.from) {
      const r = placedRect(this.model, d.item, d.from)!;
      const tl = this.camera.toView(r[0], r[1]);
      const s = this.camera.scale;
      void this.held.flyTo(stage.left + tl.x + (r[2] * s) / 2, stage.top + tl.y + (r[3] * s) / 2, r[2] * s, r[3] * s, flyMs * 1.6).then(() =>
        this.room.setHidden(null, this.state),
      );
    } else {
      const r = this.porch.looseRect();
      const done = () => this.porch.setLooseVisible(true);
      if (r) void this.held.flyTo(r.left + r.width / 2, r.top + r.height / 2, r.width, r.height, flyMs * 1.6).then(done);
      else {
        this.held.hide();
        done();
      }
    }
  }

  // ─── Changes ─────────────────────────────────────────────────────────────

  /** Applies an action; returns false (with no change) when it does not make sense now. */
  private act(action: RoomAction, undoable: boolean): boolean {
    const next = applyAction(this.model, this.state, action);
    if (!next) return false;
    this.commit(next, undoable);
    return true;
  }

  private commit(next: RoomState, undoable: boolean): void {
    const before = this.state;
    if (undoable && !this.completed) this.prev = before;
    this.state = next;
    this.room.sync(next);
    const folding = this.model.boxes.some((b) => !boxGone(before, b) && boxGone(next, b));
    this.porch.sync(next);
    if (folding) sfx.fold();
    this.hooks.onState(next);
    this.updateGlow(true);
    this.emitInfo();
    if (this.mode === 'unpack' && !this.completed && isComplete(this.model, next)) {
      this.completed = true;
      this.prev = null;
      this.emitInfo();
      this.hooks.onComplete(next);
    }
  }

  private updateGlow(withSound: boolean): void {
    const ids = this.mode === 'unpack' && isUnpacked(this.model, this.state) ? misplaced(this.model, this.state) : [];
    this.room.setGlow(ids, this.state);
    if (withSound && ids.length > 0 && !this.glowing) sfx.shimmer();
    this.glowing = ids.length > 0;
  }

  private emitInfo(): void {
    this.hooks.onInfo({ canUndo: this.prev !== null, zoomed: this.zoomed });
  }

  private onCamera(): void {
    const zoomed = this.camera.zoom > 1.02;
    if (zoomed !== this.zoomed) {
      this.zoomed = zoomed;
      this.emitInfo();
    }
  }

  private resize(): void {
    const r = this.els.stage.getBoundingClientRect();
    this.camera.setView(r.width, r.height);
    this.porch.setLooseScale(this.camera.baseScale);
  }

  // ─── Buttons ─────────────────────────────────────────────────────────────

  undo(): void {
    if (!this.prev || this.drag || this.completed) return;
    const prev = this.prev;
    this.prev = null;
    this.state = prev;
    this.room.sync(prev);
    this.porch.sync(prev);
    this.hooks.onState(prev);
    this.updateGlow(false);
    this.emitInfo();
    sfx.undo();
  }

  /** Gently shows where the thing in hand (or the last one touched, or one that is glowing) likes to go. */
  hint(): void {
    const glowing = this.mode === 'unpack' && isUnpacked(this.model, this.state) ? misplaced(this.model, this.state) : [];
    const id =
      this.state.loose ??
      (this.lastTouched && glowing.includes(this.lastTouched) ? this.lastTouched : null) ??
      glowing[0] ??
      (this.lastTouched && this.state.placed[this.lastTouched] ? this.lastTouched : null);
    const item = id ? this.model.itemById.get(id) : undefined;
    if (!item) {
      // Nothing in hand: point at a box that still has things in it.
      const box = this.model.boxes.find((b) => boxContents(this.state, b).length > 0);
      if (box) this.porch.wiggle(box.id);
      if (this.state.loose) this.porch.hopLoose();
      return;
    }
    const surfaces = likedSurfaces(this.model, item).filter((s) => modeOn(item, s));
    this.room.showHint(surfaces, this.state);
    if (this.state.loose === item.id) this.porch.hopLoose();
    sfx.shimmer();
  }

  fit(): void {
    this.camera.fit();
  }

  /** The room is finished: celebrate, then switch to free arranging (no boxes, no glow). */
  celebrate(): void {
    this.room.celebrate(this.reduced);
    sfx.complete();
  }

  /** The resident arrives home. Resolves when the scene is over (or skipped). */
  async playArrival(): Promise<void> {
    if (!this.model.resident || !this.model.arrival) return;
    this.endDrag(false);
    this.room.clearHint();
    this.room.setGlow([], this.state);
    this.camera.fit();
    this.arrival = playArrival(this.room, this.model, this.state, this.reduced);
    this.els.area.classList.add('is-scene');
    await this.arrival.done;
    this.arrival = null;
    this.els.area.classList.remove('is-scene');
  }

  get playingScene(): boolean {
    return this.arrival !== null;
  }

  setFree(): void {
    this.mode = 'free';
    this.prev = null;
    this.updateGlow(false);
    this.emitInfo();
  }

  get current(): RoomState {
    return this.state;
  }

  /** The room as a standalone picture for photo mode: resident, Kumo and all. */
  photo(): { svg: string; view: [number, number, number, number] } {
    const { model } = this;
    const place = this.mode === 'free' ? residentPlace(model) : null;
    let resident: { art: string; rect: [number, number, number, number]; z: number } | null = null;
    if (place && model.resident) {
      const art = `residents/${model.resident.id}/${place.pose}`;
      const box = artBox(art);
      if (box) resident = { art, rect: [place.x + box[0], place.y + box[1], box[2], box[3]], z: place.z };
    }
    const fav = model.arrival?.favorite;
    const favItem = fav ? model.itemById.get(fav) : undefined;
    const done = favItem && this.mode === 'free' && hasArt(`${favItem.art}-done`) ? `${favItem.art}-done` : undefined;
    return composeRoom(model, this.state, {
      scenery: true,
      view: model.view,
      resident,
      kumo: this.state.kumo,
      artFor: (id) => (id === fav ? done : undefined),
    });
  }

  /** A room point on screen (for the dev helpers and tests). */
  screenOf(x: number, y: number): { x: number; y: number; scale: number } {
    const r = this.els.stage.getBoundingClientRect();
    const v = this.camera.toView(x, y);
    return { x: r.left + v.x, y: r.top + v.y, scale: this.camera.scale };
  }

  destroy(): void {
    this.cleanups.forEach((fn) => fn());
    if (this.frame) cancelAnimationFrame(this.frame);
    this.gestures.reset();
    this.camera.destroy();
    this.room.destroy();
    this.porch.destroy();
    this.held.el.remove();
  }
}
