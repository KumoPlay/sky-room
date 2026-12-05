/**
 * Fingers and the mouse → taps, drags, pans and pinches. Plain logic with no
 * browser parts, so the rules are tested directly (gestures.test.ts).
 *
 * The rules that keep zooming from ever moving a thing by mistake:
 *  - A press only becomes a drag once the finger has moved a few pixels.
 *  - If a second finger lands before that, it is a pinch: nothing is dragged
 *    and nothing is tapped.
 *  - Once a drag has started, other fingers are ignored until it ends.
 *  - After a pinch, nothing new starts until every finger is up.
 *
 * A press on something that cannot be dragged (empty floor, a box) pans the
 * view when it moves, and taps when it does not.
 */
export interface GestureOptions {
  /** How far a finger may wander and still tap, in pixels. Further = drag or pan. */
  touchSlop: number;
  mouseSlop: number;
  /** Longest press that still counts as a tap. */
  tapMaxMs: number;
}

export const defaultGestureOptions: GestureOptions = {
  touchSlop: 8,
  mouseSlop: 4,
  tapMaxMs: 600,
};

export type PointerKind = 'touch' | 'mouse' | 'pen';

export type GestureEvent<T> =
  | { type: 'tap'; target: T; x: number; y: number; kind: PointerKind }
  /** A drag begins at the press point (x0, y0); the finger is now at (x, y). */
  | { type: 'drag-start'; target: T; x0: number; y0: number; x: number; y: number; kind: PointerKind }
  | { type: 'drag-move'; x: number; y: number }
  | { type: 'drop'; x: number; y: number }
  /** The drag was interrupted (the browser took the finger away): put the thing back. */
  | { type: 'drag-cancel' }
  | { type: 'view-start' }
  | { type: 'pan'; dx: number; dy: number }
  /** Zoom by `scale` around (x, y) and move by (dx, dy). */
  | { type: 'pinch'; x: number; y: number; scale: number; dx: number; dy: number }
  /** A pan or pinch is over. Speed in pixels per millisecond, for a gentle glide. */
  | { type: 'view-end'; vx: number; vy: number };

interface Finger {
  x: number;
  y: number;
}

type Mode = 'idle' | 'press' | 'drag' | 'pan' | 'pinch' | 'done';

const SPEED_WINDOW_MS = 100;

export class Gestures<T> {
  private mode: Mode = 'idle';
  private readonly fingers = new Map<number, Finger>();
  /** The finger that pressed, drags or pans. */
  private main = -1;
  private target: T | null = null;
  private kind: PointerKind = 'touch';
  private x0 = 0;
  private y0 = 0;
  private t0 = 0;
  private pinchIds: [number, number] = [-1, -1];
  private samples: { x: number; y: number; t: number }[] = [];

  constructor(
    private readonly canDrag: (target: T) => boolean,
    private readonly options: GestureOptions = defaultGestureOptions,
  ) {}

  get dragging(): boolean {
    return this.mode === 'drag';
  }

  get busy(): boolean {
    return this.mode !== 'idle';
  }

  down(id: number, x: number, y: number, t: number, kind: PointerKind, target: T): GestureEvent<T>[] {
    this.fingers.set(id, { x, y });
    switch (this.mode) {
      case 'idle':
        this.mode = 'press';
        this.main = id;
        this.target = target;
        this.kind = kind;
        this.x0 = x;
        this.y0 = y;
        this.t0 = t;
        this.samples = [{ x, y, t }];
        return [];
      case 'press':
      case 'pan':
        // A second finger: zoom. The press is forgotten (no tap, no drag).
        if (this.kind === 'mouse' || kind === 'mouse') return [];
        this.startPinch(this.main, id);
        return this.pinchIds[0] >= 0 ? [{ type: 'view-start' }] : [];
      default:
        // Dragging, pinching or winding down: extra fingers are ignored.
        return [];
    }
  }

  move(id: number, x: number, y: number, t: number): GestureEvent<T>[] {
    const finger = this.fingers.get(id);
    if (!finger) return [];
    const prev = { x: finger.x, y: finger.y };
    finger.x = x;
    finger.y = y;
    switch (this.mode) {
      case 'press': {
        if (id !== this.main) return [];
        const slop = this.kind === 'mouse' ? this.options.mouseSlop : this.options.touchSlop;
        if (Math.hypot(x - this.x0, y - this.y0) <= slop) return [];
        if (this.target !== null && this.canDrag(this.target)) {
          this.mode = 'drag';
          return [{ type: 'drag-start', target: this.target, x0: this.x0, y0: this.y0, x, y, kind: this.kind }];
        }
        this.mode = 'pan';
        this.samples = [{ x, y, t }];
        return [{ type: 'view-start' }, { type: 'pan', dx: x - this.x0, dy: y - this.y0 }];
      }
      case 'drag':
        return id === this.main ? [{ type: 'drag-move', x, y }] : [];
      case 'pan':
        if (id !== this.main) return [];
        this.sample(x, y, t);
        return [{ type: 'pan', dx: x - prev.x, dy: y - prev.y }];
      case 'pinch': {
        const [a, b] = this.pinchIds;
        if (id !== a && id !== b) return [];
        const other = this.fingers.get(id === a ? b : a);
        if (!other) return [];
        const before = Math.hypot(prev.x - other.x, prev.y - other.y);
        const after = Math.hypot(x - other.x, y - other.y);
        return [
          {
            type: 'pinch',
            x: (x + other.x) / 2,
            y: (y + other.y) / 2,
            scale: before > 4 ? after / before : 1,
            dx: (x - prev.x) / 2,
            dy: (y - prev.y) / 2,
          },
        ];
      }
      default:
        return [];
    }
  }

  up(id: number, x: number, y: number, t: number): GestureEvent<T>[] {
    if (!this.fingers.has(id)) return [];
    this.fingers.delete(id);
    const events: GestureEvent<T>[] = [];
    switch (this.mode) {
      case 'press':
        if (id === this.main) {
          if (t - this.t0 <= this.options.tapMaxMs && this.target !== null) {
            events.push({ type: 'tap', target: this.target, x, y, kind: this.kind });
          }
          this.finish();
        }
        break;
      case 'drag':
        if (id === this.main) {
          events.push({ type: 'drop', x, y });
          this.finish();
        }
        break;
      case 'pan':
        if (id === this.main) {
          this.sample(x, y, t);
          events.push({ type: 'view-end', ...this.speed(t) });
          this.finish();
        }
        break;
      case 'pinch':
        if (id === this.pinchIds[0] || id === this.pinchIds[1]) {
          events.push({ type: 'view-end', vx: 0, vy: 0 });
          this.finish();
        }
        break;
      default:
        break;
    }
    if (this.mode === 'done' && this.fingers.size === 0) this.mode = 'idle';
    return events;
  }

  /** The browser took a finger away (a system gesture, a phone call). */
  cancel(id: number): GestureEvent<T>[] {
    if (!this.fingers.has(id)) return [];
    this.fingers.delete(id);
    const events: GestureEvent<T>[] = [];
    if (this.mode === 'drag' && id === this.main) {
      events.push({ type: 'drag-cancel' });
      this.finish();
    } else if ((this.mode === 'pan' && id === this.main) || (this.mode === 'pinch' && this.pinchIds.includes(id))) {
      events.push({ type: 'view-end', vx: 0, vy: 0 });
      this.finish();
    } else if (this.mode === 'press' && id === this.main) {
      this.finish();
    }
    if (this.mode === 'done' && this.fingers.size === 0) this.mode = 'idle';
    return events;
  }

  /** Forget everything (leaving the room mid-gesture). */
  reset(): void {
    this.fingers.clear();
    this.mode = 'idle';
    this.target = null;
  }

  private startPinch(a: number, b: number): void {
    if (!this.fingers.has(a) || !this.fingers.has(b)) {
      this.mode = 'done';
      return;
    }
    this.mode = 'pinch';
    this.pinchIds = [a, b];
    this.target = null;
  }

  private finish(): void {
    this.target = null;
    this.main = -1;
    this.pinchIds = [-1, -1];
    this.mode = this.fingers.size > 0 ? 'done' : 'idle';
  }

  private sample(x: number, y: number, t: number): void {
    this.samples.push({ x, y, t });
    while (this.samples.length > 2 && t - this.samples[0]!.t > SPEED_WINDOW_MS) this.samples.shift();
  }

  private speed(t: number): { vx: number; vy: number } {
    const first = this.samples[0];
    const last = this.samples[this.samples.length - 1];
    if (!first || !last || last === first) return { vx: 0, vy: 0 };
    // A finger that rested before lifting does not glide.
    if (t - last.t > 60) return { vx: 0, vy: 0 };
    const dt = Math.max(1, last.t - first.t);
    return { vx: (last.x - first.x) / dt, vy: (last.y - first.y) / dt };
  }
}
