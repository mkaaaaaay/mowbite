import {dec} from '../i18n';
import {laid, lightsInto, soft, tile} from './garden';
import {chain, clamp, DEGREE, lerp, mixed, moved, smooth, turnedY, turnedZ, type Matrix} from './matrix';
import {WHITE} from './play';
import {asHologram} from './playChain';
import {BANDS, PALE, STAGE_ASPECT} from './propped';
import {FLOOR_SIZE} from './shaders';
import {frameOf, sizeOf} from './shows';
import {flight, glider, inkOf, restOf, ringOf, seen, since, standing, type StageMower, type StagePlay} from './stage';
import type {Thing, View} from './stageRenderer';
import type {Driven} from './stepKinds';

// How the mower drives: a hologram drives the number typed in over and over, the mower itself stays where it is. The ways
// are longer than the real ones, so that two numbers can be told apart

export interface DrivingShown {
  // null while none is typed in. value: within the bounds of its field
  typed: {name: Driven; value: number; min: number; max: number} | null;
}

// on the straight: where it begins, how far it goes (m), how fast (m/s)
const [BEGINS, FAR, PACE] = [-0.62, 1.16, 0.62];
// how long its braking is at the least and at the most of the field (m), and how hard it sets off (m/s²)
const BRAKES = [0.84, 0.16];
const SETS_OFF = [0.24, 1];
// a turn: how far round (rad), how long (s), and the share of that it gets faster or slower in
const [ROUND, TURNS] = [200 * DEGREE, 2.5];
const SHARES = [0.9, 0.15];
// s between two marks: close together means slow
const MARK = 0.19;
const MOST = 20;
// a drive starts over after that long, waits that long first and for the hologram to be there (s)
const [EVERY, WAITS, COMES] = [3.9, 0.35, 0.8];
// how far from its point it goes round, and the slope's dial (m)
const [ARC, DIAL] = [0.56, 0.72];

// how far it is on the straight that long after it began
function onStraight(name: 'deceleration' | 'ramp_linear', share: number, time: number): number {
  if (name === 'ramp_linear') {
    const a = lerp(SETS_OFF[0], SETS_OFF[1], share);
    const full = PACE / a;
    return Math.min(FAR, time < full ? (a * time * time) / 2 : PACE * (time - full / 2));
  }
  const way = lerp(BRAKES[0], BRAKES[1], share);
  const from = (FAR - way) / PACE;
  const slows = clamp(time - from, 0, (2 * way) / PACE);
  return time < from ? PACE * time : FAR - way + PACE * slows - (PACE * PACE * slows * slows) / (4 * way);
}
// how far it is round (0..1)
function onRound(name: 'ramp_angular' | 'turn_deceleration', share: number, time: number): number {
  const ramp = lerp(SHARES[0], SHARES[1], share);
  const begins = (u: number) => (u < ramp ? (u * u) / (2 * ramp) : u - ramp / 2) / (1 - ramp / 2);
  const u = clamp(time / TURNS);
  return name === 'ramp_angular' ? begins(u) : 1 - begins(1 - u);
}

export function playDriving({mower, models}: StageMower): StagePlay<DrivingShown> {
  const frame = frameOf(models);
  const size = sizeOf(frame);
  const {mid, big} = size;
  const {halfTrack} = mower;
  const r = models.parts.left.place[14];
  const wide = 2 * frame.side;
  const view = (yaw: number, pitch: number, far: number, x: number, z: number): View => ({yaw, pitch, distance: far * big, target: [x, 0, z]});
  const views: Record<Driven, View> = {
    deceleration: view(-1.15, 0.42, 2.55, 0, 0.04),
    ramp_linear: view(-1.15, 0.42, 2.55, 0, 0.04),
    ramp_angular: view(-0.75, 0.78, 2.15, 0.02, 0.02),
    turn_deceleration: view(-0.75, 0.78, 2.15, 0.02, 0.02),
    tilt_limit: view(-1.42, 0.16, 2, 0.14, 0.14),
  };
  const [light, grounds, leans, backs] = [glider(0.8), glider(1.2), glider(0.9), glider(0.3)];
  const fly = flight(1.3);
  const change = since();
  // as in the last picture: what's driven, how much of it shows, how far round it is (rad), how steep it leans (°)
  let [last, clear, shows, angle, tilt, round]: [DrivingShown['typed'], number, number, number, number, number] = [null, 0, 0, 0, 0, 0];
  let marks: number[] = [];

  return {
    shapes: {tile: tile(), soft: soft()},
    aspect: STAGE_ASPECT,
    shoot({typed: now}, moment) {
      const {calm, dt, saved} = moment;
      const typed = saved === null ? now : null;
      const spent = change(typed?.name ?? '', dt);
      last = typed ?? last;
      [clear] = light.to([typed ? 1 : 0], moment);
      const name = last?.name;
      const share = last ? (last.value - last.min) / (last.max - last.min || 1) : 0;
      const straight = name === 'deceleration' || name === 'ramp_linear' ? name : null;
      const turn = name === 'ramp_angular' || name === 'turn_deceleration' ? name : null;

      const around = spent === Infinity ? EVERY * 0.75 : Math.max(0, spent - COMES) % EVERY;
      const time = calm ? TURNS * 0.75 : Math.max(0, around - WAITS);
      const [engaged] = backs.to([typed ? 1 : 0], moment);
      shows = engaged * clear * (calm ? 1 : smooth(0, 0.25, around) * (1 - smooth(EVERY - 0.3, EVERY, around)));
      const x = straight ? (BEGINS + onStraight(straight, share, time)) * engaged * (clear > 0.5 ? 1 : 0) : 0;
      angle = turn ? ROUND * onRound(turn, share, time) * engaged : 0;
      const counts = Math.min(MOST, Math.floor(time / MARK));
      marks = last && (straight || turn) ? Array.from({length: counts + 1}, (_, i) => (straight ? BEGINS + onStraight(straight, share, i * MARK) : ROUND * onRound(turn!, share, i * MARK))) : [];
      // (the last ones of one that stands are all in the same place)
      marks = marks.filter((at, i) => !i || at - marks[i - 1] > 0.004);
      round = turn ? shows : 0;
      [tilt] = leans.to([typed?.name === 'tilt_limit' ? typed.value : 0], moment);

      const lean = turnedY(-tilt * DEGREE);
      const hold: Matrix = tilt > 0.05 ? lean : chain(moved(x, 0, 0), turnedZ(angle));
      const swings = (angle * halfTrack) / r;
      const things: Thing[] = [];
      const color = mixed(BANDS[0], BANDS[1], saved === null ? 0 : 1);
      const lit = lightsInto(things);
      if (straight) {
        for (const at of marks) {
          lit('tile', laid(at + frame.tail - 0.02, 0, 0.01, wide), PALE, 0.85 * shows);
          lit('soft', laid(at + frame.tail - 0.02, 0, wide, 0.07, Math.PI / 2, 0.002), color, 0.55 * shows);
        }
        for (const s of [-1, 1]) lit('soft', laid(0, s * halfTrack, 1.7, 0.05), color, 0.4 * clear);
      }
      if (tilt > 0.05) {
        const much = clamp(tilt / 5);
        const [from, to] = [frame.tail - 0.06, frame.nose + 0.14];
        const on = (x: number, y: number, long: number, wide: number, high: number) => chain(lean, laid(x, y, long, wide, 0, high));
        lit('tile', on((from + to) / 2, 0, to - from, wide + 0.08, -0.002), color, 0.22 * much);
        for (let i = 0; i <= 6; i++) lit('tile', on(lerp(from, to, i / 6), 0, 0.004, wide + 0.08, 0), color, 0.7 * much);
        for (const s of [-1, 1]) lit('tile', on((from + to) / 2, s * (wide / 2 + 0.04), to - from, 0.006, 0), PALE, 0.8 * much);
      }

      const shot = standing(moment, size);
      const [out] = grounds.to([typed ? 1 : 0], moment);
      const floor = lerp(FLOOR_SIZE, Math.max(FLOOR_SIZE, 1.75), out);
      return {
        picture: {
          ...shot.picture,
          mower: {
            hold,
            raised: clamp(tilt / 4),
            turned: {left: x / r - swings, right: x / r + swings},
            ...asHologram(clear, mower.height + 0.07),
            into: true,
          },
          things,
          center: [lerp(mid, 0.1, out), 0],
          ring: [lerp(ringOf(size), 0.92, out), shot.picture.ring[1], shot.picture.ring[2]],
          size: floor,
          stands: [x, 0, angle],
          mirror: shot.picture.mirror * (1 - 0.5 * out) * (1 - 0.8 * clamp(tilt / 4)),
        },
        ...seen(fly(typed ? views[typed.name] : restOf(size), moment), moment),
      };
    },
    over(pen, project, _shown, moment) {
      const ink = inkOf(moment);
      if (round > 0.01) {
        const at = (a: number, far = 0) => project([(ARC + far) * Math.cos(a), (ARC + far) * Math.sin(a), 0.004]);
        const line = (to: number) => Array.from({length: 41}, (_, i) => at((i / 40) * to));
        pen.line(line(ROUND), WHITE, 4, 0.14 * round);
        if (angle > 0.02) pen.line(line(angle), ink, 5, 0.9 * round, 14);
        for (const a of marks) pen.line([at(a, -0.03), at(a, 0.05)], WHITE, 2.4, 0.9 * round, 5);
        pen.dot(at(angle), 5.5, WHITE, round, ink);
      }
      if (tilt > 0.5) {
        const shown = smooth(0.5, 6, tilt);
        const from = frame.tail - 0.06;
        const at = (a: number, far: number) => project([from + far * Math.cos(a), -(wide / 2 + 0.07), far * Math.sin(a)]);
        const a = tilt * DEGREE;
        pen.line([at(0, 0), at(0, DIAL)], WHITE, 1.8, 0.6 * shown);
        pen.line([at(0, 0), at(a, DIAL)], ink, 3, 0.9 * shown, 10);
        pen.line(Array.from({length: 17}, (_, i) => at((i / 16) * a, DIAL - 0.1)), ink, 5, shown, 14);
        pen.text(`${dec(Math.round(tilt * 10) / 10)}°`, at(a / 2, DIAL + 0.1), 26, shown);
      }
    },
  };
}
