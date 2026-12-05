/**
 * Every picture in the game lives in this folder, one SVG file per picture.
 * To swap in better art, replace a file and keep its name; nothing else needs
 * to change.
 *
 *   shells/<id>/back.svg          a room: walls, floor, window, door (viewBox = the shell's size).
 *                                 Fill the wall with var(--wallpaper, …) and the floor with
 *                                 var(--flooring, …) so wallpapers and floors can change.
 *   shells/<id>/front.svg         the cut-away frame, roof and cloud island, drawn in front of everything
 *   furniture/<id>.svg            a piece, drawn in room units with 0,0 where it stands (bottom-centre).
 *                                 Containers add <id>-open.svg and maybe <id>-front.svg, same origin.
 *   items/<room>/<id>.svg         a resident's thing, drawn at its real size in room units. Standing
 *                                 things touch the bottom of their viewBox; hanging things hang from
 *                                 the top-centre of it.
 *   wallpapers/<id>.svg           one tile of a wallpaper pattern (viewBox = tile size in room units)
 *   floors/<id>.svg               one tile of a floor pattern
 *   boxes/<look>-closed.svg, <look>-open-back.svg, <look>-open-front.svg   moving boxes
 *   stickers/<id>.svg             little pictures on boxes (viewBox 0 0 40 40)
 *   kumo/<pose>.svg               Kumo (viewBox 0 0 100 100)
 *   ui/<name>.svg                 buttons (viewBox 0 0 64 64)
 *   app/<name>.svg                the KumoPlay mark
 *
 * Keep pictures flat so they stay smooth on phones: no gradients, no filters
 * (blur, drop shadows) and no ids.
 */
import type { ArtBox } from '../core/model';

/** Small pictures needed everywhere, part of the first download. */
const eager = import.meta.glob<string>(['./ui/*.svg', './kumo/*.svg', './boxes/*.svg', './stickers/*.svg', './app/*.svg', './residents/*/face.svg'], {
  eager: true,
  query: '?raw',
  import: 'default',
});
/** Room pictures load only when their room opens. */
const lazy = import.meta.glob<string>(
  ['./**/*.svg', '!./ui/*.svg', '!./kumo/*.svg', '!./boxes/*.svg', '!./stickers/*.svg', '!./app/*.svg', '!./residents/*/face.svg'],
  { query: '?raw', import: 'default' },
);

const loaded = new Map<string, string>();

const pathOf = (name: string): string => `./${name}.svg`;

/** True when a picture with this name exists, e.g. hasArt('items/rainy-attic/frog-plush'). */
export function hasArt(name: string): boolean {
  const path = pathOf(name);
  return path in eager || path in lazy;
}

/** Every picture name (for the editor and the content checks). */
export function allArtNames(): string[] {
  return [...Object.keys(eager), ...Object.keys(lazy)].map((path) => path.slice(2, -4)).sort();
}

/** The SVG text of a picture that is part of the first download or already loaded. */
export function art(name: string): string | undefined {
  return eager[pathOf(name)] ?? loaded.get(name);
}

/** Loads pictures (the ones not yet loaded) so art() can return them. Unknown names are skipped. */
export async function loadArt(names: Iterable<string>): Promise<void> {
  const jobs: Promise<void>[] = [];
  for (const name of new Set(names)) {
    if (art(name) !== undefined) continue;
    const load = lazy[pathOf(name)];
    if (load) jobs.push(load().then((svg) => void loaded.set(name, svg)));
  }
  await Promise.all(jobs);
}

/** The viewBox and inside of an SVG file. */
export function svgParts(svg: string): { viewBox: string; inner: string } {
  const open = /<svg\b[^>]*>/.exec(svg);
  const close = svg.lastIndexOf('</svg>');
  if (!open || close < 0) return { viewBox: '0 0 100 100', inner: '' };
  const viewBox = /viewBox\s*=\s*["']([^"']+)["']/.exec(open[0])?.[1] ?? '0 0 100 100';
  return { viewBox, inner: svg.slice(open.index + open[0].length, close) };
}

export function parseViewBox(svg: string): ArtBox | undefined {
  const numbers = svgParts(svg).viewBox.trim().split(/[\s,]+/).map(Number);
  if (numbers.length !== 4 || numbers.some((n) => !Number.isFinite(n)) || numbers[2]! <= 0 || numbers[3]! <= 0) return undefined;
  return numbers as ArtBox;
}

/** The viewBox of a loaded picture. */
export function artBox(name: string): ArtBox | undefined {
  const svg = art(name);
  return svg ? parseViewBox(svg) : undefined;
}

const iconCache = new Map<string, string>();

/** A URL for <img src>. Unknown names give a soft placeholder instead of breaking. */
export function icon(name: string): string {
  let url = iconCache.get(name);
  if (!url) {
    const svg = art(name) ?? eager['./ui/missing.svg'] ?? '';
    url = `data:image/svg+xml,${encodeURIComponent(svg)}`;
    iconCache.set(name, url);
  }
  return url;
}
