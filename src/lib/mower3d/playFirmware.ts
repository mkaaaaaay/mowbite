import {shapeOf, thingOf} from './boards';
import {lerp, smooth, type Vec3} from './matrix';
import {ownBoards, type BoardName} from './mower';
import {arrows, BLUE, burst, WHITE, wire} from './play';
import {pressedAt, pressedFor, pressOf} from './presses';
import {frameOf, sizeOf} from './shows';
import {arcsRound, bow, flight, glider, inkOf, lightOf, lookedInto, restOf, seen, since, standing, sway, type StageMower, type StagePlay} from './stage';
import type {Glow, Thing} from './stageRenderer';

// The firmware of a mower's own boards on its way: it's written on one, MowBite OS starts again, STOP is tested and all the
// boards are listened to. Only what the mower says, green once the test passed

const BOARDS = ['drive', 'cutter', 'rtk'] as const;
export type Written = (typeof BOARDS)[number];
export interface FirmwareShown {
  step: 'gate' | 'write' | 'restart' | 'stop' | 'check';
  // the one it's about, null where the mower doesn't say or the model doesn't have it
  board: Written | null;
  // how far it's written, null while the mower doesn't say
  percent: number | null;
  // STOP at the mower is waited for
  asks: boolean;
}

// how much a board glows that nothing happens on
const LIT = 0.3;
// what isn't written yet, and what is
const DARK = [0.05, 0.08, 0.15, 0.8] as const;
const WRITTEN = [0.2, 0.6, 1, 0.5] as const;
// where each is seen best while it's written
const LOOKS: Record<Written, {yaw: number; pitch: number}> = {drive: {yaw: -0.5, pitch: 0.5}, cutter: {yaw: -1.4, pitch: 0.74}, rtk: {yaw: -0.85, pitch: 0.62}};
const AROUND = -0.95;

// for a mower with boards of its own only
export function playFirmware({mower, models}: StageMower): StagePlay<FirmwareShown> {
  const own = ownBoards(mower)!;
  const frame = frameOf(models);
  const size = sizeOf(frame);
  const {mid, big} = size;
  const names: BoardName[] = ['main', ...BOARDS];
  const above = (n: BoardName): Vec3 => [own[n].at[0], own[n].at[1], own[n].at[2] + 0.006];
  const ways = BOARDS.map((n) => bow(above('main'), above(n), n === 'rtk' ? 0.1 : 0.07));
  const press = pressOf(frame, mower, 'stop_top');
  const [glass, bar, arcs, lines, points] = [glider(1), glider(0.6), glider(0.5), glider(0.7), glider(0.5)];
  const fly = flight();
  const looked = since();
  // as in the last picture. told: the last percent the mower said
  let [clear, done, turning, listens, pointed, spent, told] = [0, 0, 0, 0, 0, 0, 0];

  return {
    shapes: Object.fromEntries(names.map((n) => [n, shapeOf(own, n)])),
    shoot({step, board, percent, asks}, moment) {
      const {saved, dt, calm} = moment;
      const writes = step === 'write' && !!board;
      if (step === 'gate') told = 0;
      if (percent !== null) told = percent / 100;
      [clear] = glass.to([writes || step === 'restart' || step === 'check' ? 1 : 0], moment);
      [done] = bar.to([told], moment);
      [turning] = arcs.to([step === 'restart' ? 1 : 0], moment);
      [listens] = lines.to([step === 'check' ? 1 : 0], moment);
      [pointed] = points.to([asks ? 1 : 0], moment);
      spent = looked(step, dt);

      const light = lightOf(moment);
      const passed = saved === null ? 0 : calm ? 1 : smooth(0, 0.3, saved);
      const glowOf = (n: BoardName) => {
        if (n === 'main') return step === 'restart' ? 0.5 + sway(moment, 5, 0.25) : LIT;
        if (writes) return n === board ? 0.85 + sway(moment, 5, 0.15) : 0;
        if (step !== 'check') return LIT;
        return lerp(0.4 + sway(moment, 4, 0.12), 0.75, passed);
      };
      const things = names.flatMap((n): Thing[] => {
        const one = thingOf(own, n);
        const glow: Glow = [...light, clear * glowOf(n)];
        if (!writes || n === 'main') return [{...one, glow}];
        if (n !== board) return [{...one, tint: DARK}];
        // bright from one end to the other as far as it's written
        const half = own[n].size[0] / 2;
        return [{...one, glow, tint: WRITTEN, scan: {way: [0, 1, 0], to: lerp(-half, half, done), bright: 1}}, {...one, tint: DARK}];
      });

      const look = () => {
        if (writes) {
          const [x, , z] = own[board].at;
          return {...LOOKS[board], distance: 0.72 * big, target: [lerp(mid, x, 0.75), 0, lerp(0.14 * big, z, 0.75)] as const};
        }
        if (step === 'restart') return {yaw: AROUND, pitch: 0.42, distance: 1.42 * big, target: [mid, 0, 0.14 * big] as const};
        if (step === 'check') return {yaw: -0.55, pitch: 0.62, distance: 1.08 * big, target: [mid, 0, 0.16 * big] as const};
        if (asks) return {yaw: -0.5, pitch: 0.5, distance: 0.86 * big, target: [press.at[0] + 0.03, 0, press.at[2] - 0.03] as const};
        return restOf(size);
      };
      const {picture} = standing(moment, size);
      const open = lookedInto(picture, frame, clear, [...things, {mesh: 'blade', model: models.parts.blade.place}]);
      const pushed = calm ? 0 : pointed * pressedAt(spent);
      return {
        picture: {
          ...open,
          mower: {...open.mower!, lit: step === 'restart' ? 0.5 + sway(moment, 3, 0.5) : 1, press: {stop: 0.4 * press.deep * pushed, bumper: 0}},
        },
        ...seen(fly(look(), moment), moment),
      };
    },
    over(pen, project, {step, board}, moment) {
      const {time, calm, saved} = moment;
      const ink = inkOf(moment);
      // what's written runs to its board
      if (step === 'write' && board && clear > 0.3) {
        const way = ways[BOARDS.indexOf(board)];
        const shown = smooth(0.5, 1, clear);
        wire(pen, (u) => project(way(u)), ink, shown);
        for (let i = 0; i < 4 && !calm; i++) {
          const u = (time * 0.8 + i / 4) % 1;
          pen.dot(project(way(u)), 3, WHITE, Math.sin(u * Math.PI) * shown, ink);
        }
      }
      if (listens > 0.01)
        ways.forEach((way, i) => {
          const grown = calm ? 1 : smooth(0.5 + i * 0.25, 1.2 + i * 0.25, spent);
          if (grown < 0.01) return;
          const shown = listens * clear;
          wire(pen, (u) => project(way(u * grown)), ink, shown);
          if (calm || saved !== null) return;
          // it's asked and answers
          const u = (time * 0.55 + i * 0.3) % 2;
          pen.dot(project(way(Math.min(grown, u < 1 ? u : 2 - u))), 3, WHITE, Math.sin((u % 1) * Math.PI) * shown, ink);
        });
      if (turning > 0.01) arcsRound(pen, project, size, moment, {ink, shown: turning, from: AROUND});
      if (pointed > 0.01) {
        arrows(pen, project(press.from), project(press.to), {time: spent, calm, shown: pointed});
        if (!calm) burst(pen, project(press.at), pressedFor(spent) / 0.75, BLUE, 45, 0.7);
      }
    },
  };
}
