import {edgeOf, points, range} from './glow';
import {chain, clamp, moved, placeBy, scaled, smooth, type Matrix, type Vec3} from './matrix';
import {arrows, burst, GREEN, RED, WHITE, wire, type Pen, type Point} from './play';
import {batteryIn, CELLS} from './playBoard';
import {commands, lessMirror, type Loop} from './playChain';
import {presses, pressName, RING_S} from './playWheels';
import type {ReleaseShown} from './playRelease';
import {pressOf} from './presses';
import {propped, restOn, signals, STAGE_ASPECT, type Propped, type Signs, type Work} from './propped';
import {shapes} from './shapes';
import {demoAt} from './shows';
import {arcsRound, AT_HOME, bow, glassOf, glider, GREEN_LIGHT, landed, since, sway, swell, type Moment, type StageMower, type StagePlay} from './stage';
import type {Glow, MowerOnStage, Thing, View} from './stageRenderer';
import {spot} from './stageShapes';
import {HELD, type Checked} from './stepKinds';

// The steps only the measurement of a board's firmware has: its link, how it holds its inputs and the release at the end. Red
// only while the mower says that an input is on, green only for what it says passed. What it doesn't say is shown over and over

// s the parts are still seen once it passed, with less motion until the step goes on
const STAYS = 1.4;
const staysOpen = ({saved, calm}: Moment) => saved !== null && (calm || saved < STAYS);
// the boards of a mower nothing is gone from
const STEADY: Loop = {gone: 'command', long: 1, from: 1, stands: 1};
const HUB = [0.2, 0.27, 0.4, 0.92] as const;
// the light round the STOP button (m)
const ROUND_STOP = 0.17;

// where what's measured is in the mower (m), the board itself is where they all go to
function placesOf({models}: StageMower, {frame, wheels}: Propped): Record<Checked, Vec3[]> {
  const {stop, nose, side, bumper} = frame;
  const {blade, frontLeft, frontRight} = models.parts;
  return {
    stop: [[stop[0], stop[1], stop[2] - 0.02]],
    lift: [frontLeft, frontRight].map(({place}) => placeBy(place, [0, 0, 0])),
    bumper: [0.6, -0.6].map((y) => [nose - (bumper ? 0.03 : 0.07), y * side, 0.12]),
    board: [],
    wheels: wheels.map(({at: [x, y, z]}) => [x, y * 0.86, z]),
    blade: [[blade.place[12], blade.place[13], 0.11]],
  };
}

// the mower propped up with its hull of glass, its battery, its boards and the motor of its blade in it
function opened(on: StageMower, all: Propped) {
  const {mower, models} = on;
  const [x, y] = models.parts.blade.place.slice(12, 14);
  const {battery, bladeMotor} = shapes(mower.disc);
  const way = commands(on, all.frame.nose, 'drive', []);
  const {stop} = all.frame;
  const [under] = range(points(models.parts.stop), 2);
  return {
    way,
    shapes: {...all.shapes, ...way.shapes, battery, bladeMotor, spot: spot()},
    seen: (clear: number): Partial<MowerOnStage> => ({glass: glassOf(all.frame, clear), stopStays: true, edge: all.frame.bumper ? undefined : edgeOf(mower)}),
    // blade: how its motor glows, passed: how much green light is round the STOP button, itself it stays red
    things: (hold: Matrix, sign: Signs, clear: number, moment: Moment, blade: Glow, passed: number): Thing[] =>
      clear < 0.01
        ? []
        : [
            ...way.things(hold, STEADY, 0, sign, clear, moment),
            {mesh: 'battery', model: chain(hold, batteryIn(mower)), alone: true, tint: CELLS, glow: [...sign.light, 0.1 * clear]},
            {mesh: 'bladeMotor', model: chain(hold, moved(x, y, 0)), alone: true, tint: HUB, glow: blade},
            {mesh: 'spot', model: chain(hold, moved(stop[0], stop[1], under), scaled(ROUND_STOP, ROUND_STOP, 1)), as: 'light', inside: true, tint: [...GREEN_LIGHT, passed]},
          ],
  };
}

export function playLink(on: StageMower): StagePlay<Work> {
  const all = propped(on);
  const {look} = all;
  const inside = opened(on, all);
  const {board, first} = inside.way;
  const ways = [...Object.values(placesOf(on, all)).flat(), on.mower.place.battery].map((at) => bow(at, board, 0.04));
  const [signs, glass, looked] = [signals(), glider(0.9), since()];
  let [clear, spent]: number[] = [0, 0];
  let [hold, sign]: [Matrix, Signs | null] = [AT_HOME, null];
  const viewOf = (up: boolean, into: boolean, near: boolean): [View, number] => {
    if (!up) return [look(-0.88, 0.24, 1.46, 0, 0.17), 1.6];
    if (!into) return [restOn(all), 1.3];
    return near ? [look(-0.95, 0.62, 1.24, 0, 0.15), 1.6] : [look(-1.5, 0.7, 1.24, 0, 0.15), 5];
  };
  return {
    shapes: inside.shapes,
    aspect: STAGE_ASPECT,
    shoot(work, moment) {
      const {up, runs} = work;
      const into = runs || staysOpen(moment);
      sign = signs(work, moment);
      hold = all.stands(up, moment);
      [clear] = glass.to([into ? 1 : 0], moment);
      spent = looked(`${into}`, moment.dt);
      const glow: Glow = [...sign.light, clear * (0.4 + sway(moment, 4, 0.08))];
      const [view, long] = viewOf(up, into, !moment.calm && spent < 1.6);
      return all.shoot(sign, moment, view, {
        long,
        demo: !up,
        mower: clear > 0.01 ? {...inside.seen(clear), wheels: glow, fronts: glow, bumper: glow, stop: [...sign.light, glow[3] * (1 - sign.green)]} : undefined,
        things: inside.things(hold, sign, clear, moment, glow, clear * sign.green),
        picture: lessMirror(clear),
      });
    },
    over(pen, project, {runs}, moment) {
      if (!sign || clear < 0.01) return;
      const {time, calm} = moment;
      const {ink} = sign;
      const shown = smooth(0.5, 1, clear);
      const on = (way: (u: number) => Vec3) => (u: number) => project(placeBy(hold, way(u)));
      // it says something and is asked again: there and back
      const message = (way: (u: number) => Point, begins: number) => {
        const u = begins % 2;
        pen.dot(way(u < 1 ? u : 2 - u), 2.8, WHITE, Math.sin((u % 1) * Math.PI) * shown, ink);
      };
      const talks = runs && !calm && spent > 1.4;
      ways.forEach((way, i) => {
        const grown = calm ? 1 : landed(0.6 + i * 0.1, 1.2 + i * 0.1, spent);
        wire(pen, (u) => on(way)(1 - (1 - u) * grown), ink, 0.6 * shown);
        if (talks) [0, 1].forEach((half) => message(on(way), time * 0.9 + i * 0.29 + half));
      });
      // (from the board to the computer it runs the other way round)
      const toComputer = on((u) => first(1 - u));
      wire(pen, toComputer, ink, shown);
      if (talks) for (let i = 0; i < 4; i++) message(toComputer, time * 1.6 + i / 2);
    },
  };
}

// how far the front is lifted (°), and how long a short press is shown pressed in (s)
const LIFT = 9;
const SHORT = 0.45;
// the ring round an input the board holds, and the clears that bounce off it: the first one, one every so often, how long each
// comes in and goes back (s)
const HOLDS = {r: 27, from: 0.4};
const CLEARS = {first: 0.9, every: 0.6, comes: 0.4, goes: 0.3, far: 78};

export function playLatch(on: StageMower): StagePlay<Work> {
  const all = propped(on);
  const {look, frame, size} = all;
  const press = presses(all, on.mower);
  const signs = signals();
  const [lifts, ghost, rings, lets] = [glider(0.7), glider(0.4), glider(0.3), glider(0.25)];
  const looked = since();
  const stopYaw = frame.stop[0] > size.mid ? 1.18 : 2.1;
  const views: Record<string, View> = {
    stop: look(stopYaw, 0.46, 1.3, -0.02, 0.18),
    bumper_left: look(0.86, 0.42, 1.32, 0.09, 0.15, 0.03),
    bumper_right: look(-0.86, 0.42, 1.32, 0.09, 0.15, -0.03),
    lift: look(-1.32, 0.24, 1.38, 0.03, 0.19),
  };
  // what the ring is round, how much shows of it and of the arrows out of it
  let at: {part: string; mode: string} | undefined;
  let [ringed, out]: number[] = [0, 0];
  let [hold, sign]: [Matrix, Signs | null] = [AT_HOME, null];
  return {
    shapes: {...all.shapes, ...press.shapes},
    aspect: STAGE_ASPECT,
    shoot(work, moment) {
      const {part, input} = work;
      const now = part && Object.hasOwn(HELD, part) ? HELD[part] : undefined;
      if (now) at = now;
      const shows = looked(part ?? '', moment.dt);
      const frees = now?.mode === 'release';
      const lift = now?.part === 'lift';
      sign = signs(work, moment);
      const stands = all.stands(true, moment);
      const [lifted] = lifts.to([lift && input && !frees ? 1 : 0], moment);
      hold = all.tipped(stands, LIFT * lifted);
      // (the board holds only the STOP button and the lift)
      [ringed] = rings.to([input && now && !now.part.startsWith('bumper') && (moment.calm || sign.came > HOLDS.from) ? 1 : 0], moment, input ? 0.3 : 0.12);
      [out] = lets.to([frees ? 1 : 0], moment);
      const [helps] = ghost.to([lift && !frees && !input ? 1 : 0], moment);
      const pressed = press.on({...work, part: now?.part ?? null, asks: frees || input, input: input && (now?.mode === 'press' || (now?.mode === 'short' && sign.came < SHORT))}, sign, moment, hold);
      return all.shoot(sign, moment, (now && views[now.part]) || restOn(all), {
        long: 1.4,
        mower: {
          hold,
          ...(helps > 0.01 && {ghost: {hold: all.tipped(stands, LIFT * (moment.calm ? 1 : demoAt('front_up', Math.min(shows, 1e6)).done)), shown: 0.8 * helps, into: true}}),
          ...pressed.mower,
        },
        things: pressed.things,
      });
    },
    over(pen, project, _work, moment) {
      if (!sign) return;
      press.over(pen, project, hold, sign, moment);
      const name = pressName(at?.part ?? null);
      if (!at || !name) return;
      const {from, to, at: spot} = pressOf(frame, on.mower, name);
      const where = (p: Vec3) => project(placeBy(hold, p));
      if (out > 0.01 && at.mode === 'release') arrows(pen, where(to), where(from), {time: moment.time, calm: moment.calm, shown: out, big: 0.72});
      if (ringed < 0.01) return;
      const center = where(spot);
      pen.ring(center, HOLDS.r, RED, 7, 0.35 * ringed, 1, 0.7);
      pen.ring(center, HOLDS.r, WHITE, 2.6, 0.9 * ringed, 1, 0.7);
      if (at.mode === 'press' && !moment.calm) bounces(pen, center, sign.came - CLEARS.first, ringed);
    },
  };
}
// clears that come in to the ring and bounce off it, x: s since the first one
function bounces(pen: Pen, at: Point, x: number, shown: number) {
  if (x < 0) return;
  const {every, comes, goes, far} = CLEARS;
  const u = x % every;
  if (u < comes) pen.ring(at, far + (HOLDS.r - far) * (u / comes), WHITE, 3, (u / comes) * shown, 1, 0.7);
  // (the one before is still on its way back)
  const back = (u + (u < comes ? every : 0) - comes) / goes;
  if (back < 1 && (u >= comes || x > every)) pen.ring(at, HOLDS.r + 23 * back, RED, 3 * (1 - back), (1 - back) * shown, 1, 0.7);
}

const AT_REST: Work = {up: true, runs: false, part: null, asks: false, input: false, failed: false, done: 0};
// s until the first one lights up, from one to the next, and until they run into the board after the last
const [FIRST, NEXT, FLOWS] = [1, 0.5, 0.6];

export function playMeasured(on: StageMower): StagePlay<ReleaseShown> {
  const all = propped(on);
  const {look, size} = all;
  const inside = opened(on, all);
  const {board} = inside.way;
  const places = placesOf(on, all);
  const [signs, glass, arcs] = [signals(), glider(0.9), glider(0.5)];
  // s since it's looked into
  let [time, clear, turning] = [0, 0, 0];
  let [hold, sign]: [Matrix, Signs | null] = [AT_HOME, null];
  const since = (i: number) => time - FIRST - i * NEXT;
  return {
    shapes: inside.shapes,
    aspect: STAGE_ASPECT,
    shoot({passed, restarts}, moment) {
      const {calm, dt, saved} = moment;
      const into = restarts || staysOpen(moment) || (saved === null && passed.length > 0);
      time = calm ? Infinity : into ? time + dt : clear > 0.01 ? time : 0;
      sign = signs(AT_REST, moment);
      hold = all.stands(true, moment);
      [clear] = glass.to([into ? 1 : 0], moment);
      [turning] = arcs.to([restarts ? 1 : 0], moment);
      const lit = (name: Checked): Glow | undefined => {
        const i = passed.indexOf(name);
        const much = i < 0 ? 0 : clear * (calm ? 1 : smooth(0, 0.25, since(i)));
        return much > 0.01 ? [...GREEN_LIGHT, much * (0.55 + 0.35 * (calm ? 0 : swell(0.7, since(i))))] : undefined;
      };
      const mower: Partial<MowerOnStage> = {...inside.seen(clear), fronts: lit('lift'), bumper: lit('bumper'), wheels: lit('wheels')};
      const own = lit('board');
      // (the board is green once its link passed, it all once the release did)
      const boards = own ? {...sign, light: GREEN_LIGHT} : sign;
      const [view, long]: [View, number] = !into ? [restOn(all), 1.4] : !calm && time < 1.6 ? [look(-0.95, 0.58, 1.26, 0, 0.15), 1.6] : [look(-1.35, 0.58, 1.26, 0, 0.15), 6];
      return all.shoot(sign, moment, view, {
        long,
        mower,
        things: inside.things(hold, boards, clear, moment, lit('blade') ?? [...sign.light, 0.05 * clear], lit('stop')?.[3] ?? 0),
        picture: lessMirror(clear),
      });
    },
    over(pen, project, {passed, restarts}, moment) {
      if (!sign || clear < 0.01) return;
      const {calm, saved} = moment;
      const flows = time - FIRST - passed.length * NEXT - FLOWS;
      passed.forEach((name, i) =>
        places[name].forEach((place, k) => {
          const x = since(i);
          const way = bow(place, board, 0.04);
          const on = (u: number) => project(placeBy(hold, way(u)));
          const grown = calm ? 1 : smooth(0.1, 0.7, x);
          if (grown > 0.01) wire(pen, (u) => on(u * grown), GREEN, 0.6 * clear);
          if (calm) return;
          burst(pen, on(0), x / RING_S, GREEN, 46, 0.7);
          if (flows < 0 || saved !== null || restarts) return;
          for (const late of [0, 0.33, 0.66]) {
            const u = (flows * 0.9 + late + k * 0.15) % 1;
            pen.dot(on(u), 3, WHITE, Math.sin(u * Math.PI) * clear * clamp(flows / 0.3), GREEN);
          }
        }),
      );
      if (turning > 0.01) arcsRound(pen, project, size, moment, {ink: sign.ink, shown: turning});
    },
  };
}
