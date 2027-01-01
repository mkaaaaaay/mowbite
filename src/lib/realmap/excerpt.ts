import type {GardenThings} from '@/components/gardenLook';
import type {MapArea, Point} from '@/hooks/useMowerMap';
import {containsPoint, markIn, middleOf, placedAt, polygonArea} from '@/lib/geometry';
import {isPin, pinAt, standing} from '@/lib/mowerBody';
import {isLawn} from '@/lib/plannerOwn';
import {nearestEdge} from '@/lib/mowDirection';
import {clamp} from '@/lib/mower3d/matrix';
import {boxOf, drawnAsLeaves, type Box, type Stripes} from './world';

// The part of the garden a standing picture of it shows, and where the mower goes in it

// left free round the lawn, of its size, and how much of the ground the picture shows across (m)
const ROOM = 0.06;
const WIDE = [5, 14];

// the biggest lawn that's mowed
export const mainLawn = (areas: readonly MapArea[]) =>
  areas.filter(isLawn).reduce<MapArea | null>((big, a) => (big && polygonArea(big.outline) >= polygonArea(a.outline) ? big : a), null);

// the middles of the trees, beds and obstacles on it
export const marksOn = (lawn: MapArea, areas: readonly MapArea[], look: GardenThings): Point[] =>
  areas
    .filter((a) => {
      const thing = look.things.get(a.id);
      return a.outline.length > 2 && a.properties.active !== false && (standing(a) || (isPin(a) && !!thing && drawnAsLeaves(thing)));
    })
    .map((a) => (isPin(a) ? pinAt(a) : middleOf(a.outline)))
    .filter((p) => containsPoint(lawn.outline, p.x, p.y));

// all of the lawn, or of a bigger one the part round the mark nearest to its middle. the picture's size and how much of it
// is covered at the bottom: px. seen: the part of the box that isn't covered
export function excerptOf(lawn: readonly Point[], marks: readonly Point[], {wide, high, covered}: {wide: number; high: number; covered: number}): {box: Box; seen: Box} {
  const [left, low, right, up] = boxOf(lawn);
  const share = Math.max(1, high - covered) / wide;
  const whole = (1 + 2 * ROOM) * Math.max(right - left, (up - low) / share);
  const across = clamp(whole, WIDE[0], WIDE[1]);
  const middle = markIn(lawn);
  const off = (p: Point) => Math.hypot(p.x - middle.x, p.y - middle.y);
  const nearest = [...marks].sort((a, b) => off(a) - off(b))[0];
  const at = (whole > across && nearest) || middle;
  // not over the lawn's edge where it's wider than what's seen, else in its middle
  const within = (v: number, from: number, to: number, size: number) => (to - from > size ? clamp(v, from + size / 2, to - size / 2) : (from + to) / 2);
  const x = within(at.x, left, right, across);
  const top = within(at.y, low, up, across * share) + (across * share) / 2;
  const [from, to] = [x - across / 2, x + across / 2];
  return {box: [from, top - (across * high) / wide, to, top], seen: [from, top - across * share, to, top]};
}

// looked at this often along the lanes (m), and what's left free beside the mower
const EVERY = 0.2;
const BESIDE = 0.15;

// where the mower's middle goes: on a lane, as near the middle of the place as it finds room clear of the passes along the
// edges, of what stands there and of round (the pictures over the lawn, a circle each, m). null without any
export function mowerSpot(lawn: MapArea, areas: readonly MapArea[], round: readonly (Point & {r: number})[], stripes: Stripes, size: {long: number; wide: number}, place: Box): (Point & {heading: number}) | null {
  const reach = Math.hypot(size.long, size.wide) / 2;
  const clear = Math.max((stripes.rounds + 0.5) * stripes.lane, reach + BESIDE);
  // (a bigger one lies under the lawn)
  const others = areas.filter((a) => a !== lawn && !isPin(a) && a.outline.length > 2 && polygonArea(a.outline) < polygonArea(lawn.outline));
  const [left, low, right, up] = [place[0] + reach, place[1] + reach, place[2] - reach, place[3] - reach];
  const free = (p: Point) =>
    p.x >= left && p.x <= right && p.y >= low && p.y <= up &&
    containsPoint(lawn.outline, p.x, p.y) && nearestEdge(p, lawn.outline).dist >= clear &&
    others.every((a) => !containsPoint(a.outline, p.x, p.y) && nearestEdge(p, a.outline).dist >= clear) &&
    round.every((c) => Math.hypot(c.x - p.x, c.y - p.y) >= c.r + reach + BESIDE);

  // the lanes both ways are the same, it heads to the right
  const heading = Math.atan(Math.tan(stripes.angle));
  const at = Math.cos(stripes.angle) < 0 ? -stripes.at : stripes.at;
  const middle = {x: (place[0] + place[2]) / 2, y: (place[1] + place[3]) / 2};
  const far = Math.hypot(place[2] - place[0], place[3] - place[1]) / 2;
  const off = Math.cos(heading) * middle.y - Math.sin(heading) * middle.x;
  const first = at + Math.round((off - at) / stripes.lane) * stripes.lane - off;
  const from = placedAt(middle.x, middle.y, heading);
  let best: (Point & {off: number}) | null = null;
  for (let n = -Math.ceil(far / stripes.lane); n <= far / stripes.lane; n++) {
    const v = first + n * stripes.lane;
    for (let k = -Math.ceil(far / EVERY); k <= far / EVERY; k++) {
      const u = k * EVERY;
      const p = {...from(u, v), off: Math.hypot(u, v)};
      if ((!best || p.off < best.off) && free(p)) best = p;
    }
  }
  return best && {x: best.x, y: best.y, heading};
}
