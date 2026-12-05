import type { FurnitureDef, ItemDef, RoomDef, ShellDef } from '../content/format';
import { buildRoomModel, type ArtBox, type RoomModel } from './model';

/**
 * A small made-up room for the rule tests, so they do not depend on the real
 * rooms or their pictures:
 *  - floor y 800–950, wall y 100–700 with a window at 400–600 × 200–400, a sill at y 300
 *  - a shelf at (200, 850): top at y 650, middle shelf (3 slots, headroom 60) at y 750
 *  - a chest at (700, 900) whose inside (y 870) only works while the lid is open
 *  - a rail with two pegs at (760, 490) and (840, 490)
 */
const shell: ShellDef = {
  format: 1,
  id: 'test-shell',
  size: [1000, 1000],
  view: [0, 0, 1000, 1000],
  art: 'test',
  surfaces: [
    { id: 'floor', kind: 'floor', rect: [0, 800, 1000, 150] },
    { id: 'wall', kind: 'wall', rect: [0, 100, 1000, 600], blocked: [[400, 200, 200, 200]] },
    { id: 'sill', kind: 'line', x1: 400, x2: 600, y: 400 },
  ],
  kumo: [950, 980],
  door: [50, 940],
};

const pieces: Record<string, FurnitureDef> = {
  shelf: {
    format: 1,
    id: 'shelf',
    art: 'f/shelf',
    mount: 'floor',
    depth: 40,
    surfaces: [
      { id: 'top', kind: 'line', x1: -95, x2: 95, y: -200 },
      { id: 'middle', kind: 'line', x1: -90, x2: 90, y: -100, slots: [-50, 0, 50], headroom: 60 },
    ],
  },
  chest: {
    format: 1,
    id: 'chest',
    art: 'f/chest',
    mount: 'floor',
    depth: 40,
    surfaces: [{ id: 'inside', kind: 'line', x1: -50, x2: 50, y: -30, in: 'lid' }],
    containers: [{ id: 'lid', openArt: 'f/chest-open', hit: [-60, -80, 120, 80] }],
  },
  rail: {
    format: 1,
    id: 'rail',
    art: 'f/rail',
    mount: 'wall',
    surfaces: [{ id: 'pegs', kind: 'hooks', points: [[-40, -10], [40, -10]] }],
  },
};

const boxes: Record<string, ArtBox> = {
  'f/shelf': [-100, -200, 200, 200],
  'f/chest': [-60, -80, 120, 80],
  'f/chest-open': [-60, -120, 120, 120],
  'f/rail': [-60, -20, 120, 20],
  'i/small': [0, 0, 40, 40],
  'i/wide': [0, 0, 60, 30],
  'i/tall': [0, 0, 30, 100],
  'i/poster': [0, 0, 80, 60],
  'i/rug': [0, 0, 200, 40],
  'i/coat': [0, 0, 40, 80],
};

export const testItems: ItemDef[] = [
  { id: 'cup', art: 'i/small', mount: 'stand', material: 'ceramic', ok: ['shelf'] },
  { id: 'jar', art: 'i/small', mount: 'stand', material: 'glass', ok: ['shelf', 'sill'] },
  { id: 'book', art: 'i/wide', mount: 'stand', material: 'paper', ok: ['shelf.top'] },
  { id: 'lamp', art: 'i/tall', mount: 'stand', material: 'metal', ok: ['floor', 'shelf.top'] },
  { id: 'poster', art: 'i/poster', mount: 'hang', material: 'paper', ok: ['wall'] },
  { id: 'rug', art: 'i/rug', mount: 'lie', material: 'fabric', ok: ['floor'] },
  { id: 'coat', art: 'i/coat', mount: 'hang', material: 'fabric', ok: ['rail'] },
  { id: 'frame', art: 'i/small', mount: ['stand', 'hang'], material: 'wood', ok: ['wall', 'shelf'] },
  { id: 'toy', art: 'i/small', mount: 'stand', material: 'fabric', ok: ['chest'] },
];

export function testRoomDef(items: ItemDef[] = testItems): RoomDef {
  return {
    format: 1,
    id: 'test-room',
    order: 1,
    name: 'Test',
    shell: 'test-shell',
    wallpaper: 'w',
    floor: 'f',
    resident: { id: 'tester', name: 'Tester' },
    furniture: [
      { id: 'shelf', piece: 'shelf', x: 200, y: 850 },
      { id: 'chest', piece: 'chest', x: 700, y: 900 },
      { id: 'rail', piece: 'rail', x: 800, y: 500 },
    ],
    items,
    boxes: [
      { id: 'b1', look: 'wide', items: items.slice(0, 4).map((i) => i.id) },
      { id: 'b2', look: 'tall', items: items.slice(4).map((i) => i.id), kumo: true },
    ],
    unlocks: { items: [], furniture: [], wallpapers: [], floors: [] },
    arrival: { beat: 'bloom', pose: 'stand', spot: [500, 900], favorite: items[0]?.id ?? '' },
  };
}

export function testModel(items?: ItemDef[]): RoomModel {
  return buildRoomModel({
    room: testRoomDef(items),
    shell,
    furniture: (id) => pieces[id],
    artBox: (name) => boxes[name],
  });
}
