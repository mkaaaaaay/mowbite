import {DASH_RPM} from '../dashboard';
import {LEFT_ESC as LEFT, RIGHT_ESC as RIGHT, type Fact} from '../factRows';
import {MOWER_MODELS, sizesBody} from '../mowerBody';
import type {Vec3} from './matrix';
import type {Mower3d, PlaceName} from './mower';

// Where on a mower a value belongs, and which values stand round its small model on the dashboard

const MOTOR = 'om_mow_motor_temp';
const BATTERY = 'battery_temp';
export const TEMP_SENSOR = {blade: MOTOR, battery: BATTERY, left: LEFT, right: RIGHT} as const;

// what reaches up in the picture, from wherever it's looked at: its sizes as delivered
export const sizesOf = ({model}: Mower3d) => sizesBody(MOWER_MODELS.find((m) => m.key === model)!.sizes)!;
export function outlineOf(mower: Mower3d): Vec3[] {
  const {front, rear, width} = sizesOf(mower);
  return [-rear, front].flatMap((x) => [-width / 2, width / 2].flatMap((y): Vec3[] => [[x, y, 0], [x * 0.75, y / 2, mower.height]]));
}

// where a temperature is measured or a part is seen to (lib/stats), undefined for one that isn't to see
const PART_AT: Record<string, PlaceName> = {blade: 'knives', clean: 'underside', [MOTOR]: 'blade', [BATTERY]: 'battery', [LEFT]: 'left', [RIGHT]: 'right'};
export const placeOf = ({place, sensorAt}: Mower3d, key: string): Vec3 | undefined => (PART_AT[key] ? place[PART_AT[key]] : sensorAt?.[key]);

// the side of the picture next to the part, the upper place (0) or the lower one (1)
const SPOT: Record<string, ['left' | 'right', number]> = {[RIGHT]: ['left', 0], [MOTOR]: ['left', 1], [BATTERY]: ['right', 0], [LEFT]: ['right', 1]};
const PLACES = 4;

const IN_THE_MIDDLE = ['gps', 'speed', DASH_RPM];
const CORNERS = ['battery', 'wifi'];

interface Around {
  // the corners, from top to bottom
  left: Fact[];
  right: Fact[];
  gps?: Fact;
  speed?: Fact;
  rpm?: Fact;
  // what found no place stays in rows under the model
  facts: Fact[];
  temps: Fact[];
}

// facts and temps: what the status card shows. warnings get a place first, then the temperatures of its
// parts, then the others
export function aroundModel(facts: Fact[], temps: Fact[]): Around {
  const all = [...temps, ...facts.filter((f) => CORNERS.includes(f.key))];
  const rank = (f: Fact) => (f.warn ? 0 : SPOT[f.key] ? 1 : 2);
  const placed = [...all].sort((a, b) => rank(a) - rank(b)).slice(0, PLACES);
  const sides = {left: [] as Fact[], right: [] as Fact[]};
  for (const f of placed) if (SPOT[f.key]) sides[SPOT[f.key][0]].push(f);
  for (const f of placed) if (!SPOT[f.key]) (sides.left.length <= sides.right.length ? sides.left : sides.right).push(f);
  const row = (f: Fact) => SPOT[f.key]?.[1] ?? 0.5;
  for (const s of Object.values(sides)) s.sort((a, b) => row(a) - row(b));
  const rest = (list: Fact[]) => list.filter((f) => !placed.includes(f) && !IN_THE_MIDDLE.includes(f.key));
  const one = (key: string) => facts.find((f) => f.key === key);
  return {...sides, gps: one('gps'), speed: one('speed'), rpm: one(DASH_RPM), facts: rest(facts), temps: rest(temps)};
}

// labels at the edges of the 3D view: left and right by where their part is in the picture, on each side by its height so
// their lines don't cross. a single one stands over its part
interface Label {
  // its part in the picture and its own size (px)
  at: [number, number];
  width: number;
  height: number;
}
// top: the mower's in the picture
export function labelSpots(labels: Label[], width: number, height: number, top: number): [number, number][] {
  const out: [number, number][] = [];
  const middle = height / 2;
  if (labels.length === 1) {
    const [l] = labels;
    return [[Math.min(width - l.width - 12, Math.max(12, l.at[0] - l.width / 2)), Math.max(104, Math.min(l.at[1] - l.height - 50, middle - 120, top - l.height - 14))]];
  }
  const order = labels.map((_, i) => i).sort((a, b) => labels[a].at[0] - labels[b].at[0]);
  const half = Math.ceil(order.length / 2);
  const [first, last] = [Math.max(108, middle - 165), Math.min(height - 126, middle + 108)];
  [order.slice(0, half), order.slice(half)].forEach((side, right) => {
    side.sort((a, b) => labels[a].at[1] - labels[b].at[1]);
    side.forEach((i, row) => (out[i] = [right ? width - labels[i].width - 12 : 12, side.length > 1 ? first + (row * (last - first)) / (side.length - 1) : first]));
  });
  return out;
}
