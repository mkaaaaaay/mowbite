import {controlsOf} from './boards';
import {lifted, risingStation} from './garden';
import {chain, lerp, mixed, moved, TURN, turnedZ, type Vec3} from './matrix';
import {axlesOf} from './models';
import {riseOn} from './motion';
import {BANDS, STAGE_ASPECT} from './propped';
import {frameOf, sizeOf} from './shows';
import {arcsRound, flight, glider, inkOf, lightOf, lookedInto, restOf, ringOf, seen, since, standing, swell, sway, type Glider, type StageMower, type StagePlay} from './stage';
import type {Glow, Thing} from './stageRenderer';
import {band} from './stageShapes';

// The updates before the checks: a ring on the floor with a piece for each part that's installed, clockwise. A piece fills as
// far as the mower says and turns green once the mower has the part. While it restarts the hull is glass and two arcs run

export interface UpdatesShown {
  // share: how far it is (0..1)
  parts: readonly {id: string; share: number; done: boolean}[];
  runs: boolean;
  restarts: boolean;
  docked: boolean;
}

// where the first piece begins, and the gap between two (rad)
const BEGINS = TURN / 6;
const GAP = (7 / 360) * TURN;
// (m) the pieces, how much smaller than the ring of the stage they are, and the light round them
const [WIDE, WITHIN, HALO] = [0.034, 0.075, 0.15];
// so much bigger is the ring of the stage here
const WIDER = 1.2;
const STEPS = 240;
// (lights add up, a lighter green would turn to cyan)
const DONE: Vec3 = [0.03, 0.62, 0.24];

export function playUpdates({mower, models}: StageMower): StagePlay<UpdatesShown> {
  const frame = frameOf(models);
  const size = sizeOf(frame);
  const {mid, big} = size;
  const round = {mid, big: WIDER * big};
  const r = ringOf(round) - WITHIN;
  const axles = axlesOf(models);
  const {station, scanned} = risingStation(models);
  const rise = riseOn({x: 0, y: 0, turn: 0}, mower);
  const controls = controlsOf(mower);
  // one that drives in ahead has the station before it, it's seen from behind it then
  const side = mower.dock.backs ? 0 : -1.55;

  const [glass, arcs, docks, closes] = [glider(1), glider(0.5), glider(1), glider(0.6)];
  const fly = flight();
  const runsFor = since();
  // how far each piece is, it never goes back
  const pieces = new Map<string, {told: number; way: Glider; green: Glider; change: ReturnType<typeof since>}>();
  const pieceOf = (id: string) => {
    const own = pieces.get(id) ?? {told: 0, way: glider(0.8), green: glider(0.25), change: since()};
    pieces.set(id, own);
    return own;
  };
  let [clear, turning] = [0, 0];

  return {
    shapes: {
      ...controls.shapes,
      ...(station && {station}),
      piece: band(r, WIDE, {flat: true, steps: STEPS}),
      halo: band(r, HALO, {flat: true, soft: true, steps: STEPS}),
    },
    aspect: STAGE_ASPECT,
    shoot({parts, runs, restarts, docked}, moment) {
      const {calm, saved, dt} = moment;
      const passed = saved !== null;
      [clear] = glass.to([restarts ? 1 : 0], moment);
      [turning] = arcs.to([restarts ? 1 : 0], moment);
      const [there] = docks.to([docked && station ? 1 : 0], moment);
      const [closed] = closes.to([passed ? 1 : 0], moment);
      const began = runsFor(`${runs}`, dt);

      const onFloor: Thing[] = [];
      const long = TURN / Math.max(1, parts.length);
      const gap = GAP * (1 - closed);
      parts.forEach(({id, share, done}, i) => {
        const own = pieceOf(id);
        own.told = done ? 1 : Math.max(own.told, share);
        const [far] = own.way.to([own.told], moment);
        const [green] = own.green.to([done ? 1 : 0], moment);
        const stands = own.change(`${done}`, dt);
        const flash = done && !calm ? swell(0.7, stands) : 0;
        const model = chain(moved(mid, 0, 0.004), turnedZ(BEGINS - i * long - gap / 2));
        const color = mixed(BANDS[0], DONE, green);
        const light = (mesh: string, tint: Glow, share: number) => share > 0.002 && onFloor.push({mesh, model, as: 'light', tint, share});
        const whole = (long - gap) / TURN;
        light('piece', [...BANDS[0], 0.13 * (1 - green)], whole);
        light('piece', [...color, 0.95 + 0.4 * flash], whole * far);
        light('halo', [...color, 0.5 + 0.5 * flash], whole * far);
      });
      if (there > 0.005) onFloor.push({mesh: 'station', model: station!.place, scan: scanned(there)});

      const shot = standing(moment, round, runs ? [began] : []);
      const main: Thing = {...controls.main.thing, glow: [...lightOf(moment), clear * (0.35 + sway(moment, 5, 0.25))]};
      const open = lookedInto(shot.picture, frame, clear, [main, {mesh: 'blade', model: models.parts.blade.place}]);
      const rest = restOf(size);
      const above = (yaw: number) => ({yaw: yaw + side * there, pitch: 0.52, distance: 1.72 * big, target: [mid, 0, 0.06 * big] as const});
      const near = !calm && began < 1.8;
      const view = runs && !passed ? fly(above(near ? rest.yaw : rest.yaw - 0.63), moment, near ? 1.8 : 11) : fly({...rest, yaw: rest.yaw + side * there, distance: 1.62 * big}, moment);
      return {
        picture: {
          ...open,
          mower: {...open.mower!, hold: lifted({rear: rise.rear * there, front: rise.front * there}, axles), lit: lerp(1, 0.15, turning)},
          things: [...open.things, ...onFloor],
          mirror: open.mirror * lerp(1, 0.82, there),
        },
        ...seen(view, moment),
      };
    },
    over(pen, project, _shown, moment) {
      if (turning > 0.01) arcsRound(pen, project, round, moment, {ink: inkOf(moment), shown: turning});
    },
  };
}
