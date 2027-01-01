import {chain, clamp, DEGREE, lerp, mixed, moved, placeBy, smooth, turnedY, turnedZ, type Matrix, type Vec3} from './matrix';
import {WHITE} from './play';
import {frameOf} from './shows';
import {circle, comeNear, floorOf, glider, inkOf, isBack, landed, lightOf, norm, NO_SHEET, partOf, REST, ringOut, sheetOver, since, staysOf, sway, swell, type StageMower, type StagePlay} from './stage';
import type {Glow, Picture, Thing} from './stageRenderer';
import {discOf} from './stageShapes';

// Which blade disc is on: the mower rises and shows its underside, the discs lie in front of it, the one picked flies up to
// the motor and its cut is measured, the other one lies there in the dark

export interface DiscShown {
  // from the left to the right, value: how big across (m)
  discs: readonly {id: string; value: number}[];
  picked: string | null;
}

// how far it's tipped up (°), and how long a disc is under way (s)
const TIPPED = 66;
const FLIGHT = 1;
const STEEL: Thing['tint'] = [0.7, 0.76, 0.86, 0.3];

export function playDisc({mower, models}: StageMower, {discs}: DiscShown): StagePlay<DiscShown> {
  const {nose, tail} = frameOf(models);
  const blade = models.parts.blade;
  const hub: Vec3 = [blade.place[12], blade.place[13], blade.place[14]];
  const middle: Vec3 = [(nose + tail) / 2, 0, 0.17];
  const [up, dark, gone] = [glider(1.5), glider(0.5), glider(0.55)];
  const flights = new Map(discs.map(({id}) => [id, glider(FLIGHT)]));
  const change = since();
  // the one that was on at first, and what the last picture had: where the motor is, for how long the disc is on it and for
  // how long since it flew there (s, below 0: not)
  let first: string | null | undefined;
  let motor: Matrix = moved(0, 0, 0);
  let [sits, hits] = [-1, -1];

  return {
    aspect: 0.86,
    shapes: Object.fromEntries(discs.map(({id, value}) => [id, discOf(blade, mower.discs!, value)])),
    shoot({picked}, moment) {
      const {time: running, dt, calm, saved} = moment;
      const time = calm ? Infinity : running;
      first = first === undefined ? picked : first;
      const back = isBack(moment);
      const [raised] = up.to([time > 0.5 && !back ? 1 : 0], moment);
      const picks = change(picked ?? '', dt);
      const turn = lerp(-REST.yaw, sway(moment, 0.5, 0.1), raised);
      const tip = raised * TIPPED * DEGREE;
      const hold = chain(moved(middle[0] + raised * 0.02, 0, middle[2] + raised * 0.345 + sway(moment, 1.1, 0.006) * raised), turnedZ(turn), turnedY(-tip), moved(-middle[0], 0, -middle[2]));
      motor = chain(hold, moved(...hub));
      const shares = new Map(discs.map(({id}) => [id, flights.get(id)!.to([id === picked ? 1 : 0], moment)[0]]));

      // it's on once it's there and the mower is up
      const on = picked !== null && shares.get(picked)! > 0.99 && (sits >= 0 || raised > 0.98 || back);
      sits = on && (calm || picks > 0) ? (sits < 0 ? 0 : sits + dt) : -1;
      if (sits === 0) hits = Number.isFinite(picks) ? 0 : -1;
      else if (hits >= 0) hits = sits < 0 ? -1 : hits + dt;
      const hit = calm ? 0 : swell(0.55, hits);

      const there = smooth(1.5, 2.3, time);
      const light = lightOf(moment);
      const [rests] = gone.to([saved === null ? 1 : 0], moment);
      const [others] = dark.to([picked === null ? 0 : 1], moment);
      const things: Thing[] = [];
      discs.forEach(({id}, i) => {
        const side = i ? 1 : -1;
        const share = shares.get(id)!;
        const arc = Math.sin(share * Math.PI);
        const place: Vec3 = [0.62, side * 0.15 + (i ? 0.015 : -0.012), 0.13 + sway(moment, 1.3 + i * 0.1, 0.006) - (1 - there) * 0.1];
        const from = mixed(place, placeBy(motor, [0, 0, 0]), share);
        // on a bow out from under the mower
        const out: Vec3 = [Math.sin(tip) * Math.cos(turn), Math.sin(tip) * Math.sin(turn), -Math.cos(tip)];
        const spin = (1 - share) * (side * 0.5 + (calm ? 0 : running * 0.25) + 4.2 * (1 - (1 - share) ** 2)) + 0.4;
        const model = chain(
          moved(from[0] + out[0] * arc * 0.2, from[1] + out[1] * arc * 0.2 + side * arc * 0.03, from[2] + out[2] * arc * 0.2 + arc * 0.03),
          turnedZ(lerp(0, turn, share)),
          turnedY(-lerp(60 * DEGREE, tip, share)),
          turnedZ(spin),
        );
        // out of light into steel, the one left over goes back into light once it's saved. one that's on already just is
        const late = i * 0.18;
        const built = id === first ? 1 : smooth(1.75 + late, 2.75 + late, time);
        const steel = id === picked ? built : built * rests;
        const dim = id === picked ? 0 : others * (1 - share);
        const breath = picked === null ? 0.1 + sway(moment, 2.6 + i * 0.1, 0.07) : 0.05 * (1 - share);
        const flash = share < 1 ? 0.5 * swell(0.9, share - 0.05) : 0;
        const glow: Glow = [...light, clamp(breath * steel + flash) * (1 - 0.7 * dim)];
        const scan = steel < 0.995 ? ({way: [1, 0, 0], to: lerp(-0.16, 0.16, steel), bright: 1} as const) : undefined;
        if (steel > 0.01) things.push({mesh: id, model, tint: dim > 0.01 ? [0.06, 0.1, 0.2, 0.55 * dim] : STEEL, glow, scan});
        if (scan) things.push({mesh: id, model, as: 'hologram', shown: 0.9 * there * (id === picked ? 1 : rests), scan});
      });

      const picture: Picture = {
        mower: {hold, raised},
        things,
        floor: floorOf(moment),
        center: [middle[0], 0],
        ring: [lerp(0.5, 0.46, raised), 0.75 + sway(moment, 1.4, 0.25), 0.8],
        color: light,
        pulses: calm ? [] : [ringOut(running - 0.15), ringOut(hits), ringOut(saved ?? -1)],
        mirror: 0.75,
        key: norm([lerp(0.5, 0.7, raised), lerp(-0.35, -0.62, raised), lerp(0.8, 0.5, raised)]),
        keyColor: mixed([0.45, 0.47, 0.5], [1.75 * (1 + 1.1 * hit), 1.85 * (1 + 1.1 * hit), 2.1 * (1 + 1.1 * hit)], raised),
        sheet: (calm ? null : (sheetOver(running - 0.1, 1.5) ?? sheetOver(hits, 1.2) ?? sheetOver((saved ?? 0) - 0.4, 1.4))) ?? NO_SHEET,
      };
      return {
        picture,
        view: {
          // (the mower turns to it instead)
          yaw: 0,
          pitch: lerp(REST.pitch, 0.2, raised),
          distance: lerp(1.62, 1.36, raised) * (1 - 0.045 * hit) * comeNear(moment),
          target: [middle[0], 0, lerp(0.13, 0.36, raised)],
        },
        beams: picture.floor * lerp(1, 0.75, raised),
      };
    },
    over(pen, project, {picked}, moment) {
      const {time, calm} = moment;
      const round = (r: number) => circle(72, (a) => placeBy(motor, [r * Math.cos(a), r * Math.sin(a), -0.004])).map(project);
      // the motor waits for one
      if (picked === null) {
        const alpha = calm ? 1 : smooth(1.5, 2.3, time);
        const wave = calm ? 0 : (time * 0.7) % 1;
        pen.line(round(0.05), inkOf(moment), 3, alpha * 0.9, 12);
        if (wave) pen.line(round(0.05 + wave * 0.075), inkOf(moment), 2.5, alpha * (1 - wave) * 0.8, 8);
        return;
      }
      const alpha = staysOf(moment);
      const disc = discs.find((d) => d.id === picked);
      if (!disc || sits < 0 || alpha < 0.01) return;
      // its cut, then how wide that is
      const r = disc.value / 2;
      const drawn = calm ? 1 : landed(-0.12, 0.55, sits);
      const cut = partOf(round(r), drawn);
      pen.line(cut, inkOf(moment), 3, alpha, 16);
      pen.line(cut, WHITE, 1.2, 0.85 * alpha);
      const flash = hits < 0 || calm ? 0 : clamp(1 - hits / 0.6);
      if (flash) pen.line(round(r + (1 - flash) * 0.09), WHITE, 5 * flash, flash * alpha, 14);
      const wide = (calm ? 1 : landed(0.05, 0.6, sits)) * alpha;
      if (wide < 0.01) return;
      const at = (x: number, y: number) => project(placeBy(motor, [x, y, -0.02]));
      const line = [at(0, -r * wide), at(0, r * wide)];
      pen.line(line, inkOf(moment), 5, wide * 0.9, 14);
      pen.line(line, WHITE, 2, wide);
      for (const y of [-r * wide, r * wide]) pen.line([at(0.014, y), at(-0.014, y)], WHITE, 3, wide, 8);
    },
  };
}
