import type {MapLight} from './light';
import {createMapRenderer, type Cuts} from './renderer';
import {boxWithin, changed} from './cut';
import {across, fineOf, levelFor, levelWithin, OWN, partOf, TILE, tileBox, tilesOver, type Tile} from './tiles';
import {around, grown, LINE, meets, NOWHERE, type Box, type World} from './world';

// Keeps the tiles of the realistic map drawn that are looked at: at most one a frame, the ones in the middle first. Tiles of
// another zoom stay until the new ones are there, a coarse one of the whole garden stays under all of them

// the tiles lie in a square so wide (m) with the map's 0, 0 at its corner
export const SQUARE = 100;

// what's looked at (m), and how many px a meter has there
export interface Seen {
  box: Box;
  fine: number;
}
export interface Shown {
  world: World;
  cuts: Cuts;
  light: MapLight;
  // the imagery is under the garden
  bare: boolean;
}
interface Kept {
  tile: Tile;
  picture: HTMLCanvasElement;
  crowns: HTMLCanvasElement | null;
  // what of it isn't as it is any more
  stale: Box | null;
}

// how long the zoom has to rest before tiles are drawn for it, and how often it's looked at when nothing is to do (ms)
const RESTS = 180;
const IDLE = 150;
// ms from one tile to the next that are too many, and how often in a row
const SLOW = 500;
const SLOW_TILES = 5;
// tiles kept round the ones looked at, and how many of them at most
const MOST = 48;
// a cut changes the ground this far round it: what stands higher there throws its shadow (m)
const TOUCHES = 0.4;
const EVERYWHERE: Box = [-Infinity, -Infinity, Infinity, Infinity];

export interface MapGround {
  show(shown: Shown): void;
  free(): void;
}

// under: where the ground's tiles go, over: the crowns' over the mower. look: what's looked at, null while it isn't shown.
// null where the device can't. lost: it can't any more
export function createGround(under: HTMLElement, over: HTMLElement, look: () => Seen | null, lost: () => void): MapGround | null {
  const renderer = createMapRenderer();
  if (!renderer) return null;
  const kept = new Map<string, Kept>();
  const spare: HTMLCanvasElement[] = [];
  let shown: Shown | null = null;
  let base: Tile[] = [];
  let level = 0;
  let fine = 0;
  let restsFrom = 0;
  let frame = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const picture = (tile: Tile, into: HTMLElement) => {
    const el = spare.pop() ?? Object.assign(document.createElement('canvas'), {width: TILE, height: TILE});
    const share = (m: number) => `${(m / SQUARE) * 100}%`;
    Object.assign(el.style, {position: 'absolute', left: share(tile.left), top: share(-tile.top), width: share(across(tile)), height: share(across(tile)), visibility: ''});
    into.append(el);
    return el;
  };
  const drop = (key: string) => {
    const t = kept.get(key);
    if (!t) return;
    kept.delete(key);
    for (const el of [t.picture, t.crowns]) {
      if (!el) continue;
      el.remove();
      if (spare.length < 6) spare.push(el);
    }
  };
  const copy = (to: HTMLCanvasElement, [x0, y0, x1, y1]: readonly [number, number, number, number]) => {
    const c = to.getContext('2d');
    c?.clearRect(x0, y0, x1 - x0, y1 - y0);
    c?.drawImage(renderer.canvas, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
  };
  const draw = (tile: Tile) => {
    const {world, light, bare} = shown!;
    const box = tileBox(tile);
    const has = kept.get(tile.key);
    const part = has ? has.stale && partOf(tile, has.stale) : ([0, 0, TILE, TILE] as const);
    if (has) has.stale = null;
    if (!part) return;
    renderer.draw(tile, part, light, bare);
    const t = has ?? {tile, picture: picture(tile, under), crowns: null, stale: null};
    kept.set(tile.key, t);
    copy(t.picture, part);
    if (world.crowns.some((c) => meets(c, box))) {
      renderer.crowns();
      copy((t.crowns ??= picture(tile, over)), part);
    } else if (t.crowns) {
      t.crowns.remove();
      t.crowns = null;
    }
  };

  // the next tile to draw, null when all of them are
  const next = (seen: Seen, now: number): Tile | null => {
    if (Math.abs(seen.fine / fine - 1) > 0.01) {
      fine = seen.fine;
      restsFrom = now;
    }
    const best = levelFor(seen.fine);
    // (far from it the tiles there are too coarse to go on with, or too many)
    if (best !== level && (now - restsFrom >= RESTS || Math.abs(best - level) > 3)) level = best;
    const wanted = tilesOver(seen.box, level);
    const missing = (t: Tile) => !kept.has(t.key);
    const stale = (t: Tile) => !!kept.get(t.key)?.stale;
    const first = base.find(missing) ?? wanted.find(missing);
    // over the imagery the shadows are see-through, the ones of a coarser tile under them would show as well
    const alone = !!shown?.bare && !first;
    for (const t of kept.values()) t.picture.style.visibility = alone && t.tile.level !== level ? 'hidden' : '';
    if (first) return first;
    const round = tilesOver(seen.box, level, 1);
    const keep = new Set([...base, ...round].map((t) => t.key));
    const near = grown(seen.box, (2 * OWN) / fineOf(level));
    for (const [key, t] of kept) if (!keep.has(key) && (t.tile.level !== level || !meets(tileBox(t.tile), near) || kept.size > MOST)) drop(key);
    return wanted.find(stale) ?? base.find(stale) ?? round.find(missing) ?? round.find(stale) ?? null;
  };

  // a device that takes this long for each of so many tiles in a row can't: the page would stand still all the time
  let slow = 0;
  let drewAt: number | null = null;
  const step = (now: number) => {
    slow = drewAt !== null && now - drewAt > SLOW ? slow + 1 : 0;
    if (slow >= SLOW_TILES) return isLost();
    const seen = shown && !document.hidden ? look() : null;
    const tile = seen && next(seen, now);
    if (tile) draw(tile);
    drewAt = tile ? now : null;
    if (tile) frame = requestAnimationFrame(step);
    else timer = setTimeout(() => (frame = requestAnimationFrame(step)), IDLE);
  };
  frame = requestAnimationFrame(step);
  const stop = () => {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
  };
  const isLost = () => {
    stop();
    lost();
  };
  renderer.canvas.addEventListener('webglcontextlost', isLost);

  const spoil = (t: Kept, box: Box) => (t.stale = around(t.stale ?? NOWHERE, box));
  // only the tiles the lines go through, and of a long one only its part there
  const spoilAlong = (lines: Float32Array, by: number) => {
    for (const t of kept.values()) {
      const near = grown(tileBox(t.tile), by);
      for (let i = 0; i < lines.length; i += LINE) {
        const part = boxWithin(lines, i, near);
        if (part) spoil(t, grown(part, by));
      }
    }
  };
  return {
    show(to) {
      const was = shown;
      const cut = was && changed(was.cuts.live, to.cuts.live);
      // (driving without the blades the cut stays the same, it isn't loaded again)
      shown = was && !cut ? {...to, cuts: {...to.cuts, live: was.cuts.live}} : to;
      if (to.world !== was?.world) {
        renderer.setWorld(to.world);
        const all = to.world.shapes.reduce((b, s) => around(b, s.box), NOWHERE);
        const [w, h] = [all[2] - all[0], all[3] - all[1]];
        const garden: Box = [all[0] - 0.2 * w, all[1] - 0.2 * h, all[2] + 0.2 * w, all[3] + 0.2 * h];
        base = Number.isFinite(w) ? tilesOver(garden, levelWithin(garden)) : [];
      }
      renderer.setCuts(shown.cuts);
      const whole = to.world !== was?.world || to.light !== was.light || to.bare !== was.bare || to.cuts.runs !== was.cuts.runs || to.cuts.all !== was.cuts.all || to.cuts.blade !== was.cuts.blade;
      if (whole) for (const t of kept.values()) spoil(t, EVERYWHERE);
      else for (const lines of cut ?? []) spoilAlong(lines, to.cuts.blade / 2 + TOUCHES);
    },
    free() {
      stop();
      renderer.canvas.removeEventListener('webglcontextlost', isLost);
      renderer.free();
      for (const key of [...kept.keys()]) drop(key);
    },
  };
}
