import { art, svgParts } from '../art';
import { floorById, wallpaperById } from '../content';
import type { Rect } from '../content/format';
import { isTuckedAway, placedLayer, placedRect, type RoomModel, type RoomState } from '../core';
import { shellSvg } from './svg';
import { tintStyle } from '../content/colors';

/**
 * A room as one standalone SVG, built from the same data as the screen:
 * for photos (turned into a PNG) and for showing a piece of furniture being
 * dragged together with everything on it. Nothing here touches the page.
 */
export interface ComposeOptions {
  /** Only this piece of furniture and the things on it (for dragging a piece). */
  only?: string;
  /** The resident: their picture name and where it is drawn. */
  resident?: { art: string; rect: Rect; z: number } | null;
  /** Kumo floating by the house. */
  kumo?: boolean;
  /** Things drawn with another picture (the "-done" pictures). */
  artFor?: (itemId: string) => string | undefined;
  /** The area to show (room units); the whole room when left out. */
  view?: Rect;
  /** Include the shell, sky and island (photos). */
  scenery?: boolean;
}

let uid = 0;

function piece(name: string, r: Rect, flip: boolean, style = ''): string {
  const svg = art(name);
  if (!svg) return '';
  const { viewBox, inner } = svgParts(svg);
  const content = `<svg x="${r[0]}" y="${r[1]}" width="${r[2]}" height="${r[3]}" viewBox="${viewBox}" preserveAspectRatio="none" overflow="visible">${inner}</svg>`;
  const wrapped = style ? `<g style="${style}">${content}</g>` : content;
  if (!flip) return wrapped;
  const cx = r[0] + r[2] / 2;
  return `<g transform="translate(${cx} 0) scale(-1 1) translate(${-cx} 0)">${wrapped}</g>`;
}

export function composeRoom(model: RoomModel, state: RoomState, options: ComposeOptions = {}): { svg: string; view: Rect } {
  const layers: { z: number; svg: string }[] = [];
  const only = options.only;
  for (const f of model.furniture) {
    if (only && f.id !== only) continue;
    let name = f.art;
    let rect = f.rect;
    for (const c of f.containers) {
      if (!state.open.includes(c.key)) continue;
      name = c.openArt;
      rect = c.openRect;
      if (c.frontArt && c.frontRect) layers.push({ z: f.z + 0.4, svg: piece(c.frontArt, c.frontRect, f.flip) });
    }
    layers.push({ z: f.z, svg: piece(name, rect, f.flip) });
  }
  for (const [id, p] of Object.entries(state.placed)) {
    const item = model.itemById.get(id);
    if (!item || isTuckedAway(model, state, id)) continue;
    if (only && !p.surface.startsWith(`${only}.`)) continue;
    const r = placedRect(model, item, p);
    if (!r) continue;
    layers.push({ z: placedLayer(model, item, p), svg: piece(options.artFor?.(id) ?? item.art, r, p.flip, tintStyle(item.tint)) });
  }
  if (options.resident) layers.push({ z: options.resident.z, svg: piece(options.resident.art, options.resident.rect, false) });
  layers.sort((a, b) => a.z - b.z);

  let view: Rect = options.view ?? [0, 0, model.size[0], model.size[1]];
  if (only) {
    const f = model.furnitureById.get(only);
    if (f) {
      // The piece and everything on it.
      let [x0, y0, x1, y1] = [f.rect[0], f.rect[1], f.rect[0] + f.rect[2], f.rect[1] + f.rect[3]];
      for (const c of f.containers) if (state.open.includes(c.key)) y0 = Math.min(y0, c.openRect[1]);
      for (const [id, p] of Object.entries(state.placed)) {
        const item = model.itemById.get(id);
        const r = item && p.surface.startsWith(`${only}.`) ? placedRect(model, item, p) : null;
        if (!r) continue;
        x0 = Math.min(x0, r[0]);
        y0 = Math.min(y0, r[1]);
        x1 = Math.max(x1, r[0] + r[2]);
        y1 = Math.max(y1, r[1] + r[3]);
      }
      view = [x0, y0, x1 - x0, y1 - y0];
    }
  }

  const parts: string[] = [];
  if (options.scenery) {
    const id = `ph${(uid += 1)}`;
    parts.push(
      `<defs><linearGradient id="${id}-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#CFE6FB"/><stop offset=".6" stop-color="#E3DCF9"/><stop offset="1" stop-color="#FDE3EC"/></linearGradient></defs>`,
      `<rect x="${view[0]}" y="${view[1]}" width="${view[2]}" height="${view[3]}" fill="url(#${id}-sky)"/>`,
    );
    const back = shellSvg(model.shell.art, 'back', model.size, wallpaperById(model.wallpaper), floorById(model.floor), id);
    parts.push(innerOf(back));
  }
  parts.push(...layers.map((l) => l.svg));
  if (options.scenery) {
    parts.push(innerOf(shellSvg(model.shell.art, 'front', model.size, undefined, undefined, `ph${uid}`)));
    if (options.kumo) {
      const [kx, ky] = model.shell.kumo;
      parts.push(piece('kumo/front', [kx - 40, ky - 80, 80, 80], false));
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view.join(' ')}" width="${view[2]}" height="${view[3]}">${parts.join('')}</svg>`;
  return { svg, view };
}

/** The inside of an <svg> element string (its defs included). */
function innerOf(svg: string): string {
  const open = svg.indexOf('>');
  const close = svg.lastIndexOf('</svg>');
  return open >= 0 && close > open ? svg.slice(open + 1, close) : '';
}

/** Turns an SVG into a PNG file of the given width. Resolves to null if the browser cannot. */
export async function svgToPng(svg: string, width: number, height: number): Promise<Blob | null> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('picture did not load'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width);
    canvas.height = Math.round(height);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
