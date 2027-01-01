import {cmText, tr} from '../i18n';
import {clamp, lerp, moved, smooth, type Vec3} from './matrix';
import {WHITE, type Pen} from './play';
import {frameOf} from './shows';
import {AT_HOME, BLUE_LIGHT, comeNear, floorOf, glassOf, glider, inkOf, isBack, LAMP, LAMP_LIGHT, landed, lightOf, NO_SHEET, REST, ringOut, sheetOver, staysOf, sway, swell, type Moment, type StageMower, type StagePlay} from './stage';
import type {Picture, Thing} from './stageRenderer';
import {antenna, ANTENNA_HIGH, ANTENNA_TINT, heightsOf} from './stageShapes';

// Where the GPS antenna is: the hull turns to glass and is seen from above, its front up, the antenna comes down on it and
// is measured from halfway between the drive wheels

// ahead and to the left of there (m)
export interface AntennaShown {
  x: number;
  y: number;
}

// so high are the axle's beam and what's measured from it (m)
const AXLE = 0.103;
const DASHES = 22;

export function playAntenna({mower, models}: StageMower): StagePlay<AntennaShown> {
  const frame = frameOf(models);
  const {nose, tail} = frame;
  const middle = (nose + tail) / 2;
  const heightAt = heightsOf(models.parts.body);
  const [glass, above, spot] = [glider(1.4), glider(1.8), glider(0.9)];
  // as in the last picture
  let [x, y, z, high] = [0, 0, 0, 0];
  const comes = ({time, calm}: Moment) => (calm ? 1 : smooth(2.1, 2.6, time));

  return {
    shapes: {antenna: antenna()},
    // (the black NX has one on its lid)
    without: ['antenna'],
    shoot(shown, moment) {
      const {time: running, calm, saved} = moment;
      const time = calm ? Infinity : running;
      const back = isBack(moment);
      const [clear] = glass.to([time > 0.7 && !back ? 1 : 0], moment);
      [high] = above.to([time > 1.5 && !back ? 1 : 0], moment, back ? 1.4 : undefined);
      [x, y] = spot.to([shown.x, shown.y], moment);
      z = heightAt(x, y) + (1 - landed(2.2, 3.2, time)) * 0.35;
      const light = lightOf(moment);
      const here = comes(moment);
      const scan = here < 0.995 ? ({way: [0, 0, 1], to: lerp(-0.01, 0.06, here), bright: 1} as const) : undefined;
      const one: Thing = {mesh: 'antenna', model: moved(x, y, z), alone: true, scan};
      const things: Thing[] = [{...one, tint: ANTENNA_TINT, glow: [...light, clamp(0.3 + sway(moment, 2.6, 0.12) + 0.35 * spot.stir())]}];
      if (scan && here > 0.01) things.push({...one, as: 'hologram', shown: 0.9});
      const picture: Picture = {
        mower: {
          hold: AT_HOME,
          raised: 0,
          wheels: [...BLUE_LIGHT, 0.17 * clear],
          glass: glassOf(frame, clear),
        },
        things,
        floor: floorOf(moment),
        center: [middle, 0],
        ring: [0.46, 0.75 + sway(moment, 1.4, 0.25), 0.8],
        color: light,
        pulses: calm ? [] : [ringOut(running - 0.15), ringOut(running - 3), ringOut(saved ?? -1)],
        mirror: 0.6 * (1 - high * 0.6),
        key: LAMP,
        keyColor: LAMP_LIGHT,
        sheet: (calm ? null : (sheetOver(running - 0.1, 1.4) ?? sheetOver((saved ?? 0) - 1.2, 1.3))) ?? NO_SHEET,
      };
      return {
        picture,
        view: {
          yaw: lerp(REST.yaw, -Math.PI, high) + sway(moment, 0.5, 0.05) * high,
          // (any lower the antenna would look as if it stood on the axle)
          pitch: lerp(REST.pitch, 1.47, high) + sway(moment, 0.7, 0.045) * high,
          distance: lerp(1.42, 1.2, high) * comeNear(moment) * (1 - (calm ? 0 : 0.03 * swell(0.5, running - 3))),
          target: [middle - 0.02 * high, 0, 0.1],
        },
        beams: picture.floor * lerp(1, 0.35, high),
      };
    },
    over(pen, project, _shown, moment) {
      const {time: running, calm} = moment;
      const time = calm ? Infinity : running;
      const [ink, stays] = [inkOf(moment), staysOf(moment)];
      const line = (points: Vec3[]) => points.map(project);
      // the axle as a beam and the mower's middle line
      const drawn = landed(1.7, 2.5, time) * stays;
      if (drawn > 0.01) {
        const far = (mower.halfTrack + 0.085) * drawn;
        const beam = line([[0, -far, AXLE], [0, far, AXLE]]);
        pen.line(beam, ink, 7, 0.55 * drawn, 18);
        pen.line(beam, WHITE, 1.8, 0.95 * drawn);
        const at = project([0, 0, AXLE]);
        pen.dot(at, 5, WHITE, drawn, ink);
        const wave = calm ? 0 : (running * 0.6) % 1;
        if (wave) pen.ring(at, 5 + 16 * wave, ink, 2, (1 - wave) * 0.8 * drawn);
        const dash = (nose - tail + 0.04) / DASHES;
        for (let i = 0; i < DASHES; i++) {
          const from = tail - 0.03 + i * dash;
          if (Math.abs(from) < drawn * 0.6) pen.line(line([[from, 0, AXLE], [from + dash / 2, 0, AXLE]]), WHITE, 1.4, 0.38 * drawn);
        }
      }
      const named = smooth(2.9, 3.4, time) * stays;
      if (named > 0.01) pen.text(tr('front'), project([nose + 0.045, 0, AXLE]), 14, 0.8 * named);
      const seen = smooth(3, 3.5, time) * stays;
      if (seen > 0.01) {
        const under = project([x, y, AXLE]);
        // (straight down while it isn't seen from above)
        if (high < 0.99) {
          pen.line([project([x, y, z + 0.01]), under], ink, 3, 0.7 * seen * (1 - high), 10);
          pen.dot(under, 3.5, WHITE, seen * (1 - high), ink);
        }
        // ahead or behind beside the right wheel, to the left or right behind the mower
        const beside = -(mower.halfTrack + 0.055);
        measured(pen, project, {from: [0, beside, AXLE], to: [x, beside, AXLE], across: [0, 0.02, 0], words: [x / 2, beside - 0.022, AXLE], align: 'left', value: x, ink, seen, lead: under});
        const behind = Math.min(x, tail) - 0.045;
        measured(pen, project, {from: [behind, 0, AXLE], to: [behind, y, AXLE], across: [0.02, 0, 0], words: [behind - 0.068, y / 2, AXLE], align: 'center', value: y, ink, seen, lead: under});
      }
      // what it hears from the sky
      if (calm) return;
      const top = project([x, y, z + ANTENNA_HIGH]);
      for (let i = 0; i < 3; i++) {
        const u = (running * 0.55 + i / 3) % 1;
        pen.ring(top, 10 + (1 - u) * 34, ink, 2.2, Math.sin(u * Math.PI) * 0.55 * comes(moment) * lerp(0.4, 1, high) * stays, 1, lerp(0.45, 0.88, high));
      }
    },
  };
}

interface Measure {
  from: Vec3;
  to: Vec3;
  // half of the marks at its ends
  across: Vec3;
  words: Vec3;
  align: CanvasTextAlign;
  value: number;
  ink: string;
  seen: number;
  // where the thin line to its end comes from
  lead: [number, number];
}
// a length with its value, none for 0
function measured(pen: Pen, project: (p: Vec3) => [number, number], {from, to, across, words, align, value, ink, seen, lead}: Measure) {
  const alpha = clamp(Math.abs(value) / 0.012) * seen;
  if (alpha < 0.02) return;
  const line = [project(from), project(to)];
  pen.line(line, ink, 6, 0.85 * alpha, 16);
  pen.line(line, WHITE, 2.2, alpha);
  for (const [px, py, pz] of [from, to]) {
    const [ax, ay, az] = across;
    pen.line([project([px - ax, py - ay, pz - az]), project([px + ax, py + ay, pz + az])], WHITE, 3, alpha, 6);
  }
  pen.line([lead, line[1]], ink, 1.6, 0.55 * alpha);
  pen.text(cmText(Math.abs(value)), project(words), 26, alpha, align);
}
