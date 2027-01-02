import {chain, mixed, moved, placeBy, scaled, type Matrix, type Vec3} from './matrix';
import type {Mower3d} from './mower';
import {arrows, burst, GREEN, RED, type Pen} from './play';
import {pressOf, type LiftName, type PressName} from './presses';
import {AHEAD, closes, propped, restOn, signals, STAGE_ASPECT, STILL, type Pair, type Propped, type Signs, type Work} from './propped';
import {glider, type Moment, type StageMower, type StagePlay} from './stage';
import type {Glow, MowerOnStage, Thing, View} from './stageRenderer';
import {spot} from './stageShapes';

// The steps that turn the wheels propped up: each way on its own, and stopped by the STOP button or the bumper. At the
// question which wheel turns both look the same and stand still, so nothing in the picture tells

export const ONE_WHEEL = 'one_wheel';
const WAYS: Record<string, Pair> = {forward: AHEAD, backward: [-1, -1], left: [-1, 1], right: [1, -1]};
// how long the wheels take to turn, to turn the other way and to stand once they're stopped (s)
const [STARTS, TURNS, STOPS] = [0.35, 0.5, 0.07];

export function playWheels(on: StageMower): StagePlay<Work> {
  const all = propped(on);
  const {look} = all;
  const [signs, asked] = [signals(), glider(0.5)];
  const viewOf = ({up, part}: Work): [View, number] => {
    if (!up) return [look(-0.88, 0.24, 1.46, 0, 0.17), 1.6];
    if (!part) return [restOn(all), 1.8];
    if (part === ONE_WHEEL) return [look(-Math.PI, 0.3, 1.26, -0.15, 0.17), 1.5];
    return WAYS[part]?.[0] === WAYS[part]?.[1] ? [look(-2.52, 0.46, 1.4, -0.09, 0.13), 1.6] : [look(-2.8, 0.6, 1.44, -0.09, 0.11), 3.8];
  };
  return {
    shapes: all.shapes,
    aspect: STAGE_ASPECT,
    shoot(work, moment) {
      const sign = signs(work, moment);
      const hold = all.stands(work.up, moment);
      const way = (work.part && WAYS[work.part]) || STILL;
      all.drive(way, moment, way === STILL ? STARTS : TURNS);
      const [asks] = asked.to([work.part === ONE_WHEEL ? 1 : 0], moment);
      const breath = moment.calm ? 1 : 0.55 + 0.45 * Math.sin(moment.time * 4.2);
      const [view, long] = viewOf(work);
      return all.shoot(sign, moment, view, {
        long,
        demo: !work.up,
        things: [...all.turning(hold, sign.bands), ...all.hoops(hold, sign.bands, asks * breath)],
      });
    },
    over() {},
  };
}

// what's pressed or lifted for a part, and its arrows
const PRESSES: Record<string, LiftName | PressName> = {stop: 'stop_top', bumper_left: 'bumper_left', bumper_right: 'bumper_right', bumper: 'bumper_right', lift: 'lift_front'};
export const pressName = (part: string | null) => (part ? PRESSES[part] : undefined);
const WAITING: Vec3 = [0.05, 0.28, 0.85];
export const CAME: Vec3 = [1, 0.05, 0.02];
export const RING_S = 0.75;
// the arrows next to those of the large picture
const SMALL = 0.72;

// the light round the STOP button, and at the nose of a mower without a bumper of its own (m)
const AT_STOP = 0.11;
export const AT_NOSE = 0.17;

// what's to be pressed or lifted glows and arrows point at it, red once the mower says it is
export function presses(all: Propped, mower: Mower3d) {
  const [waits, holds] = [glider(0.4), glider(0.2)];
  const pressAt = (name: LiftName | PressName) => pressOf(all.frame, mower, name);
  // of the last part with one, and how much shows of it and how far it's pressed in now
  let [name, shown, deep]: [LiftName | PressName | undefined, number, number] = [undefined, 0, 0];
  // the one that passed last, the next part has begun then
  let was: LiftName | PressName | undefined;
  return {
    shapes: {spot: spot()},
    on({part, asks, input}: Work, {red, passed}: Signs, moment: Moment, hold: Matrix): {mower?: Partial<MowerOnStage>; things?: Thing[]} {
      const now = pressName(part);
      if (passed === 0) was = name;
      if (now) name = now;
      [shown] = waits.to([now && !asks && !input ? 1 : 0], moment, now && !input ? 0.6 : 0.15);
      [deep] = holds.to([input ? 1 : 0], moment, input ? 0.1 : 0.25);
      if (!name) return {};
      const press = pressAt(name);
      const breath = moment.calm ? 0.8 : 0.62 + 0.38 * Math.sin(moment.time * 5);
      const glow: Glow = [...mixed(WAITING, CAME, red), Math.max(red, shown * breath)];
      const far = deep * press.deep;
      const lit = (r: number): Thing => ({mesh: 'spot', model: chain(hold, moved(...press.at), scaled(r, r, r)), as: 'light', over: true, tint: [glow[0], glow[1], glow[2], 0.9 * glow[3]]});
      if (press.part === 'stop') return {mower: {stop: glow, press: {stop: far, bumper: 0}}, things: [lit(AT_STOP)]};
      if (press.part === 'bumper') return {mower: {bumper: glow, press: {stop: 0, bumper: far}}, things: all.frame.bumper ? [] : [lit(AT_NOSE)]};
      return {};
    },
    over(pen: Pen, project: (p: Vec3) => [number, number], hold: Matrix, {came, passed}: Signs, {time, calm}: Moment) {
      if (!name) return;
      const press = pressAt(name);
      const [from, to, at] = [press.from, press.to, press.at].map((p) => project(placeBy(hold, p)));
      if (shown > 0.01) arrows(pen, from, to, {time, calm, shown, big: SMALL});
      if (calm) return;
      const ring = (x: number, color: string, wide: number, to = at) => burst(pen, to, x / RING_S, color, wide, 0.7);
      ring(came, RED, 80);
      ring(came - 0.2, RED, 105);
      ring(passed, GREEN, 80, was ? project(placeBy(hold, pressAt(was).at)) : at);
    },
  };
}

export function playStopMoving(on: StageMower): StagePlay<Work> {
  const all = propped(on);
  const {look, frame, size} = all;
  const press = presses(all, on.mower);
  const signs = signals();
  // the STOP button from the end it's nearer to
  const stopYaw = frame.stop[0] > size.mid ? 1.18 : 2.1;
  const viewOf = (part: string | null): [View, number] => {
    if (part === 'stop') return [look(stopYaw, 0.46, 1.3, -0.02, 0.18), 1.5];
    const side = part === 'bumper_left' ? 1 : part === 'bumper_right' ? -1 : 0;
    return side ? [look(side * 0.86, 0.42, 1.32, 0.09, 0.15, side * 0.03), 1.4] : [restOn(all), 1.4];
  };
  let [hold, sign]: [Matrix, Signs | null] = [moved(0, 0, 0), null];
  return {
    shapes: {...all.shapes, ...press.shapes},
    aspect: STAGE_ASPECT,
    shoot(work, moment) {
      sign = signs(work, moment);
      hold = all.stands(true, moment);
      const turns = !!work.part && !work.asks && !work.input;
      all.drive(turns ? AHEAD : STILL, moment, turns ? STARTS : STOPS);
      const [view, long] = viewOf(work.part);
      const {mower, things = []} = press.on(work, sign, moment, hold);
      return all.shoot(sign, moment, view, {
        long,
        mower,
        things: [...things, ...all.turning(hold, sign.bands), ...all.hoops(hold, sign.bands, sign.red, moment.calm ? 0 : closes(sign.came))],
      });
    },
    over(pen, project, _work, moment) {
      if (sign) press.over(pen, project, hold, sign, moment);
    },
  };
}
