import {controlsOf, type Control} from './boards';
import {chain, clamp, lerp, moved, placeBy, smooth, TURN, type Matrix, type Vec3} from './matrix';
import {BLUE, burst, WHITE, type Pen, type Point} from './play';
import {AHEAD, closes, PALE, propped, restOn, signals, STAGE_ASPECT, STILL, type Signs, type Work} from './propped';
import {bow, glider, landed, sway, swell, type Moment, type StageMower, type StagePlay} from './stage';
import {wheelAt, type Picture, type Thing, type View} from './stageRenderer';
import {computer} from './stageShapes';

// What the wheels and the blade do once commands, the computer or the board's driver are gone: the mower doesn't say when it
// happens, so a hologram of it does it over and over. Points of light are the commands, from the computer over the board to what
// turns. Where the two are is only a picture on a mower whose own boards nobody measured

// what's gone: the blade is switched off, its commands stay away, the computer is silent, the board's driver has ended, or the
// last command stays on the board until its time is up
type Gone = 'off' | 'command' | 'computer' | 'driver' | 'setpoint';
export interface Loop {
  gone: Gone;
  // s it takes, and from when on that's gone and what turns stands still
  long: number;
  from: number;
  stands: number;
  // when the driver is back, it's let go of at the end
  back?: number;
}
const WHEELS: Record<'no_command' | 'silence' | 'driver_end' | 'setpoint', Loop & {view: readonly [number, number][]}> = {
  no_command: {gone: 'command', long: 3.4, from: 1.4, stands: 1.95, view: [[-2.3, 0.56], [-2.62, 0.62]]},
  silence: {gone: 'computer', long: 3.6, from: 1.4, stands: 2.1, view: [[-2.55, 0.56], [-2.2, 0.64]]},
  driver_end: {gone: 'driver', long: 4, from: 1.5, stands: 1.95, back: 3.1, view: [[-2.35, 0.62], [-2.68, 0.68]]},
  setpoint: {gone: 'setpoint', long: 5.6, from: 1.6, stands: 3.9, view: [[-2.3, 0.56], [-2.62, 0.64]]},
};
export type ChainName = keyof typeof WHEELS;

// s until the first of it begins
const LEAD = 0.7;
// how far into the loop it is after that long, below 0 before. with less motion: as it stands still
export const loopAt = ({long, stands}: Loop, x: number, calm: boolean) => (calm ? stands + 0.5 : x < LEAD ? x - LEAD : (x - LEAD) % long);
export const isOn = ({stands}: Loop, u: number) => u >= 0 && u < stands;
// shown from one to the other, in and out softly
const between = (from: number, to: number, u: number, into = 0.12, out = 0.25) => smooth(from, from + into, u) * (1 - smooth(to - out, to, u));
// how much it stands still there (0..1)
export const stillAt = ({stands, long}: Loop, u: number) => between(stands, long, u);

// a command every so often (s), how long it takes and how much of that to the board
const [EVERY, FLIES, TO_BOARD] = [0.24, 0.62, 0.36];
// the board stops by itself that long after the computer fell silent, and how long what it says takes
const [NOTICES, SAYS] = [0.35, 0.38];
// when the board stops what turns by itself, Infinity where it isn't the one to
const stopsAt = ({gone, from, stands}: Loop) => (gone === 'computer' ? from + NOTICES : gone === 'setpoint' ? stands - SAYS / 2 : Infinity);

// the computer, the board and the ways between them and to what turns. ends: of the mower, by: the board they hang on
export function commands({mower}: StageMower, nose: number, by: 'drive' | 'cutter', ends: readonly Vec3[]) {
  const {own, shapes, main, [by]: {thing: board, at: [x, y, z]}} = controlsOf(mower);
  const over: Vec3 = [x + (nose - x) / 2, y, z - 0.04];
  // (its own main board is the computer)
  const sends: Control = own ? main : {thing: {mesh: 'computer', model: moved(...over), alone: true}, at: over};
  const [glows, tinted] = own ? [0.75, 0.45] : [0.42, 0.12];
  const top = 0.02;
  const to: Vec3 = [x, y, z + top];
  const first = bow([sends.at[0], sends.at[1], sends.at[2] + top], to, 0.05);
  const ways = ends.map((end) => bow(to, end, 0.05));
  return {
    shapes: own ? shapes : {...shapes, computer: computer()},
    // where the board is, and the way to it from the computer
    board: to,
    first,
    things(hold: Matrix, loop: Loop, u: number, {light, bands}: Signs, shown: number, moment: Moment): Thing[] {
      if (shown < 0.01) return [];
      const awake = loop.gone === 'computer' ? 1 - 0.95 * between(loop.from, loop.long, u) : 1;
      const says = moment.calm ? 0 : swell(0.6, u - stopsAt(loop));
      const [sender, taker] = [sends.thing, board].map((t) => ({...t, model: chain(hold, t.model)}));
      // deep in the mower, its own are seen through everything
      const through = (t: Thing, much: number): Thing => ({...t, as: 'light', over: true, tint: [...bands, much * shown]});
      return [
        {...sender, tint: [0.4, 0.75, 1, tinted * awake], glow: [...light, shown * awake * (glows + sway(moment, 5, 0.08))]},
        {...taker, glow: [...light, shown * (0.42 + 0.35 * says)]},
        ...(own ? [through(sender, 0.42 * awake), through(taker, 0.34)] : []),
      ];
    },
    // x: s since the loop began
    over(pen: Pen, project: (p: Vec3) => Point, hold: Matrix, loop: Loop, x: number, ink: string, shown: number, {calm, time}: Moment) {
      if (shown < 0.01) return;
      const {gone, from: ends0, long, stands, back = long} = loop;
      const u = loopAt(loop, x, calm);
      const on = (way: (u: number) => Vec3) => (v: number) => project(placeBy(hold, way(v)));
      const [toBoard, toEnds] = [on(first), ways.map(on)];
      const line = (way: (u: number) => Point, a: number, b: number, much: number) =>
        pen.line(Array.from({length: 17}, (_, i) => way(lerp(a, b, i / 16))), ink, 2.6, Math.min(1, much * 1.5) * shown, 9);
      const away = between(ends0, long, u);
      const torn = gone === 'driver' ? between(ends0, back, u, 0.15, 0.35) : 0;
      if (torn > 0.01) {
        line(toBoard, 0, lerp(0.5, 0.2, torn), 0.55);
        line(toBoard, lerp(0.5, 0.8, torn), 1, 0.55);
      } else line(toBoard, 0, 1, gone === 'driver' ? 0.55 : lerp(0.55, 0.13, away));
      for (const way of toEnds) line(way, 0, 1, lerp(0.5, 0.2, gone === 'setpoint' ? between(stands, long, u) : away));
      if (gone === 'setpoint') {
        // its time runs out on the board
        const left = calm ? 0 : 1 - clamp((u - ends0 - 0.2) / (stands - ends0 - 0.2));
        const seen = between(ends0 + 0.1, stands, u, 0.15, 0.15) * shown;
        if (seen > 0.01) {
          pen.dot(toBoard(1), 4.6, WHITE, seen, ink);
          pen.ring(toBoard(1), 19, WHITE, 1.4, 0.25 * seen);
          pen.ring(toBoard(1), 19, ink, 6, 0.45 * seen, left);
          pen.ring(toBoard(1), 19, WHITE, 3, seen, left);
        }
      }
      if (calm) return;

      // the commands sent while there was something to send them
      const sends = (at: number) => {
        const v = loopAt(loop, at, false);
        return v < ends0 && (v >= 0 || gone !== 'off');
      };
      for (let i = Math.floor((x - FLIES) / EVERY) + 1; i * EVERY <= x; i++) {
        const flown = (x - i * EVERY) / FLIES;
        if (i < 0 || flown >= 1 || !sends(i * EVERY)) continue;
        const dot = (way: (u: number) => Point, v: number, tail: number) => {
          pen.line([way(Math.max(0, v - tail)), way(v)], ink, 6, 0.75 * shown, 14);
          pen.dot(way(v), 3.3, WHITE, shown, ink);
        };
        if (flown < TO_BOARD) dot(toBoard, flown / TO_BOARD, 0.14);
        else for (const way of toEnds) dot(way, (flown - TO_BOARD) / (1 - TO_BOARD), 0.1);
      }
      if (u < 0) return;
      // the board stops them itself
      const said = (u - stopsAt(loop)) / SAYS;
      if (said > 0 && said < 1) {
        pen.ring(toBoard(1), 8 + 34 * said, WHITE, 3.5 * (1 - said), (1 - said) * shown, 1, 0.6);
        for (const way of toEnds) {
          pen.line([way(Math.max(0, said - 0.25)), way(said)], WHITE, 4.5, 0.9 * shown, 14);
          pen.dot(way(said), 3.6, WHITE, shown, WHITE);
        }
      }
      if (gone === 'driver') {
        // it starts again
        const [cx, cy] = toBoard(0.5);
        const starts = between(ends0 + 0.35, back, u, 0.3, 0.2) * shown;
        if (starts > 0.01)
          for (const half of [0, TURN / 2]) {
            const arc = Array.from({length: 16}, (_, i): Point => {
              const a = time * 4 + half + i * 0.127;
              return [cx + 13 * Math.cos(a), cy + 13 * Math.sin(a)];
            });
            pen.line(arc, WHITE, 2.6, 0.9 * starts, 16);
          }
        burst(pen, [cx, cy], (u - back) / 0.6, BLUE, 40);
      }
    },
  };
}

// the whole mower as a hologram of which only the edges show, by how much of it is one (0..1). top: from there down
const [LOW, TOP] = [-0.13, 0.4];
export const asHologram = (much: number, top = TOP) => (much > 0.004 ? {built: {way: [0, 0, 1], to: lerp(top, LOW, much), bright: much < 0.996 ? 1 : 0}, into: true} as const : {});
// how long that takes (s)
export const TO_LIGHT = 0.8;

// its floor then: dimmer in the mirror, there's less to be seen
export const lessMirror = (much: number): Partial<Picture> => ({mirror: 0.55 * (1 - 0.6 * much)});

export function playChain(on: StageMower, name: ChainName): StagePlay<Work> {
  const all = propped(on);
  const {look, wheels, frame} = all;
  const loop = WHEELS[name];
  const way = commands(on, frame.nose, 'drive', wheels.map(({at: [x, y, z]}) => [x, y * 0.86, z]));
  const [signs, light, lines] = [signals(), glider(TO_LIGHT), glider(0.4)];
  const views = loop.view.map(([yaw, pitch]) => look(yaw, pitch, 1.24, -0.07, 0.15));
  // s since it runs, how much of the chain shows
  let [x, shown]: number[] = [0, 0];
  let [hold, sign]: [Matrix, Signs | null] = [moved(0, 0, 0), null];
  return {
    shapes: {...all.shapes, ...way.shapes},
    aspect: STAGE_ASPECT,
    shoot(work, moment) {
      const {calm, dt} = moment;
      const {runs} = work;
      x = runs ? x + dt : 0;
      sign = signs(work, moment);
      hold = all.stands(true, moment);
      const u = loopAt(loop, x, calm);
      const turns = runs && isOn(loop, u);
      const turned = all.drive(turns ? AHEAD : STILL, moment, turns ? 0.35 : 0.12);
      const [much] = light.to([runs ? 1 : 0], moment);
      [shown] = lines.to([runs ? 1 : 0], moment);
      const still = runs ? stillAt(loop, u) : 0;
      const [view, long]: [View, number] = runs ? (x < 1.6 && !calm ? [views[0], 1.6] : [views[1], 4.6]) : [restOn(all), 1.3];
      // without the driver they're held until they're let go of
      const wider = calm ? 0 : loop.gone === 'driver' ? 0.5 * (1 - landed(0, 0.35, u - loop.stands)) : closes(u - loop.stands);
      // the wheels stand out in the hologram
      const seen = 0.62 * clamp((much - 0.5) * 2);
      const out = wheels.map(({side}): Thing => ({mesh: side, model: chain(hold, wheelAt(on.models.parts[side].place, side, turned[side])), as: 'hologram', shown: seen}));
      return all.shoot(sign, moment, view, {
        long,
        mower: asHologram(much),
        picture: lessMirror(much),
        things: [...all.turning(hold, sign.bands, 1 - 0.25 * much), ...out, ...all.hoops(hold, PALE, still, wider), ...way.things(hold, loop, u, sign, shown, moment)],
      });
    },
    over(pen, project, _work, moment) {
      if (sign) way.over(pen, project, hold, loop, x, sign.ink, shown, moment);
    },
  };
}
