import {chain, clamp, moved, placeBy, turnBy, turnedY, turnedZ, TURN, type Matrix, type Vec3} from './matrix';
import type {Part} from './models';
import type {Mower3d} from './mower';
import {box, turned, type Corner} from './shapes';
import {smallDisc} from './tron/smallDisc';

// What's on the setup's stage besides the mower: its blade disc in each size, the antenna, a stand, bands of light and a mower
// out of nothing but its sizes. All in m

const flat = (part: Part, i: number) => Math.hypot(part.at(i)[0], part.at(i)[1]);

// the blade disc that big across: the small one by its own shape, any other out of the model's, the blades with their screws
// moved in or out, the pan narrower or wider
export function discOf(part: Part, {hub, blades, of, small}: NonNullable<Mower3d['discs']>, across: number): Corner[] {
  if (Math.abs(across - small) < 1e-6) return smallDisc(part, across);
  const corners = Array.from(part.order);
  const lookOf = (i: number) => part.materials[part.material[i]];
  const isBlade = (i: number) => flat(part, i) > blades && of.includes(lookOf(i).name ?? '');
  const tip = corners.reduce((a, i) => (flat(part, i) > flat(part, a) ? i : a));
  const pan = Math.max(...corners.map((i) => (isBlade(i) ? 0 : flat(part, i))));
  const out = across / 2 - flat(part, tip);
  // (three of them, evenly round it)
  const third = TURN / 3;
  const first = Math.atan2(part.at(tip)[1], part.at(tip)[0]);
  return corners.map((i) => {
    const [x, y, z] = part.at(i);
    const r = Math.hypot(x, y);
    let at: Vec3 = [x, y, z];
    if (isBlade(i)) {
      const way = first + Math.round((Math.atan2(y, x) - first) / third) * third;
      at = [x + out * Math.cos(way), y + out * Math.sin(way), z];
    } else if (r > hub) {
      const f = (hub + ((r - hub) * (pan + out - hub)) / (pan - hub)) / r;
      at = [x * f, y * f, z];
    }
    const {color, rough, kind} = lookOf(i);
    return {at, normal: part.normal(i), color, rough, kind};
  });
}

// a GPS antenna, its foot at the point it stands on
export const ANTENNA_HIGH = 0.049;
export const ANTENNA_TINT = [0.4, 0.75, 1, 0.12] as const;
export const antenna = (): Corner[] =>
  turned([[0, 0.019], [0.001, 0.02], [0.008, 0.02], [0.01, 0.022], [0.018, 0.022], [0.021, 0.0205], [0.044, 0.0205], [0.046, 0.0212], [0.0485, 0.0198], [ANTENNA_HIGH, 0.0185], [ANTENNA_HIGH, 0]], 40, [0.62, 0.64, 0.68], 0.32);

// a mower's board with what's on it, lying flat round the point it's placed at. only a picture of one
const CHIP: Vec3 = [0.03, 0.03, 0.04];
export const board = (): Corner[] => [
  ...box([-0.062, -0.045, 0], [0.062, 0.045, 0.004], [0.02, 0.16, 0.12], 0.45),
  ...box([-0.02, -0.02, 0.004], [0.02, 0.02, 0.012], CHIP, 0.3),
  ...box([0.032, -0.034, 0.004], [0.05, 0.034, 0.014], [0.55, 0.58, 0.62], 0.3, 'metal'),
  ...box([-0.052, 0.012, 0.004], [-0.032, 0.034, 0.01], CHIP, 0.3),
  ...box([-0.052, -0.034, 0.004], [-0.032, -0.012, 0.01], CHIP, 0.3),
];

// the computer over that board, its ribs up. only a picture of one too
export const computer = (): Corner[] => [
  ...box([-0.045, -0.04, 0], [0.045, 0.04, 0.012], [0.05, 0.055, 0.07], 0.35),
  ...Array.from({length: 7}, (_, i) => box([-0.041, -0.036 + i * 0.0112, 0.012], [0.041, -0.0315 + i * 0.0112, 0.028], [0.16, 0.18, 0.22], 0.3, 'metal')).flat(),
];

export const placed = (corners: Corner[], m: Matrix): Corner[] => corners.map((c) => ({...c, at: placeBy(m, c.at), normal: turnBy(m, c.normal)}));
// a bar from one point to another, that wide and high
function bar(from: Vec3, to: Vec3, thick: number, color: Vec3): Corner[] {
  const [x, y, z] = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const far = Math.hypot(x, y);
  const turns = chain(turnedZ(Math.atan2(y, x)), turnedY(-Math.atan2(z, far)));
  return placed(box([0, -thick / 2, -thick / 2], [Math.hypot(far, z), thick / 2, thick / 2], color, 0.35, 'metal'), chain(moved(...from), turns));
}
// a stand under the rear of a mower: a beam on four legs. x: where it stands, high: its upper edge, tilt: how that's turned
// with the mower on it (rad)
const [STEEL, RUBBER]: Vec3[] = [[0.1, 0.115, 0.15], [0.018, 0.02, 0.025]];
export function stand(x: number, high: number, tilt: number): Corner[] {
  const beam = [...box([-0.03, -0.105, -0.01], [0.03, 0.105, 0], RUBBER, 0.9), ...box([-0.024, -0.112, -0.028], [0.024, 0.112, -0.01], STEEL, 0.35, 'metal')];
  const legs = [-1, 1].flatMap((y) => [
    ...[-1, 1].flatMap((v) => {
      const foot = [x + v * 0.062, y * 0.108] as const;
      return [...bar([x + v * 0.014, y * 0.086, high - 0.022], [...foot, 0.01], 0.017, STEEL), ...box([foot[0] - 0.017, foot[1] - 0.015, 0], [foot[0] + 0.017, foot[1] + 0.015, 0.01], RUBBER, 0.85)];
    }),
    ...bar([x - 0.05, y * 0.103, 0.036], [x + 0.05, y * 0.103, 0.036], 0.01, STEEL),
  ]);
  return [...placed(beam, chain(moved(x, 0, high), turnedY(tilt))), ...legs];
}

interface Band {
  // how far round it goes (rad), a whole ring without
  long?: number;
  // how far its tip stands out ahead (rad)
  tip?: number;
  bright?: number;
  // fading to both sides
  soft?: boolean;
  // lying flat round z, not on a wheel round y
  flat?: boolean;
  steps?: number;
}
// a band of light round an axle, that far from it and that wide: bright at its head (ahead of the axle's top), dark at its end
const BAND_STEPS = 44;
export function band(r: number, wide: number, {long, tip = 0, bright = 1, soft = false, flat = false, steps = BAND_STEPS}: Band = {}): Corner[] {
  const at = (a: number, side: number): Vec3 => (flat ? [(r + side) * Math.cos(a), (r + side) * Math.sin(a), 0] : [r * Math.sin(a), side, r * Math.cos(a)]);
  const corner = (a: number, side: number, v: number): Corner => ({at: at(a, side), normal: [0, 0, 1], color: [v, v, v], rough: 1});
  // across it at a share of its length
  const row = (u: number) => {
    const half = (wide / 2) * (long ? 0.25 + 0.75 * (1 - u) : 1);
    const v = bright * (long ? (1 - u) ** 1.7 : 1);
    const a = -u * (long ?? TURN);
    return soft ? [corner(a, -half, 0), corner(a, 0, v), corner(a, half, 0)] : [corner(a, -half, v), corner(a, half, v)];
  };
  const out: Corner[] = [];
  for (let i = 0; i < steps; i++) {
    const [p, q] = [row(i / steps), row((i + 1) / steps)];
    for (let k = 0; k + 1 < p.length; k++) out.push(p[k], p[k + 1], q[k + 1], p[k], q[k + 1], q[k]);
  }
  if (tip) out.push(corner(0, -wide, bright), corner(0, wide, bright), corner(tip, 0, bright));
  return out;
}

// a round spot of light lying flat, 1 m in radius and bright in its middle
export const spot = (): Corner[] => {
  const shares = [0, 0.12, 0.25, 0.45, 0.7, 1];
  const corner = (u: number, a: number): Corner => ({at: [u * Math.cos(a), u * Math.sin(a), 0], normal: [0, 0, 1], color: [(1 - u) ** 2, (1 - u) ** 2, (1 - u) ** 2], rough: 1});
  return shares.slice(1).flatMap((to, k) =>
    Array.from({length: 36}, (_, i) => {
      const [a, b] = [(i / 36) * TURN, ((i + 1) / 36) * TURN];
      const [p, q, r, s] = [corner(shares[k], a), corner(to, a), corner(to, b), corner(shares[k], b)];
      return [p, q, r, p, r, s];
    }).flat(),
  );
};

// a GPS station of one's own: a foot, a pole and the antenna on it, up to there
export const MAST_HIGH = 0.472;
export const mast = (): Corner[] => [
  ...turned([[0, 0.075], [0.018, 0.06], [0.018, 0]], 28, [0.12, 0.13, 0.16], 0.4),
  ...turned([[0.018, 0.011], [0.438, 0.011]], 28, [0.5, 0.53, 0.58], 0.3),
  ...turned([[0.438, 0], [0.438, 0.052], [MAST_HIGH, 0.046], [MAST_HIGH, 0]], 28, [0.78, 0.8, 0.84], 0.35),
];

const TIRE: Vec3 = [0.035, 0.037, 0.045];
const TREAD: Vec3 = [0.05, 0.053, 0.062];
const across = ([x, y, z]: Vec3): Vec3 => [x, z, y];
const TREADS = 22;

// a wheel on its axle, that big and wide
export function wheelOf(r: number, wide: number): Corner[] {
  const out = [
    ...turned([[-wide / 2, r * 0.62], [-wide / 2, r * 0.94], [-wide * 0.3, r], [wide * 0.3, r], [wide / 2, r * 0.94], [wide / 2, r * 0.62]], 44, TIRE, 0.75, across),
    ...turned([[-wide * 0.42, 0], [-wide * 0.42, r * 0.2], [-wide * 0.3, r * 0.64], [wide * 0.3, r * 0.64], [wide * 0.42, r * 0.2], [wide * 0.42, 0]], 44, [0.42, 0.46, 0.54], 0.3, across, 'metal'),
  ];
  const [far, side, half] = [r * 1.035, wide * 0.42, r * 0.045];
  for (let i = 0; i < TREADS; i++) {
    const a = (i / TREADS) * TURN;
    const round = ([x, y, z]: Vec3): Vec3 => [x * Math.cos(a) - z * Math.sin(a), y, x * Math.sin(a) + z * Math.cos(a)];
    const face = (normal: Vec3, corners: Vec3[]) => {
      const [p, q, s, t] = corners.map((at): Corner => ({at: round(at), normal: round(normal), color: TREAD, rough: 0.7}));
      out.push(p, q, s, p, s, t);
    };
    face([1, 0, 0], [[far, -side, -half], [far, side, -half], [far, side, half], [far, -side, half]]);
    for (const s of [-1, 1]) face([0, 0, s], [[far, -side, s * half], [far, side, s * half], [r * 0.95, side, s * half], [r * 0.95, -side, s * half]]);
  }
  return out;
}

// a blade disc 1 m across
export function anyDisc(): Corner[] {
  const out = turned([[0, 0], [0, 0.4], [0.012, 0.42], [0.024, 0.41], [0.03, 0.16], [0.05, 0.14], [0.05, 0]], 60, [0.5, 0.53, 0.58], 0.28, undefined, 'metal');
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TURN + 0.4;
    for (const up of [1, -1]) {
      const [p, q, r, s] = [[0.36, -0.032], [0.5, -0.026], [0.5, 0.026], [0.36, 0.032]].map(([x, y]): Corner => ({
        at: [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), 0.012 + up * 0.004],
        normal: [0, 0, up],
        color: [0.8, 0.84, 0.9],
        rough: 0.2,
        kind: 'metal',
      }));
      out.push(p, q, r, p, r, s);
    }
  }
  return out;
}

// how high a body of its sizes alone is, from there up
export const BODY_FROM = 0.055;
export const BODY_TO = 0.25;
// that body 1 m long and wide, from its rear end ahead: rounded, narrower and lower to the front
function bodyAt(u: number, v: number): Vec3 {
  const s = -Math.cos(u * Math.PI);
  const x = Math.sign(s) * Math.abs(s) ** 0.9;
  const ahead = clamp((x + 1) / 2);
  const wide = 0.5 * Math.max(0, 1 - Math.abs(x) ** 3.4) ** (1 / 3.4) * (1 - 0.16 * ahead ** 3);
  const high = (BODY_TO - BODY_FROM) * Math.sqrt(Math.max(0, 1 - Math.abs(x) ** 4.2)) * (1 - 0.28 * ahead ** 1.4);
  const a = (v - 0.5) * Math.PI;
  return [ahead, wide * Math.sign(a) * Math.abs(Math.sin(a)) ** 0.55, BODY_FROM + high * Math.abs(Math.cos(a)) ** 0.62];
}
const [LONG, ROUND] = [46, 40];
export function bodyOfLight(): Corner[] {
  const near = 0.004;
  const corner = (u: number, v: number): Corner => {
    const between = (a: Vec3, b: Vec3) => a.map((x, i) => x - b[i]);
    const a = between(bodyAt(clamp(u + near), v), bodyAt(clamp(u - near), v));
    const b = between(bodyAt(u, clamp(v + near)), bodyAt(u, clamp(v - near)));
    const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const at = bodyAt(u, v);
    // (outwards from its middle)
    const out = n[0] * (at[0] - 0.5) + n[1] * at[1] + n[2] * (at[2] - BODY_FROM);
    const long = (Math.hypot(...n) || 1) * (out < 0 ? -1 : 1);
    return {at, normal: [n[0] / long, n[1] / long, n[2] / long], color: [0.2, 0.4, 0.8], rough: 0.2};
  };
  const all = Array.from({length: LONG + 1}, (_, i) => Array.from({length: ROUND + 1}, (_, j) => corner(clamp(i / LONG, near, 1 - near), j / ROUND)));
  const out: Corner[] = [];
  for (let i = 0; i < LONG; i++)
    for (let j = 0; j < ROUND; j++) {
      const [p, q, r, s] = [all[i][j], all[i + 1][j], all[i + 1][j + 1], all[i][j + 1]];
      out.push(p, q, r, p, r, s);
    }
  return out;
}

// every triangle's corners in the order that makes the side its normals point to the front one
export function faced(corners: Corner[]): Corner[] {
  const out: Corner[] = [];
  for (let i = 0; i + 2 < corners.length; i += 3) {
    const [a, b, c] = [corners[i], corners[i + 1], corners[i + 2]];
    const [u, v] = [b, c].map((p) => p.at.map((x, k) => x - a.at[k]));
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const same = n.reduce((sum, x, k) => sum + x * (a.normal[k] + b.normal[k] + c.normal[k]), 0);
    out.push(a, ...(same < 0 ? [c, b] : [b, c]));
  }
  return out;
}

// how high a mower's body is over a point, smoothed. (a grid of the highest points once for each body, then only looked up)
const CELLS = 48;
const HALF = 0.6;
type Heights = (x: number, y: number) => number;
const known = new WeakMap<Part, Heights>();
export function heightsOf(body: Part): Heights {
  const heights = known.get(body) ?? gridOf(body);
  known.set(body, heights);
  return heights;
}
function gridOf(body: Part): Heights {
  const cell = (v: number) => clamp(Math.floor(((v + HALF) / (2 * HALF)) * CELLS), 0, CELLS - 1);
  const top = new Float32Array(CELLS * CELLS);
  const STEPS = 6;
  for (let i = 0; i < body.order.length; i += 3) {
    const [a, b, c] = [body.at(body.order[i]), body.at(body.order[i + 1]), body.at(body.order[i + 2])];
    for (let u = 0; u <= STEPS; u++)
      for (let v = 0; u + v <= STEPS; v++) {
        const [f, g, h] = [u / STEPS, v / STEPS, 1 - (u + v) / STEPS];
        const at = cell(a[0] * f + b[0] * g + c[0] * h) * CELLS + cell(a[1] * f + b[1] * g + c[1] * h);
        top[at] = Math.max(top[at], a[2] * f + b[2] * g + c[2] * h);
      }
  }
  // (beside the body at half its height)
  const high = (x: number, y: number) => top[cell(x) * CELLS + cell(y)] || 0.2;
  return (x, y) => {
    let sum = 0;
    for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) sum += Math.max(0.12, high(x + i * 0.012, y + j * 0.012));
    return Math.max(sum / 25, high(x, y) - 0.004);
  };
}
