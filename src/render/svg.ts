import { art, svgParts } from '../art';
import type { PatternDef, Rect } from '../content/format';
import { tintStyle } from '../content/colors';

/** Pictures as SVG text, ready to drop into the page or into a photo. */

let uid = 0;
/** A fresh id prefix, so two copies of a room on one page never share pattern ids. */
export const nextId = (): string => `sr${(uid += 1)}`;

/** A picture as a standalone <svg> that stretches to fill its box. */
export function pictureSvg(name: string, extraClass = ''): string {
  const svg = art(name);
  if (!svg) return '';
  const { viewBox, inner } = svgParts(svg);
  const cls = extraClass ? ` class="${extraClass}"` : '';
  return `<svg${cls} xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" preserveAspectRatio="none" width="100%" height="100%" aria-hidden="true">${inner}</svg>`;
}

/** The CSS for a thing's colour set (empty when it keeps its own colours). */
export const tintCss = (tint: string | null): string => tintStyle(tint);

function pattern(id: string, def: PatternDef | undefined): string {
  const svg = def ? art(def.art) : undefined;
  if (!svg) return '';
  const { viewBox, inner } = svgParts(svg);
  const [, , w, h] = viewBox.split(/[\s,]+/).map(Number);
  return `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${w}" height="${h}" viewBox="${viewBox}">${inner}</pattern>`;
}

/**
 * A shell layer ("back" or "front") as SVG, with the wallpaper and floor
 * patterns filled in where the picture says var(--wallpaper, …) / var(--flooring, …).
 */
export function shellSvg(
  shellArt: string,
  layer: 'back' | 'front',
  size: [number, number],
  wallpaper: PatternDef | undefined,
  floor: PatternDef | undefined,
  idPrefix: string,
): string {
  const svg = art(`shells/${shellArt}/${layer}`);
  if (!svg) return '';
  let { inner } = svgParts(svg);
  let defs = '';
  if (layer === 'back') {
    const wp = `${idPrefix}-wp`;
    const fl = `${idPrefix}-fl`;
    defs = `<defs>${pattern(wp, wallpaper)}${pattern(fl, floor)}</defs>`;
    inner = inner
      .replace(/var\(--wallpaper,\s*([^)]+)\)/g, (_m, fallback: string) => (wallpaper ? `url(#${wp})` : fallback))
      .replace(/var\(--flooring,\s*([^)]+)\)/g, (_m, fallback: string) => (floor ? `url(#${fl})` : fallback));
  }
  const [w, h] = size;
  return `<svg class="shell-${layer}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">${defs}${inner}</svg>`;
}

/** Positions an absolutely placed element over a rectangle (room units = CSS pixels inside the stage). */
export function placeEl(el: HTMLElement, r: Rect): void {
  el.style.left = `${r[0]}px`;
  el.style.top = `${r[1]}px`;
  el.style.width = `${r[2]}px`;
  el.style.height = `${r[3]}px`;
}
