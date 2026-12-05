/**
 * The shape of every content file: room shells, furniture pieces and rooms.
 * All positions are in room units (a room is about 1000 units wide), y down.
 *
 *  - A shell is the room itself: walls, floor, window and door (src/content/shells/).
 *  - A furniture piece is reusable: its art and the surfaces things can go on
 *    (src/content/furniture/). Positions inside a piece are relative to its
 *    bottom-centre, which is where it stands.
 *  - A room puts a shell and furniture together and lists the resident's
 *    things, their boxes and where each thing likes to go (src/content/rooms/).
 */

/** [x, y, width, height] */
export type Rect = [number, number, number, number];
export type Point = [number, number];

/** The material decides the sound a thing makes when it is put down. */
export const MATERIALS = ['wood', 'fabric', 'glass', 'paper', 'metal', 'ceramic'] as const;
export type Material = (typeof MATERIALS)[number];

/**
 * How a thing can be put somewhere:
 *  - stand: rests its bottom on a top, shelf, sill or the floor
 *  - hang:  hangs from its top-centre on a wall or a hook
 *  - lie:   lies flat on the floor, under everything (rugs)
 */
export const MOUNTS = ['stand', 'hang', 'lie'] as const;
export type Mount = (typeof MOUNTS)[number];

/** A line things stand on: a table top, a shelf, a window sill, the inside of a chest. */
export interface LineSurfaceDef {
  id: string;
  kind: 'line';
  x1: number;
  x2: number;
  y: number;
  /** Fixed places along the line. Things snap to the nearest free one. */
  slots?: number[];
  /** The tallest thing that fits (a shelf with another shelf above it). */
  headroom?: number;
  /** The container (cabinet, drawer, chest) this surface is inside; only usable while it is open. */
  in?: string;
  /** Another name that `ok` lists can use for this surface. */
  group?: string;
}

/** Pegs or hooks; each holds one hanging thing by its top-centre. */
export interface HooksSurfaceDef {
  id: string;
  kind: 'hooks';
  points: Point[];
  in?: string;
  group?: string;
}

/** The floor or a wall: things go anywhere inside the rectangle that is free. */
export interface AreaSurfaceDef {
  id: string;
  kind: 'floor' | 'wall';
  rect: Rect;
  /** Parts of the rectangle nothing may cover (a window, a door). */
  blocked?: Rect[];
  group?: string;
}

export type SurfaceDef = LineSurfaceDef | HooksSurfaceDef | AreaSurfaceDef;

export interface ShellDef {
  format: 1;
  id: string;
  /** The whole picture, roof and cloud island included. */
  size: [number, number];
  /** The part that must fit on screen when the room is shown whole; the rest may be cut off on small screens. */
  view: Rect;
  /** Folder in src/art/shells/ with back.svg (behind everything) and front.svg (the cut-away frame, in front). */
  art: string;
  surfaces: SurfaceDef[];
  /** Where Kumo floats once found. */
  kumo: Point;
  /** Where the resident comes in for the arrival scene: a point on the floor at the door. */
  door: Point;
  /** The window panes, for rain and night outside in arrival scenes. `round` draws an oval in the rectangle. */
  windows?: { rect: Rect; round?: boolean }[];
}

/** Something in a piece of furniture that opens: a cabinet, a drawer, a chest. */
export interface ContainerDef {
  id: string;
  /** Picture used instead of the piece's own while open (shows the inside). */
  openArt: string;
  /** Picture drawn in front of the things inside while open (a chest's front panel). */
  frontArt?: string;
  /** Where a tap opens and closes it, relative to the piece. */
  hit: Rect;
}

export interface FurnitureDef {
  format: 1;
  id: string;
  /** Picture name, e.g. "furniture/low-shelf". Drawn in room units: its viewBox is placed with 0,0 at the piece's bottom-centre. */
  art: string;
  /** Stands on the floor, or hangs on the wall. */
  mount: 'floor' | 'wall';
  /** How deep it is on the floor (front to back), in room units. */
  depth?: number;
  surfaces: (LineSurfaceDef | HooksSurfaceDef)[];
  containers?: ContainerDef[];
}

export interface PlacedFurnitureDef {
  /** Name of this piece in the room, used by `ok` lists, e.g. "bed". */
  id: string;
  /** Which furniture file. */
  piece: string;
  /** Where its bottom-centre is. */
  x: number;
  y: number;
  flip?: boolean;
}

export interface ItemDef {
  id: string;
  /** Picture name, e.g. "items/rainy-attic/frog-plush". */
  art: string;
  /** Width in room units. Leave out to use the picture's own width (its viewBox). */
  w?: number;
  mount: Mount | Mount[];
  material: Material;
  /** Colour set for pictures with colourable parts (see src/content/colors.ts). */
  tint?: string;
  /**
   * Where it likes to go. Each entry is a surface ("bed.top"), a whole piece of
   * furniture ("bed": any of its surfaces), or a shell surface or group ("floor", "wall").
   */
  ok: string[];
}

export interface BoxDef {
  id: string;
  /** Box picture: src/art/boxes/<look>-closed.svg and friends. */
  look: string;
  /** A little picture on the box that hints at what is inside (src/art/stickers/). */
  sticker?: string;
  /** What is inside; the first comes out first. */
  items: string[];
  /** Kumo hides in this box (exactly one box per room). */
  kumo?: boolean;
}

/**
 * The moment at the end of each arrival scene. Every beat makes the favourite
 * thing sparkle (and swaps its picture for "<art>-done" if that picture exists):
 *  - rain:  rain falls outside the windows
 *  - night: the sky outside turns to night, with stars and a shooting star
 *  - bake:  a warm glow and a little loaf of bread pops up
 *  - paint: a few paint-coloured hearts float up
 *  - bloom: petals drift up
 */
export const BEATS = ['rain', 'night', 'bake', 'paint', 'bloom'] as const;
export type Beat = (typeof BEATS)[number];

export interface ArrivalDef {
  beat: Beat;
  /** Standing (spot = the floor point under their feet) or sitting (spot = the seat point under their hips). */
  pose: 'stand' | 'sit';
  spot: Point;
  /** The thing the resident goes to: it sparkles at the end. */
  favorite: string;
}

export interface ResidentDef {
  id: string;
  name: string;
}

export interface RoomDef {
  format: 1;
  id: string;
  /** Place in the unlock order. */
  order: number;
  name: string;
  shell: string;
  wallpaper: string;
  floor: string;
  /** Their pictures are in src/art/residents/<id>/ (stand.svg, sit.svg, face.svg). */
  resident: ResidentDef;
  furniture: PlacedFurnitureDef[];
  items: ItemDef[];
  boxes: BoxDef[];
  /** What finishing this room adds to My Room: its own things (by item id), furniture pieces, wallpapers and floors. */
  unlocks: { items: string[]; furniture: string[]; wallpapers: string[]; floors: string[] };
  /** The wordless scene when the room is done. */
  arrival: ArrivalDef;
}

/** A wallpaper or floor: one tile of a repeating pattern (its viewBox is the tile size in room units). */
export interface PatternDef {
  id: string;
  art: string;
}

export const asList = <T>(value: T | T[]): T[] => (Array.isArray(value) ? value : [value]);
