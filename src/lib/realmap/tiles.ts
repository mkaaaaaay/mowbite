import type {Box} from './world';

// The realistic map in tiles of the ground, each a picture of its own under the map. A level draws them twice as fine every
// two steps, so a map moved or zoomed a little finds them drawn

// a tile's picture (px), and what of it is its own: a pixel round it lies over the next ones, no line shows between them
export const TILE = 512;
export const OWN = TILE - 2;
const COARSEST = 4;
const FINEST = 17;

// what's drawn at once: its corner at the top left (m) and how many px a meter has
export interface Patch {
  left: number;
  top: number;
  fine: number;
}
export interface Tile extends Patch {
  key: string;
  level: number;
}
// a phone's screen has more points than the ground has to show
export const SHARPEST = 2;
export const fineOf = (level: number) => 2 ** (level / 2);
// how wide a tile is on the ground (m)
export const across = (tile: Pick<Patch, 'fine'>) => TILE / tile.fine;
export const levelFor = (fine: number) => Math.max(COARSEST, Math.min(FINEST, Math.ceil(2 * Math.log2(fine) - 0.35)));
export const tileBox = (t: Patch): Box => [t.left, t.top - across(t), t.left + across(t), t.top];

// the tiles over a part of the ground, the ones in its middle first. round: so many more on every side
export function tilesOver([left, low, right, high]: Box, level: number, round = 0): Tile[] {
  const fine = fineOf(level);
  const own = OWN / fine;
  const [x0, x1] = [Math.floor(left / own) - round, Math.ceil(right / own) + round];
  const [y0, y1] = [Math.floor(-high / own) - round, Math.ceil(-low / own) + round];
  const [mx, my] = [(left + right) / 2 / own - 0.5, -(low + high) / 2 / own - 0.5];
  const out: (Tile & {off: number})[] = [];
  for (let x = x0; x < x1; x++)
    for (let y = y0; y < y1; y++) out.push({key: `${level}:${x}:${y}`, level, left: x * own - 1 / fine, top: -y * own + 1 / fine, fine, off: Math.hypot(x - mx, y - my)});
  return out.sort((a, b) => a.off - b.off);
}

// the finest level that has all of a part of the ground in one tile's width
export const levelWithin = ([left, low, right, high]: Box) =>
  Math.max(COARSEST, Math.min(FINEST, Math.floor(2 * Math.log2(OWN / Math.max(right - left, high - low, 1e-3)))));

// a part of the ground in a tile's px [left, top, right, bottom], null outside of it
export function partOf(tile: Tile, [left, low, right, high]: Box): [number, number, number, number] | null {
  const px = (v: number, up: boolean) => Math.max(0, Math.min(TILE, up ? Math.ceil(v) : Math.floor(v)));
  const [x0, x1] = [px((left - tile.left) * tile.fine, false), px((right - tile.left) * tile.fine, true)];
  const [y0, y1] = [px((tile.top - high) * tile.fine, false), px((tile.top - low) * tile.fine, true)];
  return x0 < x1 && y0 < y1 ? [x0, y0, x1, y1] : null;
}

// what a picture so many px wide and high from its top left corner is drawn of, one px beside the other, and where in it (px)
export const patchesOf = ({left, top, fine}: Patch, wide: number, high: number): {patch: Patch; at: [number, number]}[] =>
  Array.from({length: Math.ceil(high / TILE)}, (_, row) => row * TILE).flatMap((y) =>
    Array.from({length: Math.ceil(wide / TILE)}, (_, i) => i * TILE).map((x) => ({patch: {left: left + x / fine, top: top - y / fine, fine}, at: [x, y] as [number, number]})),
  );
