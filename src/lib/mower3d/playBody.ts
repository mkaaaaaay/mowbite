import {cmText} from '../i18n';
import {BODY_SETTINGS, MOWER_MODELS, type BodySetting} from '../mowerBody';
import {chain, clamp, lerp, moved, scaled, smooth, TURN, turnedZ, type Vec3} from './matrix';
import {WHITE} from './play';
import {frameOf} from './shows';
import {AT_HOME, circle, comeNear, floorOf, glider, inkOf, isBack, LAMP, landed, lightOf, lookedInto, NO_SHEET, partOf, REST, ringOut, since, staysOf, sway, type StageMower, type StagePlay} from './stage';
import type {Glow, Picture, Scan, Thing} from './stageRenderer';
import {anyDisc, BODY_FROM, BODY_TO, bodyOfLight, wheelOf} from './stageShapes';

// A mower and its sizes: the model itself while it has those of one, else wheels, a blade disc and a body of light over them
// as big as typed. The field typed in says from where it's seen and which size is measured

export interface BodyShown {
  // the model with exactly these sizes (MOWER_MODELS), null for none
  model: string | null;
  // (m), null while nothing valid is typed: the last valid one stays, before there was any an example without a number
  sizes: Record<BodySetting, number | null>;
  examples: Partial<Record<BodySetting, number>>;
  field: BodySetting | null;
}
const EXAMPLES: Record<BodySetting, number> = {robot_width: 0.4, robot_front: 0.48, robot_rear: 0.14, mower_width: 0.18, blade_ahead: 0.2, blade_offset: 0};

const WHEEL = {r: 0.1, wide: 0.055};
const CASTER = {r: 0.045, wide: 0.03};
const DISC_AT = 0.045;
// how long the way to another field is (s)
const RIDE = 1.15;
// x: ahead of its middle, z: how high it's looked at
type Look = readonly [yaw: number, pitch: number, distance: number, x: number, z: number];
const REST_LOOK: Look = [REST.yaw, REST.pitch, 1.5, 0, 0.1];
const LOOKS: Record<BodySetting, Look> = {
  robot_width: [-0.1, 0.4, 1.45, 0.04, 0.1],
  robot_front: [0.12 - TURN / 4, 0.42, 1.5, 0, 0.09],
  robot_rear: [-0.42 - TURN / 4, 0.42, 1.42, -0.06, 0.09],
  mower_width: [-TURN / 2, 1.12, 1.36, 0, 0.06],
  blade_ahead: [0.3 - TURN / 2, 0.98, 1.36, 0, 0.06],
  blade_offset: [-TURN / 2, 1.12, 1.36, 0, 0.06],
};
const OF_BLADE: readonly (BodySetting | null)[] = ['mower_width', 'blade_ahead', 'blade_offset'];

// the edge of what it takes on the lawn, its corners rounded
function outline(width: number, front: number, rear: number): Vec3[] {
  const r = 0.035;
  const corners = [[front, width / 2, 0], [-rear, width / 2, 1], [-rear, -width / 2, 2], [front, -width / 2, 3]];
  const out = corners.flatMap(([x, y, quarter]) =>
    Array.from({length: 9}, (_, i): Vec3 => {
      const a = ((quarter + i / 8) * TURN) / 4;
      return [x - Math.sign(x) * r + r * Math.cos(a), y - Math.sign(y) * r + r * Math.sin(a), 0];
    }),
  );
  return [...out, out[0]];
}

// the one measured on a model, in short steps
function outlineOf(model: string): Vec3[] | null {
  const all = MOWER_MODELS.find((m) => m.key === model)?.outline;
  if (!all) return null;
  const long = [...all, all[0]];
  return long.slice(1).flatMap(([x, y], i) => Array.from({length: 6}, (_, k): Vec3 => [lerp(long[i][0], x, (k + 1) / 6), lerp(long[i][1], y, (k + 1) / 6), 0]));
}

// on: the mower it's shown on, as long as the sizes are its model's
export function playBody(on: StageMower | null): StagePlay<BodyShown> {
  const [ride, grow, melts, glass] = [glider(RIDE), glider(0.8), glider(1.1), glider(0.8)];
  const frame = on && frameOf(on.models);
  const high = on?.mower.height ?? 0;
  // how much of it is the body of light (0..1)
  let melted = 1;
  const change = since();
  const typed: Partial<Record<BodySetting, number>> = {};
  let now: Record<BodySetting, number>;
  let [field, before]: (BodySetting | null)[] = [null, null];
  let there = 0;

  return {
    shapes: {wheel: wheelOf(WHEEL.r, WHEEL.wide), caster: wheelOf(CASTER.r, CASTER.wide), disc: anyDisc(), body: bodyOfLight()},
    shoot(shown, moment) {
      const {time: running, dt, calm, saved} = moment;
      const time = calm ? Infinity : running;
      if (shown.field !== field) [before, field] = [field, shown.field];
      there = change(field ?? '', dt);
      for (const k of BODY_SETTINGS) typed[k] = shown.sizes[k] ?? typed[k];
      const values = grow.to(BODY_SETTINGS.map((k) => typed[k] ?? shown.examples[k] ?? EXAMPLES[k]), moment);
      now = Object.fromEntries(BODY_SETTINGS.map((k, i) => [k, values[i]])) as Record<BodySetting, number>;
      const {robot_width: width, robot_front: front, robot_rear: rear, mower_width: cut, blade_ahead: ahead, blade_offset: left} = now;
      const [yaw, pitch, distance, x, z] = ride.to(isBack(moment) || !field ? REST_LOOK : LOOKS[field], moment, isBack(moment) ? 1.4 : undefined);
      const [long, middle] = [front + rear, (front - rear) / 2];
      const steep = clamp((pitch - 0.5) / 0.5);
      const light = lightOf(moment);
      const blade = OF_BLADE.includes(field);
      [melted] = melts.to([on && shown.model ? 0 : 1], moment);
      const [clear] = glass.to([blade && !isBack(moment) ? 1 - melted : 0], moment);
      const shows = (reach: number): Scan | undefined => {
        const u = on ? smooth(0.6, 1, melted) : smooth(0.1, 0.7, time);
        return u < 1 ? {way: [0, 0, 1], to: lerp(-reach, reach, u), bright: 1} : undefined;
      };
      const glow: Glow = [...light, 0.14];
      const track = width / 2 - 0.045;
      const things: Thing[] = (melted > 0.6 ? [1, -1] : []).flatMap((side) => [
        {mesh: 'wheel', model: moved(0, side * track, WHEEL.r), glow, scan: shows(0.12)},
        {mesh: 'caster', model: moved(front * 0.74, side * track * 0.74, CASTER.r), glow, scan: shows(0.06)},
      ]);
      if (melted > 0.6) things.push({mesh: 'disc', model: chain(moved(ahead, left, DISC_AT), scaled(cut, cut, 0.3), turnedZ(0.2)), glow: blade ? [...light, 0.32] : glow});
      const grown = on ? melted : calm ? 1 : smooth(0.7, 2.4, time);
      if (grown > 0.005) things.push({
        mesh: 'body',
        as: 'body',
        model: chain(moved(-rear, 0, 0), scaled(long, width, 1)),
        shown: (blade ? 0.55 : 0.95) + 0.25 * grow.stir(),
        scan: grown < 0.995 ? {way: [0, 0, -1], to: -lerp(BODY_FROM - 0.025, BODY_TO + 0.04, grown), bright: 1.4} : undefined,
      });
      const gone = melted > 0.995;
      const built: Scan | undefined = melted > 0.005 ? {way: [0, 0, 1], to: lerp(high + 0.06, -0.03, melted), bright: 1} : undefined;
      const plain: Picture = {
        mower: !on || gone ? null : {hold: AT_HOME, raised: melted, built},
        things: [],
        floor: floorOf(moment),
        center: [middle, 0],
        ring: [Math.hypot(long / 2, width / 2) + 0.06, 0.7 + sway(moment, 1.4, 0.2), 0.7],
        color: light,
        pulses: calm ? [] : [ringOut(running - 0.15), ringOut(running - 2.3), ringOut(saved ?? -1)],
        mirror: 0.6 * (1 - steep * 0.6),
        key: LAMP,
        keyColor: [0.9, 0.95, 1.1],
        sheet: NO_SHEET,
      };
      const open = on && !gone ? lookedInto(plain, frame!, clear, [{mesh: 'blade', model: on.models.parts.blade.place, glow: [...light, 0.5 * clear]}]) : plain;
      const picture = {...open, things: [...open.things, ...things]};
      return {
        picture,
        view: {yaw: yaw + sway(moment, 0.5, 0.035), pitch, distance: distance * lerp(1, long / 0.68, 0.6) * comeNear(moment), target: [middle + x, 0, z]},
        beams: picture.floor * lerp(1, 0.35, steep),
      };
    },
    over(pen, project, {model}, moment) {
      const {time: running, calm} = moment;
      const time = calm ? Infinity : running;
      const spent = calm ? Infinity : there;
      const {robot_width: width, robot_front: front, robot_rear: rear, mower_width: cut, blade_ahead: ahead, blade_offset: left} = now;
      const [ink, stays] = [inkOf(moment), staysOf(moment)];
      const line = (...points: Vec3[]) => points.map(project);
      const edge = landed(1.6, 2.8, time) * stays;
      const measured = on && model ? outlineOf(model) : null;
      if (edge > 0.01) pen.line(partOf(line(...(measured ?? outline(width, front, rear))), edge), ink, 2.2, 0.55 * edge, 10);
      const drawn = landed(1.2, 2, time) * stays;
      const far = (width / 2 + 0.03) * drawn;
      if (drawn > 0.01) {
        const axle = line([0, -far, WHEEL.r], [0, far, WHEEL.r]);
        pen.line(axle, ink, 5, 0.5 * drawn, 14);
        pen.line(axle, WHITE, 1.6, 0.9 * drawn);
        pen.dot(project([0, 0, WHEEL.r]), 4, WHITE, drawn, ink);
      }
      // the size of the field with its value, the one before it fades
      const measure = (key: BodySetting, from: Vec3, to: Vec3, across: Vec3, words: Vec3) => {
        const comes = key === field ? landed(0.25, 0.95, spent) * stays : 0;
        const goes = key === before && !calm ? (1 - smooth(0, 0.4, spent)) * stays : 0;
        const alpha = Math.max(comes, goes);
        if (alpha < 0.02) return;
        const end = from.map((v, i) => lerp(v, to[i], comes || 1)) as unknown as Vec3;
        const whole = line(from, end);
        pen.line(whole, ink, 7, 0.85 * alpha, 18);
        pen.line(whole, WHITE, 2.4, alpha);
        for (const p of [from, end]) {
          const off = (by: number): Vec3 => [p[0] + across[0] * by, p[1] + across[1] * by, p[2]];
          pen.line(line(off(-0.022), off(0.022)), WHITE, 3.2, alpha, 6);
        }
        if (typed[key] !== undefined) pen.text(cmText(now[key]), project(words), 30, alpha);
      };
      // thin lines from the mower out to it
      const lead = landed(0.15, 0.75, spent) * stays;
      const [out, beside] = [front + 0.055, -(width / 2 + 0.06)];
      if (field === 'robot_width') for (const side of [1, -1]) pen.line(line([(front - rear) / 2, (side * width) / 2, 0], [lerp((front - rear) / 2, out, lead), (side * width) / 2, 0]), ink, 1.6, 0.6 * lead, 6);
      if (field === 'robot_front' || field === 'robot_rear') pen.line(line([0, 0.045 - width / 2, WHEEL.r], [0, beside, 0]), ink, 1.8, 0.7 * lead, 6);
      measure('robot_width', [out, -width / 2, 0], [out, width / 2, 0], [1, 0, 0], [out + 0.075, 0, 0]);
      measure('robot_front', [0, beside, 0], [front, beside, 0], [0, 1, 0], [front / 2, beside - 0.085, 0]);
      measure('robot_rear', [0, beside, 0], [-rear, beside, 0], [0, 1, 0], [-rear / 2, beside - 0.085, 0]);
      measure('mower_width', [ahead, left - cut / 2, 0.05], [ahead, left + cut / 2, 0.05], [1, 0, 0], [ahead + cut / 2 + 0.05, left, 0.05]);
      // (clear of the disc)
      measure('blade_ahead', [0, left, WHEEL.r], [ahead, left, 0.05], [0, 1, 0], [ahead / 2, left + Math.max(0.125, cut / 2 + 0.05), 0.07]);
      // (behind the disc, on it nothing could be read)
      const behind = ahead - cut / 2 - 0.03;
      if (field === 'blade_offset') for (const y of [0, left]) pen.line(line([ahead, y, 0.05], [lerp(ahead, behind, lead), y, 0.05]), ink, 1.6, 0.6 * lead, 6);
      measure('blade_offset', [behind, 0, 0.05], [behind, left, 0.05], [1, 0, 0], [behind - 0.055, left / 2, 0.05]);
      if (OF_BLADE.includes(field)) {
        const share = landed(0.1, 0.9, spent) * stays;
        if (share > 0.01) pen.line(partOf(line(...circle(72, (a) => [ahead + (cut / 2) * Math.cos(a), left + (cut / 2) * Math.sin(a), DISC_AT])), share), ink, 2.6, 0.9 * share, 12);
      }
    },
  };
}
