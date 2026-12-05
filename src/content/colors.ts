/**
 * Colour sets for pictures with colourable parts. A picture marks those parts
 * as var(--c1, …) (main), var(--c2, …) (shade) and var(--c3, …) (light), with its
 * own colours after the commas; a thing with `"tint": "mint"` in its room file
 * is drawn with this set instead. Reused pictures (books, mugs) use this to
 * look different in each room.
 */
export const tints: Record<string, readonly [string, string, string]> = {
  pink: ['#F9A8C8', '#E07AA2', '#FFE0EC'],
  peach: ['#FFC9A8', '#F09A72', '#FFE8D9'],
  butter: ['#FFDF85', '#E5B243', '#FFF4CC'],
  mint: ['#9ADBC0', '#5CBF98', '#DDF5EA'],
  sky: ['#A9D3F7', '#5FA6E3', '#DDEEFC'],
  lilac: ['#C8B8F0', '#9F88E6', '#EEE6FD'],
  cream: ['#FFF3DE', '#E8CFA8', '#FFFBF3'],
  plum: ['#8E7CC3', '#6B5BA8', '#C9BDEA'],
};

export function tintStyle(tint: string | null | undefined): string {
  const set = tint ? tints[tint] : undefined;
  return set ? `--c1:${set[0]};--c2:${set[1]};--c3:${set[2]}` : '';
}
