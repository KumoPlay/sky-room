import { describe, expect, it } from 'vitest';
import { Gestures, type GestureEvent } from './gestures';

type Target = 'item' | 'floor';
const make = () => new Gestures<Target>((t) => t === 'item');
const types = (events: GestureEvent<Target>[]) => events.map((e) => e.type);

describe('gestures', () => {
  it('taps when a finger lifts without moving', () => {
    const g = make();
    expect(g.down(1, 100, 100, 0, 'touch', 'item')).toEqual([]);
    expect(g.move(1, 104, 103, 50)).toEqual([]);
    expect(g.up(1, 104, 103, 120)).toEqual([{ type: 'tap', target: 'item', x: 104, y: 103, kind: 'touch' }]);
    expect(g.busy).toBe(false);
  });

  it('does not tap after a long press', () => {
    const g = make();
    g.down(1, 100, 100, 0, 'touch', 'item');
    expect(g.up(1, 100, 100, 2000)).toEqual([]);
  });

  it('starts a drag only once the finger has moved, and drops where it lifts', () => {
    const g = make();
    g.down(1, 100, 100, 0, 'touch', 'item');
    const start = g.move(1, 112, 100, 30);
    expect(start).toEqual([{ type: 'drag-start', target: 'item', x0: 100, y0: 100, x: 112, y: 100, kind: 'touch' }]);
    expect(g.dragging).toBe(true);
    expect(g.move(1, 150, 140, 60)).toEqual([{ type: 'drag-move', x: 150, y: 140 }]);
    expect(g.up(1, 150, 140, 90)).toEqual([{ type: 'drop', x: 150, y: 140 }]);
  });

  it('turns a second finger before the drag into a pinch: nothing is dragged or tapped', () => {
    const g = make();
    g.down(1, 100, 100, 0, 'touch', 'item');
    expect(types(g.down(2, 200, 100, 40, 'touch', 'floor'))).toEqual(['view-start']);
    const moved = [...g.move(1, 80, 100, 60), ...g.move(2, 240, 100, 70)];
    expect(types(moved)).toEqual(['pinch', 'pinch']);
    expect(moved.every((e) => e.type !== 'drag-start')).toBe(true);
    expect(types(g.up(2, 240, 100, 90))).toEqual(['view-end']);
    // The first finger is still down: lifting or moving it does nothing.
    expect(g.move(1, 300, 300, 100)).toEqual([]);
    expect(g.up(1, 300, 300, 110)).toEqual([]);
    expect(g.busy).toBe(false);
  });

  it('ignores other fingers once a drag has started', () => {
    const g = make();
    g.down(1, 100, 100, 0, 'touch', 'item');
    g.move(1, 120, 100, 20);
    expect(g.down(2, 300, 300, 40, 'touch', 'floor')).toEqual([]);
    expect(g.move(2, 340, 300, 50)).toEqual([]);
    expect(g.up(2, 340, 300, 60)).toEqual([]);
    expect(g.dragging).toBe(true);
    expect(types(g.up(1, 130, 100, 80))).toEqual(['drop']);
  });

  it('pans when a press on empty space moves, and glides after a quick pan', () => {
    const g = make();
    g.down(1, 100, 100, 0, 'touch', 'floor');
    expect(types(g.move(1, 120, 100, 16))).toEqual(['view-start', 'pan']);
    expect(g.move(1, 140, 100, 32)).toEqual([{ type: 'pan', dx: 20, dy: 0 }]);
    const end = g.up(1, 160, 100, 48);
    expect(end[0]?.type).toBe('view-end');
    expect(end[0]?.type === 'view-end' && end[0].vx).toBeGreaterThan(0.5);
  });

  it('puts a dragged thing back when the browser cancels the finger', () => {
    const g = make();
    g.down(1, 100, 100, 0, 'touch', 'item');
    g.move(1, 130, 100, 20);
    expect(types(g.cancel(1))).toEqual(['drag-cancel']);
    expect(g.busy).toBe(false);
  });

  it('never pinches with a mouse, and uses a smaller slop for it', () => {
    const g = make();
    g.down(1, 100, 100, 0, 'mouse', 'item');
    expect(types(g.move(1, 105, 100, 10))).toEqual(['drag-start']);
    expect(g.down(2, 300, 300, 20, 'touch', 'floor')).toEqual([]);
  });
});
