import type { Point, Rect } from '../content/format';

export type { Point, Rect };

export const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** True when two rectangles overlap by more than a hair (touching edges do not count). */
export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
}

/** `outer` holds `inner` completely, give or take `slack` units. */
export function rectContains(outer: Rect, inner: Rect, slack = 0): boolean {
  return (
    inner[0] >= outer[0] - slack &&
    inner[1] >= outer[1] - slack &&
    inner[0] + inner[2] <= outer[0] + outer[2] + slack &&
    inner[1] + inner[3] <= outer[1] + outer[3] + slack
  );
}

export function pointInRect(x: number, y: number, r: Rect, margin = 0): boolean {
  return x >= r[0] - margin && x <= r[0] + r[2] + margin && y >= r[1] - margin && y <= r[1] + r[3] + margin;
}

/** A rectangle made smaller on every side (or bigger, with a negative amount). */
export function shrinkRect(r: Rect, dx: number, dy: number = dx): Rect {
  return [r[0] + dx, r[1] + dy, Math.max(0, r[2] - dx * 2), Math.max(0, r[3] - dy * 2)];
}

/** How far a point is from a rectangle (0 inside). */
export function distanceToRect(x: number, y: number, r: Rect): number {
  const dx = Math.max(r[0] - x, 0, x - (r[0] + r[2]));
  const dy = Math.max(r[1] - y, 0, y - (r[1] + r[3]));
  return Math.hypot(dx, dy);
}

/** Length of the overlap of two ranges on a line (0 when apart). */
export function overlapLength(a0: number, a1: number, b0: number, b1: number): number {
  return Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
}

export const round1 = (value: number): number => Math.round(value * 10) / 10;
