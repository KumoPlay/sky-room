import { artBox } from '../../art';
import { furnitureById, myRoomModel, thingByRef, wallpaperById, floorById } from '../../content';
import {
  addPiece,
  addThing,
  applyAction,
  clamp,
  Gestures,
  movePiece,
  myRoomRoomState,
  MY_ROOM_LIMITS,
  pickAt,
  pieceFits,
  pieceRects,
  placedRect,
  removePiece,
  removeThing,
  resolveDrop,
  resolvePieceDrop,
  withRoomState,
  type GestureEvent,
  type MyRoomState,
  type Placement,
  type PointerKind,
  type RoomModel,
  type RoomState,
} from '../../core';
import { Camera } from '../../render/camera';
import { composeRoom } from '../../render/compose';
import { HeldView } from '../../render/held';
import { RoomView } from '../../render/roomView';
import { pictureSvg } from '../../render/svg';
import { blockTouchDefaults } from '../../platform/input';
import { sfx, wake } from '../../sound/sfx';

/**
 * Runs My Room: free decorating with no rules. Things and furniture come out
 * of the drawer by dragging (or a tap puts them somewhere free), move around
 * the room, flip with a tap, and go back by dropping them on the drawer.
 * Moving a piece of furniture carries everything on it.
 *
 * My Room is rebuilt as a fresh room model after every change of furniture,
 * wallpaper or floor (cheap: a few dozen objects), so all the snapping rules
 * are the same as in residents' rooms.
 */
export interface DecorEls {
  area: HTMLElement;
  stage: HTMLElement;
  /** The drawer's scrolling list of tiles (inside `area`). */
  drawer: HTMLElement;
  overlay: HTMLElement;
}

export interface DecorHooks {
  onState(state: MyRoomState): void;
  onInfo(info: { canUndo: boolean; zoomed: boolean; full: boolean }): void;
}

type Target =
  | { kind: 'item'; id: string }
  | { kind: 'furniture'; id: string }
  | { kind: 'container'; key: string; owner: string }
  | { kind: 'tile'; type: 'thing' | 'piece' | 'wallpaper' | 'floor'; ref: string; el: HTMLElement }
  | { kind: 'drawer' }
  | { kind: 'room' };

interface Drag {
  kind: 'thing' | 'piece';
  /** The thing or piece being moved; for a new one, the uid it will get. */
  uid: string;
  isNew: boolean;
  ref: string;
  px: number;
  py: number;
  grab: { x: number; y: number };
  lift: { x: number; y: number };
  startSize: { w: number; h: number };
  size: { w: number; h: number };
  started: number;
  flip: boolean;
  back: { cx: number; cy: number; w: number; h: number };
  thingAt: Placement | null;
  pieceAt: { x: number; y: number } | null;
  overDrawer: boolean;
}

const LIFT_GAP = 26;
const LIFT_SCALE = 1.08;
const LIFT_MS = 140;
const TOUCH_SIZE = 44;

export class DecorController {
  private my: MyRoomState;
  private prev: MyRoomState | null = null;
  private model!: RoomModel;
  private roomState!: RoomState;
  private room!: RoomView;
  private readonly camera: Camera;
  private readonly held: HeldView;
  private readonly gestures = new Gestures<Target>((t) => t.kind === 'item' || t.kind === 'furniture' || t.kind === 'container' || t.kind === 'tile' || t.kind === 'drawer');
  private drag: Drag | null = null;
  private scroll: { start: number; at: number; axis: 'x' | 'y' } | null = null;
  private frame = 0;
  private zoomed = false;
  private readonly cleanups: (() => void)[] = [];

  constructor(
    private readonly els: DecorEls,
    initial: MyRoomState,
    private readonly reduced: boolean,
    private readonly hooks: DecorHooks,
  ) {
    this.my = initial;
    this.rebuild();
    this.camera = new Camera(this.room.el, this.model.size[0], this.model.size[1], {
      maxZoom: 3,
      reducedMotion: reduced,
      margin: 6,
      fit: this.model.view,
    });
    this.camera.onChange(() => {
      const zoomed = this.camera.zoom > 1.02;
      if (zoomed !== this.zoomed) {
        this.zoomed = zoomed;
        this.emitInfo();
      }
    });
    this.held = new HeldView(els.overlay);
    this.listen();
    this.resize();
    this.emitInfo();
  }

  // ─── The room picture ────────────────────────────────────────────────────

  private rebuild(extra?: { uid: string; ref: string }): void {
    const withExtra = extra
      ? { ...this.my, things: [...this.my.things, { uid: extra.uid, ref: extra.ref, surface: '-', x: 0, y: 0, flip: false }] }
      : this.my;
    this.model = myRoomModel(withExtra);
    this.roomState = myRoomRoomState(this.my);
    if (extra) return; // Only the model changes while a new thing is dragged in.
    const old = this.room;
    this.room = new RoomView(this.model);
    this.room.sync(this.roomState);
    if (old) old.el.replaceWith(this.room.el);
    else this.els.stage.append(this.room.el);
    this.camera?.setLayer(this.room.el);
  }

  private commit(next: MyRoomState, undoable = true): void {
    if (undoable) this.prev = this.my;
    this.my = next;
    this.rebuild();
    this.hooks.onState(next);
    this.emitInfo();
  }

  private emitInfo(): void {
    this.hooks.onInfo({ canUndo: this.prev !== null, zoomed: this.zoomed, full: this.my.things.length >= MY_ROOM_LIMITS.things });
  }

  // ─── Fingers ─────────────────────────────────────────────────────────────

  private listen(): void {
    const { area, stage } = this.els;
    const kindOf = (e: PointerEvent): PointerKind => (e.pointerType === 'mouse' ? 'mouse' : e.pointerType === 'pen' ? 'pen' : 'touch');
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (e.target instanceof Element && e.target.closest('button')) return;
      wake();
      try {
        area.setPointerCapture(e.pointerId);
      } catch {
        // Already gone.
      }
      this.handle(this.gestures.down(e.pointerId, e.clientX, e.clientY, e.timeStamp, kindOf(e), this.targetAt(e)));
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
    const drawerWheel = (e: WheelEvent) => {
      // A mouse wheel scrolls the drawer sideways when it lays out in a row.
      const list = this.els.drawer;
      if (list.scrollWidth > list.clientWidth) {
        list.scrollLeft += e.deltaY + e.deltaX;
        e.preventDefault();
      }
    };
    area.addEventListener('pointerdown', down);
    area.addEventListener('pointermove', move);
    area.addEventListener('pointerup', up);
    area.addEventListener('pointercancel', cancel);
    stage.addEventListener('wheel', wheel, { passive: false });
    this.els.drawer.addEventListener('wheel', drawerWheel, { passive: false });
    const unblock = blockTouchDefaults(area);
    const observer = new ResizeObserver(() => this.resize());
    observer.observe(stage);
    this.cleanups.push(() => {
      area.removeEventListener('pointerdown', down);
      area.removeEventListener('pointermove', move);
      area.removeEventListener('pointerup', up);
      area.removeEventListener('pointercancel', cancel);
      stage.removeEventListener('wheel', wheel);
      this.els.drawer.removeEventListener('wheel', drawerWheel);
      unblock();
      observer.disconnect();
    });
  }

  private targetAt(e: PointerEvent): Target {
    const el = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-tile]') : null;
    if (el && this.els.drawer.contains(el)) {
      return { kind: 'tile', type: el.dataset.tile as 'thing' | 'piece' | 'wallpaper' | 'floor', ref: el.dataset.ref!, el };
    }
    if (e.target instanceof Element && this.els.drawer.contains(e.target)) return { kind: 'drawer' };
    const r = this.els.stage.getBoundingClientRect();
    const p = this.camera.toScene(e.clientX - r.left, e.clientY - r.top);
    const hit = pickAt(this.model, this.roomState, p.x, p.y, TOUCH_SIZE / this.camera.scale);
    if (hit.kind === 'item') return { kind: 'item', id: hit.id };
    if (hit.kind === 'furniture') return { kind: 'furniture', id: hit.id };
    if (hit.kind === 'container') return { kind: 'container', key: hit.key, owner: hit.owner };
    return { kind: 'room' };
  }

  private handle(events: GestureEvent<Target>[]): void {
    for (const e of events) {
      switch (e.type) {
        case 'tap':
          this.tap(e.target);
          break;
        case 'drag-start':
          this.startDrag(e.target, e.x0, e.y0, e.x, e.y, e.kind);
          break;
        case 'drag-move':
          if (this.scroll) this.scrollTo(e.x, e.y);
          else if (this.drag) {
            this.drag.px = e.x;
            this.drag.py = e.y;
            this.requestFrame();
          }
          break;
        case 'drop':
          if (this.scroll) this.scroll = null;
          else if (this.drag) {
            this.drag.px = e.x;
            this.drag.py = e.y;
            this.updateDrag(performance.now());
            this.endDrag(true);
          }
          break;
        case 'drag-cancel':
          this.scroll = null;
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
      case 'item': {
        const next = applyAction(this.model, this.roomState, { type: 'flip', item: target.id });
        if (next) {
          this.commit(withRoomState(this.my, next));
          sfx.flip();
        }
        break;
      }
      case 'furniture':
        this.flipPiece(target.id);
        break;
      case 'container': {
        const open = !this.my.open.includes(target.key);
        const next = applyAction(this.model, this.roomState, { type: 'toggle', container: target.key });
        if (next) {
          this.commit(withRoomState(this.my, next), false);
          sfx.container(open);
        }
        break;
      }
      case 'tile':
        this.tapTile(target);
        break;
      default:
        break;
    }
  }

  private flipPiece(uid: string): void {
    const piece = this.my.furniture.find((f) => f.uid === uid);
    const def = piece ? furnitureById(piece.piece) : undefined;
    const box = def ? artBox(def.art) : undefined;
    if (!piece || !def || !box) return;
    if (!pieceFits(this.model, this.roomState, def, box, uid, piece.x, piece.y, !piece.flip)) {
      sfx.back();
      return;
    }
    this.commit(movePiece(this.my, uid, piece.x, piece.y, !piece.flip));
    sfx.flip();
  }

  /** A tap on a tile: wallpapers and floors apply; things and pieces go somewhere free near the middle. */
  private tapTile(t: Extract<Target, { kind: 'tile' }>): void {
    if (t.type === 'wallpaper' || t.type === 'floor') {
      if (t.type === 'wallpaper' && wallpaperById(t.ref) && this.my.wallpaper !== t.ref) this.commit({ ...this.my, wallpaper: t.ref });
      if (t.type === 'floor' && floorById(t.ref) && this.my.floor !== t.ref) this.commit({ ...this.my, floor: t.ref });
      sfx.tick();
      return;
    }
    const [vx, vy, vw, vh] = this.model.view;
    const cx = vx + vw / 2;
    const cy = vy + vh * 0.62;
    if (t.type === 'thing') {
      if (this.my.things.length >= MY_ROOM_LIMITS.things) return this.refuse(t.el);
      const uid = `t${this.my.next}`;
      this.rebuild({ uid, ref: t.ref });
      const at = resolveDrop(this.model, this.roomState.placed, uid, cx, cy, new Set(this.my.open));
      if (!at) {
        this.rebuild();
        return this.refuse(t.el);
      }
      this.commit(addThing(this.my, uid, t.ref, at));
      this.room.settle(uid, this.reduced);
      const def = thingByRef(t.ref);
      if (def) sfx.place(def.material, Math.max(def.w ?? 60, 60));
      return;
    }
    if (this.my.furniture.length >= MY_ROOM_LIMITS.furniture) return this.refuse(t.el);
    const def = furnitureById(t.ref);
    const box = def ? artBox(def.art) : undefined;
    if (!def || !box) return;
    const at = resolvePieceDrop(this.model, this.roomState, def, box, null, cx, def.mount === 'floor' ? 1000 - box[3] / 2 : cy - 100, false);
    if (!at) return this.refuse(t.el);
    this.commit(addPiece(this.my, def.id, at.x, at.y));
    sfx.place('wood', 200);
  }

  private refuse(el: HTMLElement): void {
    sfx.back();
    if (this.reduced) return;
    el.classList.remove('wiggle');
    void el.offsetWidth;
    el.classList.add('wiggle');
  }

  // ─── Dragging ────────────────────────────────────────────────────────────

  private startDrag(target: Target, x0: number, y0: number, x: number, y: number, kind: PointerKind): void {
    const horizontal = this.els.drawer.scrollWidth > this.els.drawer.clientWidth + 1;
    if (target.kind === 'drawer') {
      this.scroll = { start: horizontal ? x0 : y0, at: horizontal ? this.els.drawer.scrollLeft : this.els.drawer.scrollTop, axis: horizontal ? 'x' : 'y' };
      this.scrollTo(x, y);
      return;
    }
    if (target.kind === 'tile') {
      // Moving along the drawer scrolls it; moving towards the room takes the tile.
      const along = horizontal ? Math.abs(x - x0) > Math.abs(y - y0) * 1.2 : Math.abs(y - y0) > Math.abs(x - x0) * 1.2;
      if (along || target.type === 'wallpaper' || target.type === 'floor') {
        this.scroll = { start: horizontal ? x0 : y0, at: horizontal ? this.els.drawer.scrollLeft : this.els.drawer.scrollTop, axis: horizontal ? 'x' : 'y' };
        this.scrollTo(x, y);
        return;
      }
      this.startTileDrag(target, x0, y0, x, y, kind);
      return;
    }
    if (target.kind === 'item') this.startThingDrag(target.id, x0, y0, x, y, kind);
    if (target.kind === 'furniture') this.startPieceDrag(target.id, x0, y0, x, y, kind);
    if (target.kind === 'container') this.startPieceDrag(target.owner, x0, y0, x, y, kind);
  }

  private scrollTo(x: number, y: number): void {
    if (!this.scroll) return;
    const list = this.els.drawer;
    if (this.scroll.axis === 'x') list.scrollLeft = this.scroll.at - (x - this.scroll.start);
    else list.scrollTop = this.scroll.at - (y - this.scroll.start);
  }

  private beginDrag(d: Omit<Drag, 'grab' | 'lift' | 'started' | 'thingAt' | 'pieceAt' | 'overDrawer'>, x0: number, y0: number, kind: PointerKind): Drag {
    const grab = { x: d.back.cx - x0, y: d.back.cy - y0 };
    const k = d.size.w / Math.max(1, d.startSize.w);
    const lift =
      kind === 'touch'
        ? { x: 0, y: -(d.size.h / 2 + LIFT_GAP) }
        : { x: clamp(grab.x * k, -d.size.w / 2, d.size.w / 2), y: clamp(grab.y * k, -d.size.h / 2, d.size.h / 2) };
    const drag: Drag = { ...d, grab, lift, started: performance.now(), thingAt: null, pieceAt: null, overDrawer: false };
    this.drag = drag;
    sfx.lift();
    this.requestFrame();
    return drag;
  }

  private screenRect(r: [number, number, number, number]): { cx: number; cy: number; w: number; h: number } {
    const stage = this.els.stage.getBoundingClientRect();
    const tl = this.camera.toView(r[0], r[1]);
    const s = this.camera.scale;
    return { cx: stage.left + tl.x + (r[2] * s) / 2, cy: stage.top + tl.y + (r[3] * s) / 2, w: r[2] * s, h: r[3] * s };
  }

  private startThingDrag(uid: string, x0: number, y0: number, x: number, y: number, kind: PointerKind): void {
    const item = this.model.itemById.get(uid);
    const p = this.roomState.placed[uid];
    const r = item && p ? placedRect(this.model, item, p) : null;
    const thing = this.my.things.find((t) => t.uid === uid);
    if (!item || !p || !r || !thing) return;
    const back = this.screenRect(r);
    const s = this.camera.scale * LIFT_SCALE;
    this.held.show(item, p.flip, back.cx, back.cy, back.w, back.h);
    this.room.setHidden(uid, this.roomState);
    this.beginDrag({ kind: 'thing', uid, isNew: false, ref: thing.ref, px: x, py: y, startSize: { w: back.w, h: back.h }, size: { w: item.w * s, h: item.h * s }, flip: p.flip, back }, x0, y0, kind);
  }

  private startPieceDrag(uid: string, x0: number, y0: number, x: number, y: number, kind: PointerKind): void {
    const piece = this.my.furniture.find((f) => f.uid === uid);
    if (!piece) return;
    const { svg, view } = composeRoom(this.model, this.roomState, { only: uid });
    const back = this.screenRect(view);
    const s = this.camera.scale * LIFT_SCALE;
    this.held.showHtml(svg.replace('<svg ', '<svg width="100%" height="100%" preserveAspectRatio="none" '), back.cx, back.cy, back.w, back.h);
    this.room.setPieceHidden(uid, this.roomState);
    this.beginDrag({ kind: 'piece', uid, isNew: false, ref: piece.piece, px: x, py: y, startSize: { w: back.w, h: back.h }, size: { w: view[2] * s, h: view[3] * s }, flip: piece.flip, back }, x0, y0, kind);
  }

  private startTileDrag(t: Extract<Target, { kind: 'tile' }>, x0: number, y0: number, x: number, y: number, kind: PointerKind): void {
    const tile = t.el.getBoundingClientRect();
    const back = { cx: tile.left + tile.width / 2, cy: tile.top + tile.height / 2, w: tile.width * 0.8, h: tile.height * 0.8 };
    const s = this.camera.scale * LIFT_SCALE;
    if (t.type === 'thing') {
      if (this.my.things.length >= MY_ROOM_LIMITS.things) return this.refuse(t.el);
      const uid = `t${this.my.next}`;
      this.rebuild({ uid, ref: t.ref });
      const item = this.model.itemById.get(uid);
      if (!item) return this.rebuild();
      const ratio = Math.min(back.w / item.w, back.h / item.h);
      const start = { w: item.w * ratio, h: item.h * ratio };
      this.held.show(item, false, back.cx, back.cy, start.w, start.h);
      this.beginDrag({ kind: 'thing', uid, isNew: true, ref: t.ref, px: x, py: y, startSize: start, size: { w: item.w * s, h: item.h * s }, flip: false, back: { ...back, ...start } }, x0, y0, kind);
      return;
    }
    if (this.my.furniture.length >= MY_ROOM_LIMITS.furniture) return this.refuse(t.el);
    const def = furnitureById(t.ref);
    const box = def ? artBox(def.art) : undefined;
    if (!def || !box) return;
    const ratio = Math.min(back.w / box[2], back.h / box[3]);
    const start = { w: box[2] * ratio, h: box[3] * ratio };
    this.held.showHtml(pictureSvg(def.art), back.cx, back.cy, start.w, start.h);
    this.beginDrag({ kind: 'piece', uid: `f${this.my.next}`, isNew: true, ref: def.id, px: x, py: y, startSize: start, size: { w: box[2] * s, h: box[3] * s }, flip: false, back: { ...back, ...start } }, x0, y0, kind);
  }

  private requestFrame(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame((now) => {
      this.frame = 0;
      if (this.updateDrag(now)) this.requestFrame();
    });
  }

  private updateDrag(now: number): boolean {
    const d = this.drag;
    if (!d) return false;
    const t = this.reduced ? 1 : clamp((now - d.started) / LIFT_MS, 0, 1);
    const e = 1 - (1 - t) ** 3;
    this.held.resize(d.startSize.w + (d.size.w - d.startSize.w) * e, d.startSize.h + (d.size.h - d.startSize.h) * e);
    const ox = d.grab.x + (d.lift.x - d.grab.x) * e;
    const oy = d.grab.y + (d.lift.y - d.grab.y) * e;
    this.held.moveTo(d.px + ox, d.py + oy);

    // Over the drawer: let go here to put it away.
    const drawer = this.els.drawer.getBoundingClientRect();
    d.overDrawer = d.px >= drawer.left && d.px <= drawer.right && d.py >= drawer.top && d.py <= drawer.bottom;
    this.els.drawer.classList.toggle('drop-away', d.overDrawer && !d.isNew);
    const stage = this.els.stage.getBoundingClientRect();
    const centre = this.camera.toScene(d.px + ox - stage.left, d.py + oy - stage.top);
    if (d.overDrawer) {
      d.thingAt = null;
      d.pieceAt = null;
      this.room.showGhost(null, null);
      this.room.showPieceGhost(null, null, false);
      return t < 1;
    }
    if (d.kind === 'thing') {
      d.thingAt = resolveDrop(this.model, this.roomState.placed, d.uid, centre.x, centre.y, new Set(this.my.open), d.flip);
      this.room.showGhost(this.model.itemById.get(d.uid) ?? null, d.thingAt);
    } else {
      const def = furnitureById(d.ref);
      const box = def ? artBox(def.art) : undefined;
      if (def && box) {
        // The piece's own picture sits somewhere inside the composed picture: find its centre.
        const offset = this.pieceOffset(d, box);
        d.pieceAt = resolvePieceDrop(this.model, this.roomState, def, box, d.isNew ? null : d.uid, centre.x + offset.x, centre.y + offset.y, d.flip);
        this.room.showPieceGhost(def.art, d.pieceAt ? pieceRects(def, box, d.pieceAt.x, d.pieceAt.y, d.flip).rect : null, d.flip);
      }
    }
    return t < 1;
  }

  /** From the centre of what is drawn under the finger to the centre of the piece's own picture (room units). */
  private pieceOffset(d: Drag, box: [number, number, number, number]): { x: number; y: number } {
    if (d.isNew) return { x: 0, y: 0 };
    const piece = this.my.furniture.find((f) => f.uid === d.uid);
    const def = piece ? furnitureById(piece.piece) : undefined;
    if (!piece || !def) return { x: 0, y: 0 };
    const { view } = composeRoom(this.model, this.roomState, { only: d.uid });
    const own = pieceRects(def, box, piece.x, piece.y, piece.flip).rect;
    return { x: own[0] + own[2] / 2 - (view[0] + view[2] / 2), y: own[1] + own[3] / 2 - (view[1] + view[3] / 2) };
  }

  private endDrag(drop: boolean): void {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.els.drawer.classList.remove('drop-away');
    this.room.showGhost(null, null);
    this.room.showPieceGhost(null, null, false);
    const ms = this.reduced ? 0 : 130;

    // Dropped on the drawer: put away.
    if (drop && d.overDrawer && !d.isNew) {
      this.held.hide();
      this.commit(d.kind === 'thing' ? removeThing(this.my, d.uid) : removePiece(this.my, d.uid));
      sfx.fold();
      return;
    }
    if (drop && d.kind === 'thing' && d.thingAt) {
      const at = d.thingAt;
      const next = d.isNew
        ? addThing(this.my, d.uid, d.ref, at)
        : (() => {
            const moved = applyAction(this.model, this.roomState, { type: 'place', item: d.uid, at });
            return moved ? withRoomState(this.my, moved) : null;
          })();
      if (next) {
        this.held.hide();
        this.commit(next);
        this.room.settle(d.uid, this.reduced);
        const def = thingByRef(d.ref);
        const item = this.model.itemById.get(d.uid);
        if (def && item) sfx.place(def.material, Math.max(item.w, item.h));
        return;
      }
    }
    if (drop && d.kind === 'piece' && d.pieceAt) {
      this.held.hide();
      this.commit(d.isNew ? addPiece(this.my, d.ref, d.pieceAt.x, d.pieceAt.y, d.flip) : movePiece(this.my, d.uid, d.pieceAt.x, d.pieceAt.y, d.flip));
      sfx.place('wood', 220);
      return;
    }
    // Back where it came from.
    if (drop) sfx.back();
    void this.held.flyTo(d.back.cx, d.back.cy, d.back.w, d.back.h, ms * 1.6).then(() => {
      if (d.isNew) this.rebuild();
      else {
        this.room.setHidden(null, this.roomState);
        this.room.setPieceHidden(null, this.roomState);
      }
    });
  }

  private resize(): void {
    const r = this.els.stage.getBoundingClientRect();
    this.camera.setView(r.width, r.height);
  }

  // ─── Buttons ─────────────────────────────────────────────────────────────

  undo(): void {
    if (!this.prev || this.drag) return;
    const prev = this.prev;
    this.prev = null;
    this.my = prev;
    this.rebuild();
    this.hooks.onState(prev);
    this.emitInfo();
    sfx.undo();
  }

  fit(): void {
    this.camera.fit();
  }

  /** The room as a standalone picture, for photo mode. */
  photo(): { svg: string; view: [number, number, number, number] } {
    return composeRoom(this.model, this.roomState, { scenery: true, view: this.model.view });
  }

  get state(): MyRoomState {
    return this.my;
  }

  destroy(): void {
    this.cleanups.forEach((fn) => fn());
    if (this.frame) cancelAnimationFrame(this.frame);
    this.gestures.reset();
    this.camera.destroy();
    this.room.destroy();
    this.held.el.remove();
  }
}
