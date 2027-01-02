import {controlsOf} from './boards';
import {edgeOf} from './glow';
import {chain, clamp, moved, placeBy, smooth, type Vec3} from './matrix';
import {burst, GREEN} from './play';
import {asHologram} from './playChain';
import {STAGE_ASPECT} from './propped';
import {RING_S} from './playWheels';
import {shapes} from './shapes';
import {frameOf, sizeOf} from './shows';
import {arcsRound, AT_HOME, flight, glider, GREEN_LIGHT, inkOf, restOf, seen, standing, swell, type StageMower, type StagePlay} from './stage';
import type {Glow, Thing} from './stageRenderer';
import type {Checked} from './stepKinds';

// The step that releases the mower: it turns to light and what was checked lights up in it one after the other, only what
// the mower says passed. While MowBite OS restarts two arcs run round it, released it stands there as it is

export interface ReleaseShown {
  passed: readonly Checked[];
  // MowBite OS restarts for it
  restarts: boolean;
}

// s until the first one lights up, and from one to the next
const [FIRST, NEXT] = [1, 0.36];
const TINT = [0.1, 0.35, 0.2, 0.5] as const;
const SIDES = ['left', 'right'] as const;
const FRONTS = ['frontLeft', 'frontRight'] as const;

export function playRelease(on: StageMower): StagePlay<ReleaseShown> {
  const {mower, models} = on;
  const {parts, rollers} = models;
  const frame = frameOf(models);
  const size = sizeOf(frame);
  const {mid, big} = size;
  const controls = controlsOf(mower);
  const blade = parts.blade.place[12];
  const middle = (name: (typeof SIDES)[number] | (typeof FRONTS)[number]): Vec3 => placeBy(parts[name].place, [0, 0, 0]);
  const at: Record<Checked, Vec3[]> = {
    stop: [frame.stop],
    lift: FRONTS.map(middle),
    bumper: [[frame.nose, 0, 0.09]],
    board: [controls.main.at],
    wheels: SIDES.map(middle),
    blade: [[blade, 0, 0.09]],
  };
  const meshes: Record<Checked, Pick<Thing, 'mesh' | 'model'>[]> = {
    stop: [{mesh: 'stop', model: AT_HOME}],
    lift: FRONTS.flatMap((name) => [{mesh: name, model: parts[name].place}, ...rollers[name].map(({part, place}) => ({mesh: part, model: chain(parts[name].place, place)}))]),
    bumper: parts.bumper ? [{mesh: 'bumper', model: AT_HOME}] : [],
    board: [controls.main.thing],
    wheels: SIDES.map((name) => ({mesh: name, model: parts[name].place})),
    blade: [{mesh: 'bladeMotor', model: moved(blade, 0, 0)}],
  };
  const [light, arcs] = [glider(1), glider(0.5)];
  const fly = flight();
  // s since it's seen as light, and since each of them lit up
  let [time, clear, turning] = [0, 0, 0];
  const since = (i: number) => time - FIRST - i * NEXT;

  return {
    shapes: {...controls.shapes, bladeMotor: shapes(mower.disc).bladeMotor},
    aspect: STAGE_ASPECT,
    shoot({passed, restarts}, moment) {
      const {calm, dt, saved} = moment;
      const open = saved === null && passed.length > 0;
      time = calm ? Infinity : open ? time + dt : clear > 0.01 ? time : 0;
      [clear] = light.to([open || restarts ? 1 : 0], moment, open ? 0.9 : 0.7);
      [turning] = arcs.to([restarts ? 1 : 0], moment);
      let edge: Glow | undefined;
      const things = passed.flatMap((name, i): Thing[] => {
        const x = since(i);
        const lit = clear * (calm ? 1 : smooth(0, 0.25, x));
        if (lit < 0.01) return [];
        const glow: Glow = [...GREEN_LIGHT, lit * (0.55 + 0.35 * swell(0.7, x))];
        if (!meshes[name].length) edge = glow;
        return meshes[name].map((t): Thing => ({...t, tint: TINT, glow, alone: true}));
      });
      const shot = standing(moment, size);
      const view = (yaw: number, pitch: number, far: number, high: number) => ({yaw, pitch, distance: far * big, target: [mid, 0, high * big] as const});
      const [to, long] = saved !== null ? [view(-0.8, 0.2, 1.36, 0.15), 2.4] : restarts ? [view(-0.55, 0.28, 1.45, 0.13), 1.6] : open ? [view(-1.35, 0.46, 1.34, 0.13), 3.6] : [restOf(size), 1.4];
      return {
        picture: {
          ...shot.picture,
          mower: {
            ...shot.picture.mower!,
            ...asHologram(clear, mower.height + 0.07),
            into: true,
            ...(edge && {bumper: edge, edge: edgeOf(mower)}),
            lit: clamp(1 - 0.85 * turning),
          },
          things,
        },
        ...seen(fly(to, moment, long), moment),
      };
    },
    over(pen, project, {passed}, moment) {
      if (!moment.calm && moment.saved === null) passed.forEach((name, i) => at[name].forEach((p) => burst(pen, project(p), since(i) / RING_S, GREEN, 46, 0.7)));
      if (turning > 0.01) arcsRound(pen, project, size, moment, {ink: inkOf(moment), shown: turning});
    },
  };
}
