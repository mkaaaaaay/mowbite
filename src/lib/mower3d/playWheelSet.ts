import {chain, clamp, DEGREE, lerp, mixed, moved, placeBy, smooth, turnedOver, turnedY, turnedZ, type Matrix, type Vec3} from './matrix';
import {WHEELS, type RollerName, type WheelName, type WheelSetId} from './models';
import {BLUE, GREEN, WHITE} from './play';
import {frameOf} from './shows';
import {circle, comeNear, floorOf, glider, GREEN_LIGHT, isBack, landed, lightOf, norm, NO_SHEET, partOf, REST, ringOut, sheetOver, since, sway, swell, type StageMower, type StagePlay} from './stage';
import type {Glow, Picture, Thing} from './stageRenderer';

// Which wheels are on: the mower rises without any, both sets stand in front of it, the one picked flies to its axles and the
// other one stands there in the dark

export interface WheelSetShown {
  picked: WheelSetId | null;
}

// from the left to the right
const SETS: readonly WheelSetId[] = ['old', 'new'];
// how long a wheel is under way, and how long after the first one each starts (s)
const FLIGHT = 1.15;
const LATE: Record<WheelName, number> = {left: 0, right: 0.07, frontLeft: 0.16, frontRight: 0.23};
// how it's turned at rest and up in the air (°): its left wheels are seen
const [TURNED, TURNED_UP] = [-32, -42];
const SEEN: readonly WheelName[] = ['left', 'frontLeft'];
// the hub, and the outer side of a wheel from its middle (m)
const HUB = 0.034;
const OUTER = 0.024;
const isFront = (name: WheelName): name is 'frontLeft' | 'frontRight' => name.startsWith('front');

export function playWheelSet({models}: StageMower): StagePlay<WheelSetShown> {
  const sets = models.wheelSets!;
  const {nose, tail} = frameOf(models);
  const middle: Vec3 = [(nose + tail) / 2, 0, 0.17];
  const radius = (name: WheelName) => sets.old.parts[name].place[14];
  const [up, gone, dark] = [glider(1.6), glider(0.6), glider(0.6)];
  // each wheel's way to its axle, and whether it's to be there
  const flights = new Map(SETS.flatMap((id) => WHEELS.map((name) => [`${id} ${name}`, {way: glider(), goal: 0}])));
  const change = since();
  // the set that was on at first, and what the last picture had: how the mower is held and for how long this one is picked (s)
  let first: WheelSetId | null | undefined;
  let hold: Matrix = moved(0, 0, 0);
  let picks = Infinity;
  const axle = (name: WheelName) => chain(hold, models.parts[name].place);

  return {
    aspect: 0.86,
    without: [...WHEELS, 'roller', 'roller2'],
    shapes: Object.fromEntries(SETS.flatMap((id) => Object.entries(sets[id].parts).map(([name, part]) => [`${id} ${name}`, part]))),
    shoot({picked}, moment) {
      const {time: running, dt, calm, saved} = moment;
      const time = calm ? Infinity : running;
      first = first === undefined ? picked : first;
      const [raised] = up.to([time > 0.4 && !isBack(moment) ? 1 : 0], moment);
      const turn = lerp(TURNED, TURNED_UP, raised) * DEGREE + sway(moment, 0.5, 0.07) * raised;
      hold = chain(moved(middle[0] - raised * 0.06, 0, middle[2] + raised * 0.3 + sway(moment, 1.1, 0.006) * raised), turnedZ(turn), turnedY(raised * 7 * DEGREE), moved(-middle[0], 0, -middle[2]));
      picks = change(picked ?? '', dt);
      // the s since a wheel got to its axle, and since all of them did (below 0: not)
      const sits = (name: WheelName) => (calm || picked === null ? -1 : picks - FLIGHT - LATE[name]);
      const landing = sits('frontRight');
      const hit = swell(0.5, landing + 0.05);

      const light = lightOf(moment);
      const there = smooth(1.2, 1.7, time);
      // the other one stands in the dark, and is gone once it's saved
      const [rests] = gone.to([saved === null ? 1 : 0], moment);
      const [others] = dark.to([picked === null ? 0 : 1], moment);
      const cheers = calm || saved === null ? 0 : 0.7 * swell(0.9, saved);
      const things: Thing[] = [];
      for (const id of SETS) {
        const side = id === 'old' ? -1 : 1;
        WHEELS.forEach((name, k) => {
          const flies = flights.get(`${id} ${name}`)!;
          if (calm || picks >= LATE[name]) flies.goal = id === picked ? 1 : 0;
          const [share] = flies.way.to([flies.goal], moment, flies.goal ? FLIGHT : FLIGHT * 0.85);
          const left = id === picked ? 1 : rests;
          if (left < 0.01) return;
          // on the floor: the rear pair, the front pair ahead of it
          const second = name === 'right' || name === 'frontRight';
          const [x, y] = isFront(name) ? [0.8, 0.105] : [0.62, 0.205];
          const stands = chain(
            moved(x - (second ? 0.075 : 0), side * (y + (second ? 0.035 : 0)), radius(name)),
            turnedZ(-(90 + side * 38) * DEGREE),
            turnedY(0.3 + sway(moment, 0.9, 0.08)),
          );
          const at = axle(name);
          // on a bow out from beside the mower, rolling once round
          const arc = Math.sin(share * Math.PI);
          const out = placeBy(turnedZ(turn), [0, (second ? -1 : 1) * 0.16 * arc * share, 0]);
          const place = mixed([stands[12], stands[13], stands[14]], [at[12], at[13], at[14]], share);
          const wheel = chain(moved(place[0] + out[0] + arc * 0.05, place[1] + out[1], place[2] + arc * 0.07), turnedOver(stands, at, share), turnedY(-(1 - (1 - share) ** 2) * 2 * Math.PI));

          // out of light, one that's on already just is
          const from = 1.5 + (side > 0 ? 0.2 : 0) + k * 0.07;
          const built = id === first ? 1 : smooth(from, from + 0.95, time);
          const shown = built * left;
          const dim = id === picked ? 0 : others * (1 - share);
          const breath = picked === null ? 0.07 + sway({...moment, time: running + (side > 0 ? 0.54 : 0)}, 2.6, 0.06) : 0.03 * (1 - share);
          const flash = (share < 1 ? 0.4 * swell(0.96, share - 0.04) : 0) + (id === picked ? 0.55 * swell(0.55, sits(name) + 0.05) : 0);
          const glow: Glow = cheers && id === picked ? [...GREEN_LIGHT, cheers] : [...light, clamp(breath * shown + flash) * (1 - 0.8 * dim)];
          const scan = shown < 0.995 ? ({way: [0, 0, 1], to: lerp(-0.13, 0.13, shown), bright: 1} as const) : undefined;
          const pieces: [WheelName | RollerName, Matrix][] = [[name, wheel]];
          if (isFront(name)) for (const {part, place} of sets[id].rollers[name]) pieces.push([part, chain(wheel, place)]);
          for (const [part, model] of pieces) {
            const mesh = `${id} ${part}`;
            if (shown > 0.01) things.push({mesh, model, tint: dim > 0.01 ? [0.05, 0.08, 0.16, 0.6 * dim] : undefined, glow, scan});
            if (scan && there) things.push({mesh, model, as: 'hologram', shown: 0.85 * there * left, scan});
          }
        });
      }

      const picture: Picture = {
        mower: {hold, raised},
        things,
        floor: floorOf(moment),
        center: [middle[0], 0],
        ring: [lerp(0.5, 0.56, raised), 0.75 + sway(moment, 1.4, 0.25), 0.8],
        color: light,
        pulses: calm ? [] : [ringOut(running - 0.15), ringOut(landing), ringOut(saved ?? -1)],
        mirror: 0.6,
        key: norm([0.7, -0.45, 0.65]),
        keyColor: mixed([0.45, 0.47, 0.5], [1.2 * (1 + 0.8 * hit), 1.25 * (1 + 0.8 * hit), 1.4 * (1 + 0.8 * hit)], raised),
        sheet: (calm ? null : (sheetOver(running - 0.1, 1.5) ?? sheetOver(landing + 0.1, 1.2) ?? sheetOver((saved ?? 0) - 0.4, 1.4))) ?? NO_SHEET,
      };
      return {
        picture,
        view: {
          // (the mower turns to it instead)
          yaw: 0,
          pitch: lerp(REST.pitch, 0.235, raised),
          distance: lerp(1.62, 1.43, raised) * (1 - 0.035 * hit) * comeNear(moment),
          target: [middle[0] + 0.08 * raised, 0, lerp(0.13, 0.272, raised)],
        },
        beams: picture.floor * lerp(1, 0.8, raised),
      };
    },
    over(pen, project, {picked}, {time, calm, saved}) {
      // round an axle, on the outer side of its wheel
      const round = (name: WheelName, r: number) => circle(60, (a) => placeBy(axle(name), [r * Math.cos(a), OUTER, r * Math.sin(a)])).map(project);
      // the axles wait for some
      const empty = (calm ? 1 : smooth(1.5, 2.3, time)) * (picked === null ? 1 : calm ? 0 : 1 - smooth(0, 0.5, picks));
      if (empty > 0.01)
        for (const name of SEEN) {
          const wave = calm ? 0 : (time * 0.7) % 1;
          pen.line(round(name, HUB), BLUE, 2.5, empty * 0.9, 12);
          if (wave) pen.line(round(name, lerp(HUB, radius(name), wave)), BLUE, 2, empty * (1 - wave) * 0.8, 8);
        }
      if (calm || picked === null) return;
      for (const name of SEEN) {
        const lands = clamp((picks - FLIGHT - LATE[name] + 0.06) / 0.6);
        if (lands > 0 && lands < 1) pen.line(round(name, radius(name) + 0.004 + lands * 0.05), WHITE, 4 * (1 - lands), 1 - lands, 14);
      }
      const alpha = saved === null ? 0 : 1 - smooth(1, 1.6, saved);
      if (alpha < 0.01) return;
      for (const name of SEEN) {
        const line = partOf(round(name, radius(name) + 0.007), landed(0, 0.7, saved!));
        pen.line(line, GREEN, 3, alpha, 16);
        pen.line(line, WHITE, 1.1, alpha * 0.8);
      }
    },
  };
}
