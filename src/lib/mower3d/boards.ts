import {chain, moved, TURN, turnedX, turnedY, turnedZ, type Matrix, type Vec3} from './matrix';
import type {Board, BoardName, Boards, Mower3d} from './mower';
import {box, turned, type Corner} from './shapes';
import type {Thing} from './stageRenderer';
import {board, placed} from './stageShapes';

// The boards in a mower and its GPS antenna: the Tron's by photos of them, on the others a single one that's only a picture

type Look = readonly [color: Vec3, rough: number, kind?: Corner['kind']];
const BOARD: Look = [[0.015, 0.15, 0.085], 0.5];
const STEEL: Look = [[0.52, 0.54, 0.57], 0.3, 'metal'];
const BRIGHT: Look = [[0.8, 0.82, 0.85], 0.2, 'metal'];
const SILVER: Look = [[0.62, 0.64, 0.66], 0.28, 'metal'];
const PALE: Look = [[0.6, 0.62, 0.52], 0.5];
const DARK: Look = [[0.03, 0.03, 0.035], 0.4];
const GRAY: Look = [[0.2, 0.2, 0.21], 0.4];
const CREAM: Look = [[0.72, 0.68, 0.56], 0.55];
const WHITE: Look = [[0.66, 0.66, 0.62], 0.5];
const ORANGE: Look = [[0.75, 0.38, 0.03], 0.45];
const TEAL: Look = [[0.02, 0.1, 0.07], 0.3];
const BROWN: Look = [[0.35, 0.25, 0.16], 0.45];

// all in mm, from the upper left corner of the side with the parts on it
type Spot = readonly [across: number, down: number];
type Area = readonly [left: number, right: number, top: number, bottom: number];
type Round = readonly [look: Look, r: number, from: number, to: number, ...at: Spot[]];
interface Layout {
  // its corners round it, a rectangle without
  edge?: readonly Spot[];
  // the parts by their look and how high they are
  blocks: readonly (readonly [look: Look, high: number, ...Area[]])[];
  // capacitors lying on it
  lying?: readonly (readonly [look: Look, ...Area[]])[];
  // round ones from one height to another
  rounds?: readonly Round[];
  // rows of small parts: where they begin, how many of them across and down
  small: readonly (readonly [left: number, top: number, across: number, down: number])[];
}
const THICK = 1.6;

const MAIN: Layout = {
  blocks: [
    [STEEL, 4, [16.8, 88.2, 9.6, 105.1]],
    [STEEL, 2.6, [67.7, 100.8, 106.2, 134.3]],
    [STEEL, 2, [4.7, 15.8, 69.9, 82.2], [4.7, 16.8, 104.1, 116.5]],
    [STEEL, 6, [8.9, 12.4, 21.2, 30.8]],
    [DARK, 13, [14.7, 34.6, 130.2, 141.1]],
    [CREAM, 10, [35.2, 52, 130.2, 141.1]],
    [CREAM, 7, [98.7, 107.1, 34.2, 47.9], [98.7, 107.1, 23.3, 32.9], [98.7, 107.1, 8.2, 18.5], [5.2, 15.8, -1.4, 8.2], [75.6, 105, -2.7, 6.9]],
    [CREAM, 3, [53.6, 71.9, -1.1, 4.8], [17.9, 50.9, 0.7, 6.9]],
  ],
  rounds: [[STEEL, 5, THICK, 9.1, [30.4, 121.9]], [STEEL, 3.6, THICK, 3.6, [99.2, 63]]],
  small: [[88.4, 44.5, 3, 4], [88.4, 21.9, 3, 3], [0.7, 46.6, 4, 3], [0.7, 92.5, 4, 2], [38.5, 113.7, 4, 3]],
};
// three times the same for the three phases of a motor, on both sides
const PHASES = [68, 77, 86];
const DRIVE: Layout = {
  edge: [[0, 0], [176, 0], [176, 80], [150, 80], [150, 92], [0, 92]],
  blocks: [
    [DARK, 1.6, [103, 117, 32, 46]],
    [DARK, 9, [19, 41, 2, 20]],
    [DARK, 1, ...PHASES.flatMap((v): Area[] => [[142, 148, v - 2, v + 2], [131, 136, v - 2.5, v + 2.5], [42, 48, v - 2, v + 2], [51, 56, v - 2.5, v + 2.5]])],
    [GRAY, 5, [77, 85, 19, 27], [77, 85, 29, 37]],
    [WHITE, 11, [160, 176, 70, 79]],
    [WHITE, 10, [-10, 10, 44, 62], [-6, 20, 75, 86]],
    [WHITE, 8, [-8, 5, 5, 30], [-10, 9, 33, 42], [141, 154, -2, 6]],
    [CREAM, 8, [166, 173, 10, 46], [88, 99, -2, 6], [106, 118, -2, 6], [124, 136, -2, 6]],
  ],
  lying: [[STEEL, [62.5, 77.5, 59.5, 72.5], [75.5, 86.5, 79, 89], [94.5, 105.5, 81, 91], [9, 19, 55, 65]]],
  small: [[60, 50, 5, 4], [125, 56, 5, 3], [148, 52, 5, 3], [92, 30, 3, 5], [48, 14, 4, 4]],
};
const CUTTER: Layout = {
  edge: [[0, 17], [34, 0], [93, 0], [126, 19], [126, 82], [0, 82]],
  blocks: [
    [WHITE, 10, [44.5, 62, 5, 18]],
    [WHITE, 7, [4.6, 12, 28, 41.5], [4.6, 12, 43, 52], [4, 11.5, 57, 68], [18.6, 24.7, 50, 62], [115, 121.7, 28, 39.7], [115, 121.7, 43, 54], [115, 121.7, 60, 71]],
    [WHITE, 6, [42.5, 52.7, 70.6, 76.7], [72.5, 87.8, 72, 79], [107, 116, 74, 80]],
    [DARK, 15, [60, 77.6, 24, 43]],
    [DARK, 9, [69.5, 87, 10, 18.5]],
    [DARK, 1.7, [31, 44.5, 45, 60], [21.6, 30.5, 36, 43]],
    [GRAY, 4, [32, 39, 8.5, 15], [39, 45, 1, 6]],
    [ORANGE, 8, [95, 107, 17, 25]],
  ],
  lying: [[TEAL, [44.8, 57.2, 32, 67], [77.8, 90.2, 32, 67]]],
  small: [[18, 30, 2, 4], [20, 66, 5, 2], [56, 48, 3, 4], [92, 32, 4, 3], [95, 50, 4, 4], [62, 62, 3, 3], [100, 66, 3, 2], [30, 22, 4, 3]],
};
const RTK: Layout = {
  blocks: [
    [STEEL, 3, [14.5, 42, 2, 19]],
    [DARK, 2.6, [77.5, 93, 43.5, 55]],
    [DARK, 1.8, [34.5, 43, 41.5, 49.5], [54.5, 61, 37, 41.5], [48, 51.5, 58, 64]],
    [GRAY, 5, [82, 91, 13, 21], [64, 73, 4, 12]],
    [GRAY, 3.6, [64.5, 71.1, 28.5, 35.5], [45.9, 52.5, 28.5, 35.5], [26.3, 32.9, 28.5, 35.5]],
    [CREAM, 8, [55.5, 75, 53.5, 63.5]],
    [WHITE, 7, [31, 45, 58, 67]],
  ],
  rounds: [[DARK, 1.8, 5.2, 8.2, [67.8, 32], [49.2, 32], [29.6, 32]], [DARK, 2.7, THICK, 3.6, [86.6, 4.8], [86.3, 63.4], [9, 2.5], [9, 63.5]]],
  small: [[81.8, 24, 3, 5], [79.7, 38, 4, 1], [56.6, 17, 5, 2], [48.8, 10, 3, 4], [56.6, 50, 5, 1], [47.9, 45, 2, 3], [24.5, 32.5, 6, 1], [6.6, 25, 5, 2], [6.8, 50, 3, 2], [5, 20, 1, 4]],
};
const LAYOUTS = {main: MAIN, drive: DRIVE, cutter: CUTTER, rtk: RTK};

// the antenna's discs one on the other, with the points on them
const GNSS_HIGH = 11.4;
const AROUND = 66;
const dots = (count: number, r: number): Spot[] => Array.from({length: count}, (_, i) => [AROUND + r * Math.cos((i / count) * TURN), AROUND + r * Math.sin((i / count) * TURN)]);
const GNSS: readonly Round[] = [
  [DARK, AROUND, 0, 4, [AROUND, AROUND]],
  [SILVER, 53, 4, 10, [AROUND, AROUND]],
  [PALE, 28.5, 10, 10.4, [AROUND, AROUND]],
  [BRIGHT, 3.8, 10.4, 11.8, ...dots(4, 19.5)],
  [BRIGHT, 2.6, 10, GNSS_HIGH, ...dots(8, 49.5)],
];

const MM = 0.001;
// a point of one that big (m): x is down on it, y across and z out of it
type At = (across: number, down: number, high: number) => Vec3;
const pointOn = ([wide, long]: Board['size']): At => (across, down, high) => [down * MM - long / 2, across * MM - wide / 2, high * MM];

const roundsOn = (at: At, rounds: readonly Round[]) =>
  rounds.flatMap(([[color, rough, kind], r, from, to, ...all]) => {
    const one = turned([[from * MM, r * MM], [to * MM, r * MM], [to * MM, 0]], r > 20 ? 48 : 20, color, rough, undefined, kind);
    return all.flatMap(([across, down]) => placed(one, moved(...at(across, down, 0))));
  });

function slab(at: At, edge: readonly Spot[], [color, rough]: Look): Corner[] {
  const middle = [0, 1].map((k) => (Math.min(...edge.map((p) => p[k])) + Math.max(...edge.map((p) => p[k]))) / 2);
  const face = (normal: Vec3, ...all: Vec3[]) => all.map((p): Corner => ({at: p, normal, color, rough}));
  return edge.flatMap(([a, d], i) => {
    const [b, e] = edge[(i + 1) % edge.length];
    const far = Math.hypot(b - a, e - d);
    const [p, q, r, s] = [at(a, d, 0), at(b, e, 0), at(b, e, THICK), at(a, d, THICK)];
    return [
      ...face([0, 0, 1], at(middle[0], middle[1], THICK), r, s),
      ...face([0, 0, -1], at(middle[0], middle[1], 0), p, q),
      ...face([(a - b) / far, (e - d) / far, 0], p, q, r, p, r, s),
    ];
  });
}

function laidOut(size: Board['size'], {edge, blocks, lying = [], rounds = [], small}: Layout): Corner[] {
  const at = pointOn(size);
  const block = ([left, right, top, bottom]: Area, high: number, [color, rough, kind]: Look) => box(at(left, top, THICK), at(right, bottom, THICK + high), color, rough, kind);
  const [wide, long] = size.map((v) => v / MM);
  return [
    ...slab(at, edge ?? [[0, 0], [wide, 0], [wide, long], [0, long]], BOARD),
    ...blocks.flatMap(([look, high, ...areas]) => areas.flatMap((area) => block(area, high, look))),
    ...lying.flatMap(([[color, rough, kind], ...areas]) =>
      areas.flatMap(([left, right, top, bottom]) => {
        const [x, y] = [bottom - top, right - left];
        const [r, half] = [Math.min(x, y) / 2, (Math.max(x, y) / 2) * MM];
        const one = turned([[-half, 0], [-half, r * MM], [half, r * MM], [half, 0]], 18, color, rough, undefined, kind);
        return placed(one, chain(moved(...at((left + right) / 2, (top + bottom) / 2, THICK + r)), x > y ? turnedY(TURN / 4) : turnedX(-TURN / 4)));
      }),
    ),
    ...roundsOn(at, rounds),
    ...small.flatMap(([left, top, across, down]) =>
      Array.from({length: across * down}, (_, i) => {
        const [x, y] = [left + (i % across) * 3.6, top + Math.floor(i / across) * 3.8];
        return block([x, x + 1.6, y, y + 2.4], 0.9, i % 3 ? DARK : BROWN);
      }).flat(),
    ),
  ];
}

// the mower's own boards, null where nobody measured them
export const ownBoards = ({board}: Mower3d): Boards | null => ('main' in board ? board : null);
export const shapeOf = (boards: Boards, name: BoardName): Corner[] => (name === 'gnss' ? roundsOn(pointOn(boards.gnss.size), GNSS) : laidOut(boards[name].size, LAYOUTS[name]));

const TINT = [0.4, 0.75, 1, 0.15] as const;
const placeOn = ({at, tilt = 0, stands}: Board): Matrix => chain(moved(...at), stands ? turnedY(TURN / 4) : chain(turnedY(tilt), turnedZ(TURN / 2)));
export const thingOf = (boards: Boards, name: BoardName): Thing => ({mesh: name, model: placeOn(boards[name]), alone: true, tint: TINT});
// where on top of the antenna the signals arrive
export const topOf = ({gnss}: Boards): Vec3 => [gnss.at[0], gnss.at[1], gnss.at[2] + GNSS_HIGH * MM];

// What the commands go through: the main board, then the one of the drives or of the blade. all the same one on a mower whose
// own nobody measured
const CONTROLS = ['main', 'drive', 'cutter'] as const;
export interface Control {
  thing: Thing;
  at: Vec3;
}
type Each<T> = Record<(typeof CONTROLS)[number], T>;
const each = <T>(of: (name: (typeof CONTROLS)[number]) => T) => Object.fromEntries(CONTROLS.map((name) => [name, of(name)])) as Each<T>;
export function controlsOf({board: at}: Mower3d): Each<Control> & {own: boolean; shapes: Record<string, Corner[]>} {
  if ('main' in at) return {own: true, shapes: each((name) => shapeOf(at, name)), ...each((name) => ({thing: thingOf(at, name), at: at[name].at}))};
  const only: Control = {thing: {mesh: 'board', model: moved(...at), alone: true, tint: TINT}, at};
  return {own: false, shapes: {board: board()}, ...each(() => only)};
}
