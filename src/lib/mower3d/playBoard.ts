import {controlsOf} from './boards';
import {chain, clamp, lerp, mixed, moved, placeBy, scaled, smooth, TURN, type Vec3} from './matrix';
import {BLUE, GREEN, WHITE, type Pen} from './play';
import {shapes} from './shapes';
import {frameOf, sizeOf} from './shows';
import {BLUE_LIGHT, bow, flight, glider, GREEN_LIGHT, inkOf, landed, lookedInto, restOf, ringOf, seen, since, standing, sway, swell, type StageMower, type StagePlay} from './stage';
import type {Glow, Picture, Thing} from './stageRenderer';

// The steps of the mower's board: it's switched on, then it checks what hangs on it. The hull turns to glass for both, what's
// inside is only a picture of it

// what the check is about, each with what the board says of it
const BOARD_PARTS = ['board', 'battery', 'motors', 'inputs'] as const;
export type BoardPart = (typeof BOARD_PARTS)[number];

// the battery's color, once it's right too
const [CELLS, CHARGED] = [[0.3, 0.6, 0.95, 0.9], [0.3, 0.9, 0.5, 0.9]] as const;

// how much the mower's own boards glow at least
const LIT = 0.35;

function insideOf({mower, models}: StageMower, frame: ReturnType<typeof frameOf>) {
  const {parts} = models;
  const {motor, bladeMotor, battery} = shapes(mower.disc);
  const {from, to} = mower.battery;
  const controls = controlsOf(mower);
  const {main, drive, cutter} = controls;
  return {
    controls,
    shapes: {...controls.shapes, battery, motor, bladeMotor},
    // the mower open that far (0..1), what's in it glowing each as its part does. charged: the battery is right
    opened(picture: Picture, clear: number, glows: Record<Exclude<BoardPart, 'inputs'>, Glow>, charged = false): Picture {
      const lit = ([r, g, b, much]: Glow): Glow => [r, g, b, Math.max(much, LIT * clear)];
      const things: Thing[] = [
        ...(controls.own
          ? [
              {...main.thing, glow: lit(glows.board)},
              {...drive.thing, glow: lit(glows.motors)},
              {...cutter.thing, glow: lit(glows.motors)},
            ]
          : [{...main.thing, glow: glows.board}]),
        {mesh: 'battery', model: chain(moved(...from), scaled(to[0] - from[0], to[1] - from[1], to[2] - from[2])), glow: glows.battery, tint: charged ? CHARGED : CELLS},
        {mesh: 'motor', model: parts.left.place, glow: glows.motors},
        {mesh: 'motor', model: parts.right.place, glow: glows.motors},
        {mesh: 'bladeMotor', model: moved(parts.blade.place[12], 0, 0), glow: glows.motors},
        {mesh: 'blade', model: parts.blade.place},
      ];
      return lookedInto(picture, frame, clear, things, true);
    },
  };
}

export interface HardwareShown {
  // MowBite OS restarts with its drivers
  runs: boolean;
  on: boolean;
}

// how bright the mower is switched off and while it's switched on (0..1)
const [OFF, STARTS] = [0.22, 0.5];

export function playHardware(on: StageMower): StagePlay<HardwareShown> {
  const frame = frameOf(on.models);
  const size = sizeOf(frame);
  const inside = insideOf(on, frame);
  const [glass, bright, lamps, arcs] = [glider(1), glider(1), glider(1.2), glider(0.5)];
  const fly = flight();
  let turning = 0;
  return {
    shapes: inside.shapes,
    shoot({runs, on: isOn}, moment) {
      const [clear] = glass.to([runs ? 1 : 0], moment);
      const [light] = bright.to([isOn ? 1 : runs ? STARTS : OFF], moment);
      const [lit] = lamps.to([isOn ? 1 : 0], moment);
      [turning] = arcs.to([runs ? 1 : 0], moment);
      const rest = restOf(size);
      const view = fly(runs ? {yaw: -0.95, pitch: 0.42, distance: 1.22 * size.big, target: [size.mid, 0, 0.14 * size.big]} : rest, moment, runs ? 1.6 : 1.2);
      const shot = standing(moment, size);
      const glow: Glow = [...BLUE_LIGHT, 0.1 * clear];
      const open = inside.opened(shot.picture, clear, {battery: glow, motors: glow, board: [...BLUE_LIGHT, clear * (0.5 + sway(moment, 5, 0.25))]});
      return {
        picture: {...open, mower: {...open.mower!, lit}, light, keyColor: mixed([0, 0, 0], open.keyColor, light)},
        ...seen(view, moment),
      };
    },
    // two arcs run round it, that it's under way is all they say
    over(pen, project, _shown, moment) {
      if (turning < 0.01) return;
      const r = ringOf(size) + 0.045;
      for (const half of [0, TURN / 2]) {
        const from = (moment.calm ? 0 : moment.time * 2.6) + half;
        const arc = Array.from({length: 26}, (_, i) => from + i * 0.045).map((a) => project([size.mid + r * Math.cos(a), r * Math.sin(a), 0]));
        for (const tail of [0, 7, 14, 20]) pen.line(arc.slice(tail), tail ? WHITE : inkOf(moment), 3.4, turning * (tail ? 0.32 : 0.4), 8);
      }
    },
  };
}

export interface BoardShown {
  // it's checked right now, or it was and something wasn't right: it's looked into for both
  runs: boolean;
  failed: boolean;
  // what the mower says is right
  good: Readonly<Record<BoardPart, boolean>>;
}

// once it passed the parts are seen that much longer (s), with less motion until the step goes on
const STAYS = 1.4;
// how it's looked into first and then slowly goes round to: the mower's own boards are seen from ahead
const FROM_BESIDE = [{yaw: -0.95, pitch: 0.62, far: 1.12}, {yaw: -1.55, pitch: 0.7, far: 1.12}];
const FROM_AHEAD = [{yaw: -0.85, pitch: 0.56, far: 1.12}, {yaw: -0.3, pitch: 0.66, far: 1.14}];

// a way from a board, later (s) where another one goes there first
interface Way {
  at: (u: number) => Vec3;
  late: number;
}
const AFTER = 0.35;

export function playBoard(on: StageMower): StagePlay<BoardShown> {
  const {mower, models} = on;
  const frame = frameOf(models);
  const size = sizeOf(frame);
  const inside = insideOf(on, frame);
  const wheel = (name: 'left' | 'right'): Vec3 => placeBy(models.parts[name].place, [0, 0, 0]);
  const {own, main, drive, cutter} = inside.controls;
  // from one of its boards on, which has its own way from the main one first
  const over = ({at: [x, y, z]}: typeof main): Vec3 => [x, y, z + 0.005];
  const from = (by: typeof main, ...ends: Vec3[]): Way[] =>
    by === main ? ends.map((to) => ({at: bow(over(main), to, 0.05), late: 0})) : [{at: bow(over(main), over(by), 0.05), late: 0}, ...ends.map((to) => ({at: bow(over(by), to, 0.05), late: AFTER}))];
  const to: Record<BoardPart, Way[]> = {
    board: [],
    battery: from(main, mower.place.battery),
    motors: [...from(drive, wheel('left'), wheel('right')), ...from(cutter, [models.parts.blade.place[12], 0, 0.11])],
    // (a mower without one is its own bumper)
    inputs: from(main, ...[0.6, -0.6].map((y): Vec3 => [frame.nose - (frame.bumper ? 0.03 : 0.07), y * frame.side, 0.12])),
  };
  const ways = BOARD_PARTS.flatMap((part) => to[part].map((way) => ({part, ...way})));
  const looks = own ? FROM_AHEAD : FROM_BESIDE;
  const [glass, fly] = [glider(1), flight()];
  const looked = since();
  const turns = BOARD_PARTS.map(() => ({turn: glider(0.25), change: since()}));
  // as in the last picture: how much of it is glass and for how long
  let [clear, spent] = [0, 0];

  return {
    shapes: inside.shapes,
    shoot({runs, failed, good}, moment) {
      const {dt, calm, saved} = moment;
      const into = runs || failed || (saved !== null && saved < (calm ? Infinity : STAYS));
      [clear] = glass.to([into ? 1 : 0], moment);
      spent = looked(`${into}`, dt);
      const {mid, big} = size;
      const near = !calm && spent < 1.6;
      const {yaw, pitch, far} = looks[near ? 0 : 1];
      const look = {yaw, pitch, distance: far * big, target: [mid, 0, 0.14 * big] as const};
      const view = into ? fly(look, moment, near ? 1.6 : 5) : fly(restOf(size), moment, 1.4);
      const glows = {} as Record<BoardPart, Glow>;
      BOARD_PARTS.forEach((part, i) => {
        const {turn, change} = turns[i];
        const [green] = turn.to([good[part] ? 1 : 0], moment);
        const flash = swell(0.9, change(`${good[part]}`, dt)) * green * (calm ? 0 : 1);
        const waits = 0.1 + (runs ? 0.02 + sway(moment, 4, 0.1) : 0);
        glows[part] = [...mixed(BLUE_LIGHT, GREEN_LIGHT, green), clear * clamp(lerp(waits, 0.55, green) + 0.45 * flash)];
      });
      const shot = standing(moment, size, runs ? [spent] : []);
      const open = inside.opened(shot.picture, clear, glows, good.battery);
      return {
        picture: {...open, mower: {...open.mower!, bumper: glows.inputs}},
        ...seen(view, moment),
      };
    },
    over(pen, project, {runs, good}, moment) {
      if (clear < 0.01) return;
      const {time, calm} = moment;
      ways.forEach(({part, at, late}, i) => {
        const starts = 0.9 + i * 0.12 + late;
        const grown = (calm ? 1 : landed(starts, starts + 0.6, spent)) * smooth(0.6, 1, clear);
        if (grown < 0.01) return;
        wire(pen, (u) => project(at(u * grown)), good[part] ? GREEN : BLUE, clear);
        // (what's asked for runs along it while nothing is known yet)
        const u = (time * 0.9 + i * 0.17) % 1;
        if (runs && !good[part] && !calm) pen.dot(project(at(u * grown)), 2.6, WHITE, Math.sin(u * Math.PI) * clear, BLUE);
      });
    },
  };
}

// a glowing line with a dot at its end
function wire(pen: Pen, at: (u: number) => [number, number], ink: string, alpha: number) {
  const line = Array.from({length: 19}, (_, i) => at(i / 18));
  pen.line(line, ink, 4, 0.45 * alpha, 12);
  pen.line(line, WHITE, 1.4, 0.85 * alpha);
  pen.dot(line[line.length - 1], 3.2, WHITE, alpha, ink);
}
