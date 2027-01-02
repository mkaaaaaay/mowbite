import {along, CALIBRATING, laid, LAWN, lawn, lifted, lightsInto, MOWING, MOWING_FROM, onOutline, outline, risingStation, soft, spotBetween, STRIP, STRIPS, tile, trail, type Spot} from './garden';
import {chain, clamp, lerp, mixed, moved, placeBy, smooth, turnedZ, wrapped, type Matrix, type Vec3} from './matrix';
import {dockFrom, riseOn} from './motion';
import {axlesOf} from './models';
import {burst, GREEN, WHITE} from './play';
import {BANDS, PALE, STAGE_ASPECT} from './propped';
import {RING_S} from './playWheels';
import {FLOOR_SIZE} from './shaders';
import {frameOf, sizeOf} from './shows';
import {AT_HOME, flight, glider, seen, standing, swell, swung, type StageMower, type StagePlay} from './stage';
import type {Picture, Thing, View} from './stageRenderer';
import {band} from './stageShapes';

// The steps in the garden, from the dock to the trial run: what's still to do is a hologram over and over, what the mower
// has stands there. On a drive the picture goes by the state the mower reports, how far it is it doesn't say

export type GardenStep = 'station' | 'area' | 'calibration' | 'dock_test' | 'mow';
// where the mower is on its drive: on the contacts, off them and idle, on its way out, mowing, on its way home
export type DriveAt = 'docked' | 'stands' | 'leaves' | 'mows' | 'paused' | 'returns';
export interface GardenShown {
  step: GardenStep;
  // what the mower has already
  dock: boolean;
  area: boolean;
  drive: DriveAt;
}

// where the mower's tail is in its station, and how far before it the mower stands in the step of the dock, when it left and
// until it reports the contacts (m)
const DOCK_X = -1.35;
const [BEFORE, OUT, NEAR] = [1.35, 0.95, 0.24];
// a hologram's way over and over (s): into the dock, round the lawn, the calibration drive
const INTO = {takes: 2, every: 3.2};
const ROUND = {takes: 5.4, every: 7};
const CALIBRATES = {takes: CALIBRATING.long, every: CALIBRATING.long + 1.8};
// back to where mowing begins (s)
const AGAIN = 2.2;
const SPINS = 14;
const MOWN: Vec3[] = [[0.12, 0.46, 0.36], [0.16, 0.62, 0.42]];

const GARDEN: View = {yaw: -1.05, pitch: 0.86, distance: 4.3, target: [0.35, 0, 0]};

export function playGarden(on: StageMower): StagePlay<GardenShown> {
  const {mower, models} = on;
  const frame = frameOf(models);
  const size = sizeOf(frame);
  const {mid, big} = size;
  const {halfTrack} = mower;
  const r = models.parts.left.place[14];
  const axles = axlesOf(models);
  const {station, scanned} = risingStation(models);

  // one that drives in ahead has its nose in the station
  const backs = !!mower.dock.backs;
  const home: Spot = backs ? [DOCK_X, 0, 0] : [DOCK_X + 2 * mid, 0, Math.PI];
  const off = (far: number): Spot => [home[0] + far, 0, home[2]];
  const contacts: Vec3 = [backs ? frame.tail + 0.02 : frame.nose - 0.02, 0, 0.12];
  const near = (yaw: number, pitch: number, far: number, x: number, high: number): View => ({yaw, pitch, distance: far * big, target: [x, 0, high]});

  const [ground, builds, there, lawns, ghosts, blades, greens] = [glider(1.8), glider(0.9), glider(1), glider(0.6), glider(0.4), glider(0.5), glider(0.3)];
  const fly = flight(2);
  let was: {key: string; step: GardenStep; drive: DriveAt} | null = null;
  // s in the step and on this part of the drive, and of mowing itself
  let [time, drives, mows] = [0, 0, 0];
  let [spot, from]: [Spot, Spot] = [home, home];
  let turned = {left: 0, right: 0};
  // how much of the outline there is, how far the blade's light turned
  let [drawn, spun]: number[] = [0, 0];
  let hold = AT_HOME;
  let firm = 0;

  // on its floor there, or on the plate of the station
  const standsAt = (at: Spot, onPlate: boolean): Matrix => {
    const [x, y, heading] = at;
    const seenFrom = (p: Spot) => ({x: p[0], y: p[1], heading: p[2]});
    const rise = onPlate ? riseOn(dockFrom(seenFrom(at), seenFrom(home)), mower) : {rear: 0, front: 0};
    return chain(moved(x, y, 0), turnedZ(heading), lifted(rise, axles));
  };
  // from where it was to there, by way of the place before the dock
  const goesHome = (to: Spot, t: number, long = 2.6): Spot => {
    const front = off(OUT);
    const far = Math.hypot(from[0] - front[0], from[1] - front[1]);
    const first = Math.abs(from[1]) > 0.02 ? clamp(far / 1.2, 0.6, 1.8) : 0;
    return t < first ? spotBetween(from, front, swung(0, first, t)) : spotBetween(first ? front : from, to, swung(first, first + long, t));
  };
  const spotOf = ({step, drive}: GardenShown, saved: boolean, calm: boolean): Spot => {
    const t = calm ? Infinity : drives;
    const go = (to: Spot, long: number) => spotBetween(from, to, swung(0, long, t));
    if (step === 'station') return go(saved ? home : off(BEFORE), 1.5);
    if (step === 'area' || step === 'calibration' || saved) return goesHome(home, t, 1.3);
    switch (drive) {
      case 'docked':
        return goesHome(home, t);
      case 'stands':
        return goesHome(off(OUT), t);
      case 'leaves':
        return go(off(OUT), 2.2);
      case 'returns':
        return goesHome(off(NEAR), t);
      case 'paused':
      case 'mows': {
        if (step === 'dock_test') return go(off(OUT), 1);
        if (calm) return MOWING.at(MOWING.long * 0.62).spot;
        if (mows < 0) return spotBetween(from, MOWING_FROM, swung(-AGAIN, 0, mows));
        const u = mows % (MOWING.long + AGAIN);
        return u < MOWING.long ? MOWING.at(u).spot : spotBetween(MOWING.at(MOWING.long).spot, MOWING_FROM, swung(MOWING.long, MOWING.long + AGAIN, u));
      }
    }
  };
  const viewOf = ({step, drive}: GardenShown, saved: boolean): [View, number] => {
    if (step === 'station') return saved ? [near(-1.1, 0.36, 1.95, -0.98, 0.1), 2.2] : [near(-0.92, 0.44, 2.75, -0.52, 0.04), 1.9];
    if (step === 'area' || step === 'calibration') return time < 2.2 ? [GARDEN, 2.2] : [{...GARDEN, yaw: -0.78}, 11];
    const rests = saved || drive === 'returns' || drive === 'docked';
    if (step === 'dock_test') return rests ? [near(-0.86, 0.3, 1.9, -1.02, 0.12), 2.4] : [near(-0.5, 0.36, 2.2, -0.8, 0.09), 1.8];
    if (saved || drive === 'returns') return [near(-0.62, 0.34, 2, -1, 0.1), saved ? 2.6 : 4.4];
    return drive === 'mows' ? [{...GARDEN, yaw: -0.72, pitch: 0.8}, 6] : [{...GARDEN, yaw: -1}, 2];
  };

  return {
    shapes: {
      ...(station && {station}),
      tile: tile(),
      soft: soft(),
      line: outline(0.022),
      halo: outline(0.17, true),
      lawn: lawn(),
      spin: band(0.125, 0.034, {long: 2.97, flat: true}),
    },
    aspect: STAGE_ASPECT,
    shoot(shown, moment) {
      const {calm, dt} = moment;
      const {step, drive} = shown;
      const saved = moment.saved !== null;
      const [drivesNow, wide] = [step === 'dock_test' || step === 'mow', step !== 'station'];
      const key = `${step} ${drivesNow ? drive : ''} ${saved}`;
      const isFirst = !was;
      if (key !== was?.key) {
        if (step !== was?.step) [time, drawn] = [0, step === 'area' && !saved ? 0 : 1];
        // (paused it goes on from there)
        const goesOn = step === was?.step && [drive, was.drive].every((d) => d === 'mows' || d === 'paused') && !saved;
        if (!goesOn) [drives, mows, from] = [0, -AGAIN, spot];
        was = {key, step, drive};
      } else [time, drives] = [time + dt, drives + dt];
      const mowing = step === 'mow' && drive === 'mows' && !saved;
      if (mowing) mows += dt;
      if (isFirst) {
        // (there at once where the page begins with it)
        from = step === 'station' ? (saved ? home : off(BEFORE)) : drivesNow && !saved && drive !== 'docked' && drive !== 'leaves' ? off(OUT) : home;
        spot = from;
      }
      const before = spot;
      spot = spotOf(shown, saved, calm);
      const [dx, dy, dh] = [spot[0] - before[0], spot[1] - before[1], wrapped(spot[2] - before[2])];
      const went = dx * Math.cos(spot[2]) + dy * Math.sin(spot[2]);
      if (!calm) turned = {left: turned.left + (went - dh * halfTrack) / r, right: turned.right + (went + dh * halfTrack) / r};

      const [green] = greens.to([saved ? 1 : 0], moment, 0.2);
      const light = mixed(BANDS[0], BANDS[1], green);
      const hasDock = !!station && (shown.dock || step === 'station');
      const hasArea = shown.area || step === 'area';
      [firm] = builds.to([hasDock && (step !== 'station' || saved) ? 1 : 0], moment);
      const [docks] = there.to([hasDock ? 1 : 0], moment);
      const [cx, ring, floor, mirror, garden, far] = ground.to(wide ? [0.35, 2.02, 2.75, 0.11, 1, 2.4] : [-0.62, 1, 2.11, 0.55, 0, 1.4], moment);
      const [lawnShown] = lawns.to([hasArea && wide ? 1 : 0], moment);
      hold = standsAt(spot, firm > 0.5);

      const things: Thing[] = [];
      const lit = lightsInto(things);
      if (docks > 0.01) {
        const model = chain(standsAt(home, false), station!.place);
        const scan = scanned(firm);
        if (firm > 0.005) things.push({mesh: 'station', model, scan});
        if (scan) things.push({mesh: 'station', model, as: 'hologram', shown: 0.95 * docks, into: true, scan});
        // the way in, light runs along it while the mower is on it
        const [x, much] = [home[0] + 0.62, docks * (1 - 0.6 * garden)];
        lit('soft', laid(x, 0, 0.95, 0.1), light, 0.35 * much);
        const runs = !saved && !calm && drivesNow ? (drive === 'returns' ? -1 : drive === 'leaves' ? 1 : 0) : 0;
        for (const s of [-1, 1]) {
          lit('tile', laid(x, s * halfTrack, 0.95, 0.004), light, 0.6 * much);
          for (let i = 0; runs && i < 3; i++) {
            const u = (moment.time * 0.7 + i / 3) % 1;
            lit('soft', laid(x + runs * (u - 0.5) * 0.95, s * halfTrack, 0.16, 0.03, 0, 0.004), PALE, Math.sin(u * Math.PI));
          }
        }
      }

      // what's still to do goes on over and over
      const loop = step === 'station' ? INTO : step === 'area' ? ROUND : CALIBRATES;
      const begun = time - (step === 'station' ? 0.8 : 1.6);
      const u = begun > 0 ? begun % loop.every : 0;
      const shows = calm ? 1 : begun > 0 ? smooth(0, 0.4, u) * (1 - smooth(loop.every - 0.5, loop.every, u)) : 0;
      const [haunts] = ghosts.to([!saved && !drivesNow ? 1 : 0], moment);

      if (step === 'area') drawn = saved ? Math.min(1, drawn + (calm || moment.saved === Infinity ? 1 : dt / 0.6)) : calm ? 1 : clamp(u / ROUND.takes);
      // (the loop's line goes before it starts over, one that's there stays)
      const line = lawnShown * (step === 'area' && !saved && !calm ? 1 - smooth(loop.every - 0.5, loop.every, u) : 1);
      if (line > 0.01) {
        const isNow = step === 'area';
        const color = isNow ? light : BANDS[1];
        const much = line * (isNow ? 1 : 0.62);
        if (drawn > 0.004) {
          lit('line', LAWN, color, much, {share: drawn});
          lit('halo', LAWN, color, 0.5 * much, {share: drawn});
        }
        if (!isNow || saved) lit('lawn', LAWN, color, much * (0.13 + (isNow ? 0.25 * swell(0.9, moment.saved ?? 0) : 0)));
      }

      const ghostAt = (): Spot => {
        if (step === 'station') return spotBetween(off(BEFORE), home, calm ? 1 : swung(0.2, 0.2 + INTO.takes, u));
        if (step === 'area') return onOutline(calm ? 0.6 : drawn);
        return CALIBRATING.at(calm ? CALIBRATING.long * 0.75 : u).spot;
      };
      if (step === 'calibration') {
        const much = saved ? 1 : shows;
        for (const {from: a, long} of trail(calm || saved ? CALIBRATING.long : u)) {
          const [x, y] = along(a, long / 2);
          if (long < 0.01) continue;
          lit('tile', laid(x, y, long, 0.014, a[2], 0.005), saved ? light : PALE, much);
          lit('soft', laid(x, y, long, 0.14, a[2], 0.004), light, 0.5 * much);
        }
      }

      // the strips of light behind it, how many says nothing of how far it is
      if (step === 'mow' && hasArea && !saved && (mows > 0 || calm)) {
        const at = calm ? MOWING.long * 0.62 : mows % (MOWING.long + AGAIN);
        const {part, done} = MOWING.at(at);
        const stays = 1 - smooth(MOWING.long, MOWING.long + AGAIN * 0.7, at);
        STRIPS.forEach(({y, from: a, to: b}, i) => {
          const share = clamp(part > 2 * i ? 1 : part === 2 * i ? done : 0);
          if (share > 0.005) lit('tile', laid(lerp(a, b, share / 2), y, Math.abs(b - a) * share, STRIP - 0.012), MOWN[i % 2], 0.55 * stays);
        });
      }
      const [spins] = blades.to([drivesNow && drive === 'mows' && !saved ? 1 : 0], moment);
      if (!calm) spun += SPINS * dt;
      const [bladeX, bladeY] = models.parts.blade.place.slice(12);
      for (const half of [0, Math.PI]) lit('spin', chain(hold, moved(bladeX, bladeY, 0.05), turnedZ(spun + half)), PALE, 0.7 * spins, {over: true});

      const shot = standing(moment, size);
      const [view, long] = viewOf(shown, saved);
      const picture: Picture = {
        ...shot.picture,
        mower: {hold, raised: 0, turned, ghost: haunts * shows > 0.01 ? {hold: standsAt(ghostAt(), false), shown: 0.9 * haunts * shows, into: true} : undefined},
        things,
        center: [cx, 0],
        ring: [ring, shot.picture.ring[1], shot.picture.ring[2]],
        size: Math.max(FLOOR_SIZE, floor),
        stands: spot,
        pulses: shot.picture.pulses.map(([x, w, bright]): Vec3 => [x * far, w * far, bright]),
        mirror,
      };
      return {picture, ...seen(fly(view, moment, long), moment)};
    },
    // green at the contacts once the mower is there
    over(pen, project, {step}, {saved, time: shownFor, calm}) {
      if (saved === null || firm < 0.5 || step === 'area' || step === 'calibration') return;
      const at = project(placeBy(hold, contacts));
      const arrived = saved - 1.2;
      const much = calm ? 1 : smooth(0, 0.3, arrived);
      if (much > 0.01) pen.dot(at, 5 + (calm ? 0 : 1.5 * Math.sin(shownFor * 6)), WHITE, much, GREEN);
      if (calm) return;
      burst(pen, at, arrived / RING_S, GREEN, 70, 0.7);
      burst(pen, at, (arrived - 0.25) / RING_S, GREEN, 90, 0.7);
    },
  };
}
