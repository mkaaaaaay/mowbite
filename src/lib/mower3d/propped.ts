import {middleOf, points, range} from './glow';
import {chain, DEGREE, lerp, mixed, moved, placeBy, scaled, smooth, turnedY, type Matrix, type Vec3} from './matrix';
import {axlesOf} from './models';
import {BLUE, GREEN, RED} from './play';
import {frameOf, sizeOf} from './shows';
import {BLUE_LIGHT, flight, glider, GREEN_LIGHT, RED_LIGHT, ringOf, seen, since, standing, swell, type Moment, type Shot, type StageMower} from './stage';
import type {MowerOnStage, Picture, Thing, View} from './stageRenderer';
import {band, stand} from './stageShapes';

// What the steps with turning wheels or blade have in common: the mower's rear propped up on a stand, its front wheels on the
// floor, light round its wheels while they turn. Green only for what the mower says passed, red only while it says that the
// input of the part under way is on

// what the mower says of such a step
export interface Work {
  // it was started, so the mower is propped up
  up: boolean;
  runs: boolean;
  // the part under way
  part: string | null;
  // that one waits for an answer
  asks: boolean;
  // the input of that part is on
  input: boolean;
  failed: boolean;
  // how many parts passed
  done: number;
}

type Three = readonly [blue: Vec3, green: Vec3, red: Vec3];
const LIGHTS: Three = [BLUE_LIGHT, GREEN_LIGHT, RED_LIGHT];
// of the bands of light, and of what stands still in them
export const BANDS: Three = [[0.34, 0.68, 1], [0.27, 0.95, 0.52], [1, 0.27, 0.27]];
export const PALE: Vec3 = [0.9, 0.96, 1];

// how red and how green it all is right now
export interface Signs {
  red: number;
  green: number;
  // s since the input came and since a part passed, Infinity where neither did
  came: number;
  passed: number;
  light: Vec3;
  bands: Vec3;
  ink: string;
}
export function signals(): (work: Work, moment: Moment) => Signs {
  const turns = glider();
  const [pressed, counted] = [since(), since()];
  let [last, grew] = [0, false];
  return ({input, failed, done}, moment) => {
    const {dt, calm, saved} = moment;
    const [red] = turns.to([input ? 1 : 0], moment, input ? 0.06 : 0.2);
    const on = pressed(`${input}`, dt);
    const counts = counted(`${done}`, dt);
    if (counts === 0) grew = done > last;
    last = done;
    const passed = grew && !failed ? counts : Infinity;
    const green = saved !== null ? (calm ? 1 : smooth(0, 0.2, saved)) : calm ? 0 : smooth(0, 0.15, passed) * (1 - smooth(0.55, 0.9, passed));
    const of = ([a, b, c]: Three) => mixed(mixed(a, b, green), c, red);
    return {red, green, came: input ? on : Infinity, passed, light: of(LIGHTS), bands: of(BANDS), ink: red > 0.5 ? RED : green > 0.5 ? GREEN : BLUE};
  };
}

// how high the rear goes up, next to how big the mower is, and how long it takes (s)
const HIGH = 0.073;
const RISES = 0.95;
// where the stand is, ahead of the rear axle (m)
const STAND_AT = 0.055;
// the hologram that shows how it's propped up starts over after that long (s)
const AGAIN = 9;
// how fast the wheels turn (rad/s), and how far round the floor runs with them
const RATE = 1.75;
const ROUND = 0.5;

const SIDES = ['left', 'right'] as const;
export type Pair = readonly [left: number, right: number];
export const [STILL, AHEAD]: Pair[] = [[0, 0], [1, 1]];
interface More {
  // s until it's seen like that
  long?: number;
  // not propped up yet, a hologram shows how
  demo?: boolean;
  mower?: Partial<MowerOnStage>;
  things?: Thing[];
  picture?: Partial<Picture>;
}

export function propped({models}: StageMower) {
  const {parts} = models;
  const frame = frameOf(models);
  const size = sizeOf(frame);
  const {mid, big} = size;
  const front = axlesOf(models);
  // propped up by that share
  const held = (share: number): Matrix => {
    const high = share * HIGH * big;
    return chain(moved(0, 0, high), turnedY(Math.atan2(high, front)));
  };
  const low = Math.min(...points(parts.body).map(([x, y, z]) => (Math.abs(x - STAND_AT) < 0.05 && Math.abs(y) < 0.1 ? z : Infinity)));
  const foot = placeBy(held(1), [STAND_AT, 0, low]);
  const wheels = SIDES.map((side) => {
    const all = points(parts[side]);
    const [[right, left], [bottom, top]] = [range(all, 1), range(all, 2)];
    return {side, at: middleOf(all), r: (top - bottom) / 2, wide: Math.max(0.08, left - right)};
  });
  const [{r, wide}] = wheels;

  const fly = flight(1.5);
  const [rise, shows, turn] = [glider(RISES), glider(0.5), glider()];
  // s since the hologram shows it, how much it's propped up, how far the wheels turned (rad) and how fast they do (-1..1)
  let [waits, share]: number[] = [0, 0];
  let [turned, speed]: [Pair, Pair] = [STILL, STILL];
  return {
    frame,
    size,
    wheels,
    shapes: {
      stand: stand(foot[0], foot[2], Math.atan2(HIGH * big, front)),
      run: band(r + 0.015, wide * 0.73, {long: 2.18, tip: 0.3}),
      shine: band(r + 0.019, wide * 2.08, {long: 2.62, bright: 0.75, soft: true}),
      hoop: band(r + 0.013, 0.012),
      halo: band(r + 0.013, wide * 0.84, {bright: 0.6, soft: true}),
    },
    // how it's seen: how far off and ahead of its middle, in m of the Tron
    look: (yaw: number, pitch: number, far: number, ahead: number, high: number, side = 0): View => ({yaw, pitch, distance: far * big, target: [mid + ahead * big, side * big, high * big]}),
    // first in a picture: where the mower is now
    stands(up: boolean, moment: Moment): Matrix {
      [share] = rise.to([up ? 1 : 0], moment);
      return held(share);
    },
    // its front lifted that far off the floor (°), over the stand
    tipped: (hold: Matrix, angle: number): Matrix => chain(moved(foot[0], 0, foot[2]), turnedY(-angle * DEGREE), moved(-foot[0], 0, -foot[2]), hold),
    // the wheels go over to that speed
    drive(to: Pair, moment: Moment, long: number) {
      const [left, right] = turn.to(to, moment, long);
      speed = [left, right];
      if (!moment.calm) turned = [turned[0] + left * RATE * moment.dt, turned[1] + right * RATE * moment.dt];
      return {left: turned[0], right: turned[1]};
    },
    // the lights that run round them as they turn. shown: how much of it (0..1)
    turning(hold: Matrix, color: Vec3, shown = 1): Thing[] {
      return wheels.flatMap(({at}, i) =>
        [0, Math.PI].flatMap((half): Thing[] => {
          const model = chain(hold, moved(...at), turnedY(turned[i] + half + 0.6), scaled(speed[i] < 0 ? -1 : 1, 1, 1));
          const much = Math.abs(speed[i]) * shown;
          return [
            {mesh: 'run', model, as: 'light', tint: [...color, much]},
            {mesh: 'shine', model, as: 'light', tint: [...color, 0.8 * much]},
          ];
        }),
      );
    },
    // rings that stand still round both, wider by that share
    hoops(hold: Matrix, color: Vec3, shown: number, wider = 0): Thing[] {
      if (shown < 0.01) return [];
      const grown = scaled(1 + wider, 1, 1 + wider);
      return wheels.flatMap(({at: [x, y, z]}): Thing[] => [
        {mesh: 'halo', model: chain(hold, moved(x, y, z), grown), as: 'light', tint: [...color, 0.55 * shown]},
        ...[-1, 1].map((s): Thing => ({mesh: 'hoop', model: chain(hold, moved(x, y + s * wide * 0.45, z), grown), as: 'light', tint: [...color, shown]})),
      ]);
    },
    // the mower on its stand, or on the floor with a hologram that's propped up
    shoot({red, light, passed, came}: Signs, moment: Moment, look: View, {long, demo = false, ...more}: More): Shot {
      const {calm, dt} = moment;
      const [shown] = shows.to([demo ? 1 : 0], moment);
      waits = demo ? waits + dt : 0;
      const around = waits % AGAIN;
      const lifted = calm ? 1 : smooth(0.6, 1.8, around) * (1 - smooth(AGAIN - 0.5, AGAIN, around));
      const things: Thing[] = [];
      const model = moved(0, 0, 0);
      if (share > 0.005) things.push({mesh: 'stand', model, scan: share < 0.995 ? {way: [0, 0, 1], to: lerp(-0.01, 0.16, share), bright: 1} : undefined});
      if (shown > 0.01) things.push({mesh: 'stand', model, as: 'hologram', shown: 0.8 * shown * smooth(0, 0.3, lifted)});
      const [left, right] = turned;
      const shot = standing(moment, size, [passed, came]);
      return {
        picture: {
          ...shot.picture,
          ring: [ringOf(size) * lerp(1, 1.07, share), shot.picture.ring[1] + 0.5 * red, 0.9],
          color: light,
          flow: [((left + right) / 2) * r, ((right - left) / 2) * ROUND, (speed[0] + speed[1]) / 2, (speed[1] - speed[0]) / 2],
          ...more.picture,
          mower: {
            hold: held(share),
            raised: 0.75 * share,
            turned: {left, right},
            ghost: shown > 0.01 ? {hold: held(lifted), shown: 0.8 * shown * smooth(0.02, 0.3, lifted)} : undefined,
            ...more.mower,
          },
          things: [...things, ...(more.things ?? [])],
        },
        ...seen(fly(look, moment, long), moment),
      };
    },
  };
}
export type Propped = ReturnType<typeof propped>;
// the room its picture is made for, width by height
export const STAGE_ASPECT = 358 / 270;
// how it's seen once a step is over, still propped up
export const restOn = ({look}: Propped) => look(-0.62, 0.32, 1.42, 0, 0.16);
// how much wider a ring round a wheel is that long after it stood still (s), it closes round it
export const closes = (x: number) => 0.15 * swell(0.5, x);
