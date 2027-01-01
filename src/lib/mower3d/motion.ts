import type {LightEffect} from '../light';
import type {Pose} from '../poseEaser';
import {bladeSpin} from '../sensorLimits';
import type {Glow} from './glow';
import {ledColors} from './leds';
import {clamp, lerp, TURN, wrapped} from './matrix';
import type {LiveSample, Tilt} from './liveChannel';
import type {LoadedModels} from './models';
import type {Mower3d, Rise} from './mower';
import {LEDS, type Rgb, type Scene, type Tint} from './renderer';
import {easedLight, passing, STUDIO, type Surroundings, type Weather3d} from './surroundings';

// What moves in the 3D view, from what the mower sends: the wheels go by the way its position took, so nothing goes on
// once none come

// what the view shows, as last known
export interface Live {
  // no data: gray and still, as it was seen last
  data: boolean;
  // the mower and its station's place on the map: where it stands in it, one that backs in against the station's heading
  pose: Pose | null;
  // m/s, never below 0: which way it goes is seen from its poses
  speed: number;
  dock: Pose | null;
  docked: boolean;
  // how it stands and its wheels turn as measured, null where it doesn't say
  tilt: Tilt | null;
  wheels: LiveSample['wheels'];
  // the blade's, 0 while it's unknown
  rpm: number;
  lifted: boolean;
  // what glows on it (lib/mower3d/glow)
  glow: Glow | null;
  led: LightEffect | null;
  // 0..1
  charge: number;
  // the parts inside to see, in their colors
  tints: Scene['tints'] | null;
  // its way ahead drawn on the lawn
  track: boolean;
  // its maker's logo on it
  logo: boolean;
  // the lawn cut round it (lib/mower3d/mown)
  mown: Float32Array | null;
  // null: the light of the studio
  light: Surroundings | null;
  weather: Weather3d | null;
}
// the mower by itself in the light of the studio, nothing of what it sends
export const STILL: Live = {
  data: true,
  pose: null,
  speed: 0,
  dock: null,
  docked: false,
  tilt: null,
  wheels: null,
  rpm: 0,
  lifted: false,
  glow: null,
  led: null,
  charge: 1,
  tints: null,
  track: false,
  logo: true,
  mown: null,
  light: null,
  weather: null,
};

// where a mower's wheels are (m), a wheel stands as high as its radius. the front ones turned outwards (rad), or casters
// that trail the point they swing round
interface Wheels {
  r: number;
  halfTrack: number;
  front: {ahead: number; side: number; r: number; turn: number; trail?: number};
}
export function wheelsOf({halfTrack}: Mower3d, {parts, trail}: Pick<LoadedModels, 'parts' | 'trail'>): Wheels {
  const {place} = parts.frontLeft;
  const [ahead, side, r] = place.slice(12);
  return {r: parts.left.place[14], halfTrack, front: {ahead, side, r, turn: Math.atan2(-place[1], place[0]), trail}};
}
// further than this from one picture to the next isn't driving (m, rad): a jump of the position
const JUMP = {far: 0.3, turn: 0.6};
// slower than this the way ahead isn't shown (m/s), tighter than this it isn't bent (1/m)
const CREEP = 0.02;
const MOST_BEND = 2.5;
const LIFTED = 0.075; // m
// the ground is drawn this steep at most (rad), a mower carried off can stand any way
const STEEPEST = 0.6;
const LEVEL: Tilt = {pitch: 0, roll: 0};
// the station is drawn within this (m), and the mower drives on its plate only this far beside its middle (m) and across (rad)
const DOCK_NEAR = 1.7;
const BESIDE = 0.2;
const ACROSS = 0.8;
// the drawn blade turns this fast at most (rad/s), faster it's a blur anyway
const BLADE_SPEED = 26;
// how hard a caster the wrong way round is pulled at least (1: square to its way)
const LEAST_PULL = 0.3;
const DARK: Rgb[] = Array.from({length: LEDS}, () => [0, 0, 0]);
const NO_TINTS: Scene['tints'] = {};
// what's left of the light round something that glows, more at night: the mower stays to see
const DIM: Record<Glow['why'], number> = {stop: 0.34, heat: 0.5};
const NIGHT_DIM = 0.75;
// a glow breathes this slowly (s), down to LEAST_BRIGHT
const BREATH = 3;
const LEAST_BRIGHT = 0.75;

// how far each wheel rolled between two poses (m), null for a jump. ahead: along its heading
export function rolled(from: Pose, to: Pose, {halfTrack, front}: Wheels): {ahead: number; turn: number; left: number; right: number; frontLeft: number; frontRight: number} | null {
  const [dx, dy, turn] = [to.x - from.x, to.y - from.y, wrapped(to.heading - from.heading)];
  if (Math.hypot(dx, dy) > JUMP.far || Math.abs(turn) > JUMP.turn) return null;
  const mid = from.heading + turn / 2;
  const ahead = dx * Math.cos(mid) + dy * Math.sin(mid);
  const [c, s] = [Math.cos(front.turn), Math.sin(front.turn)];
  return {
    ahead,
    turn,
    left: ahead - turn * halfTrack,
    right: ahead + turn * halfTrack,
    frontLeft: (ahead - turn * front.side) * c - turn * front.ahead * s,
    frontRight: (ahead + turn * front.side) * c + turn * front.ahead * s,
  };
}

// which way a caster points after the mower went that far (rad), left: how far to the left of the middle it is (m). it
// swings behind the way its own point takes, pointing straight against it too
export function swung(angle: number, {ahead, turn}: {ahead: number; turn: number}, left: number, {ahead: far}: {ahead: number}, trail: number): number {
  const [vx, vy] = [ahead - turn * left, turn * far];
  const off = Math.atan2(vy, vx) - angle;
  const s = Math.sin(off);
  const pull = Math.cos(off) < 0 ? (s < 0 ? -1 : 1) * Math.max(Math.abs(s), LEAST_PULL) : s;
  return angle + Math.min(1, Math.hypot(vx, vy) / trail) * pull;
}

// the station seen from the mower, standing the way the mower does in it
export function dockFrom(pose: Pose, dock: Pose, backs = false): {x: number; y: number; turn: number} {
  const [dx, dy] = [dock.x - pose.x, dock.y - pose.y];
  const [c, s] = [Math.cos(pose.heading), Math.sin(pose.heading)];
  return {x: c * dx + s * dy, y: -s * dx + c * dy, turn: wrapped(dock.heading + (backs ? Math.PI : 0) - pose.heading)};
}

// how high a wheel stands with the mower's point there (m)
function heightAt(rise: Rise = [], x: number): number {
  const i = rise.findIndex(([at]) => at > x);
  if (i < 0) return rise[rise.length - 1]?.[1] ?? 0;
  if (i === 0) return rise[0][1];
  const [[a, from], [b, to]] = [rise[i - 1], rise[i]];
  return lerp(from, to, (x - a) / (b - a));
}
export function riseOn({x, y, turn}: {x: number; y: number; turn: number}, {dock}: Mower3d): Scene['rise'] {
  // the mower seen from its place on the contacts
  const [ahead, left] = [-Math.cos(turn) * x - Math.sin(turn) * y, Math.sin(turn) * x - Math.cos(turn) * y];
  const on = clamp((BESIDE - Math.abs(left)) / 0.05, 0, 1) * clamp((ACROSS - Math.abs(turn)) / 0.3, 0, 1);
  return {rear: on * heightAt(dock.rear, ahead), front: on * heightAt(dock.front, ahead)};
}

interface Motion {
  // the scene at a time (ms)
  step(now: number, live: Live): Scene;
  // the wind's time (s), it stands still without data
  air(): number;
  // Live's speed eased, back is negative
  speed(): number;
  // Live's tilt eased
  tilt(): Tilt | null;
}

// calm: for a device set to less motion, everything in its place at once and nothing goes round
export function createMotion(calm: boolean, mower: Mower3d, models: LoadedModels): Motion {
  const at = wheelsOf(mower, models);
  const {trail} = at.front;
  let last: {at: number; pose: Pose | null} | null = null;
  let speed = 0;
  // along its heading as the poses go (m/s)
  let pace = 0;
  let bend = 0;
  let back = false;
  let shown = 0;
  let tilt: Tilt | null = null;
  let ground = LEVEL;
  let spin = 0;
  let blade = 0;
  let lift = 0;
  let inside = 0;
  let glowing: Record<string, number> = {};
  let dim = 1;
  let seated = 0;
  let tints = NO_TINTS;
  let light: Surroundings | null = null;
  let band: Float32Array | null = null;
  let cut = 0;
  let air = 1;
  let breeze = 0;
  const wheels = {left: 0, right: 0, frontLeft: 0, frontRight: 0};
  const roll = (name: keyof typeof wheels, m: number, r: number) => {
    wheels[name] = (wheels[name] + m / r) % TURN;
  };
  return {
    speed: () => speed,
    tilt: () => tilt,
    air: () => air,
    step(now, live) {
      const since = last ? (now - last.at) / 1000 : 0;
      const dt = Math.min(0.1, since);
      const toward = (from: number, to: number, rate: number) => (calm || !last ? to : lerp(from, to, Math.min(1, dt * rate)));
      const {pose, data} = live;
      breeze = toward(breeze, data ? 1 : 0, 2);
      air += dt * breeze;
      const way = data && pose && last?.pose && dt > 0 ? rolled(last.pose, pose, at) : null;
      pace = toward(pace, way ? way.ahead / since : 0, 5);
      speed = toward(speed, !data ? 0 : pace < 0 ? -live.speed : live.speed, 5);
      const turned = data && live.wheels ? {left: live.wheels.left * dt, right: live.wheels.right * dt} : way;
      if (turned && !calm) {
        roll('left', turned.left, at.r);
        roll('right', turned.right, at.r);
      }
      if (way && !calm) {
        if (trail === undefined) {
          roll('frontLeft', way.frontLeft, at.front.r);
          roll('frontRight', way.frontRight, at.front.r);
        } else {
          wheels.frontLeft = swung(wheels.frontLeft, way, at.front.side, at.front, trail);
          wheels.frontRight = swung(wheels.frontRight, way, -at.front.side, at.front, trail);
        }
      }

      // on the station it's drawn on its plate
      const tilted = (from: Tilt, to: Tilt): Tilt => ({pitch: toward(from.pitch, to.pitch, 8), roll: toward(from.roll, to.roll, 8)});
      const lies = data ? live.tilt : null;
      tilt = lies && tilted(tilt ?? lies, lies);
      if (data) ground = tilted(ground, lies && !live.docked ? {pitch: clamp(lies.pitch, -STEEPEST, STEEPEST), roll: clamp(lies.roll, -STEEPEST, STEEPEST)} : LEVEL);

      // the way ahead: bent like the one just driven. it changes sides only while it's faded out
      const moving = live.track && data && !live.docked && Math.abs(pace) > CREEP;
      const reverse = pace < 0;
      if (moving && way && Math.abs(way.ahead) > 1e-4) bend = toward(bend, Math.max(-MOST_BEND, Math.min(MOST_BEND, way.turn / way.ahead)), 4);
      if (shown < 0.05) back = reverse;
      shown = toward(shown, moving && back === reverse ? 1 : 0, 7);

      const turns = data ? bladeSpin(live.rpm) : 0;
      spin = toward(spin, Math.abs(turns), 1.5);
      if (!calm) blade = (blade - dt * BLADE_SPEED * spin * (turns < 0 ? -1 : 1)) % TURN;
      lift = toward(lift, live.lifted ? LIFTED : 0, 6);
      const glow = data ? live.glow : null;
      const open = data && (live.tints !== null || glow?.why === 'heat');
      if (open) tints = live.tints ?? NO_TINTS;
      inside = toward(inside, open ? 1 : 0, 6);

      // the station where the map has it, exactly under a mower standing on its contacts: the position is off by a few cm
      seated = toward(seated, live.docked ? 1 : 0, 3);
      let dock: Scene['dock'] = null;
      const d = pose && live.dock ? dockFrom(pose, live.dock, mower.dock.backs) : live.docked ? {x: 0, y: 0, turn: 0} : null;
      if (d && (live.docked || Math.hypot(d.x, d.y) < DOCK_NEAR)) dock = {x: d.x * (1 - seated), y: d.y * (1 - seated), turn: d.turn * (1 - seated)};

      if (live.mown) band = live.mown;
      cut = toward(cut, live.mown ? 1 : 0, 3);

      const target = live.light;
      light = !target ? null : light && !calm && last ? easedLight(light, target, Math.min(1, dt * 2.6)) : target;
      const time = now / 1000;
      const lit = light && live.weather && data && !calm ? passing(light, live.weather, time) : light;

      // at once without data, it's all gray then
      const parts = data ? [...new Set([...Object.keys(glowing), ...(glow?.parts ?? [])])] : [];
      glowing = Object.fromEntries(parts.map((part) => [part, toward(glowing[part] ?? 0, glow?.parts.includes(part) ? 1 : 0, 6)]));
      dim = data ? toward(dim, glow ? Math.max(DIM[glow.why], NIGHT_DIM * (light?.night ?? 0)) : 1, 6) : 1;

      last = {at: now, pose};
      return {
        pose: pose ?? {x: 0, y: 0, heading: 0},
        ...ground,
        lift,
        rise: dock ? riseOn(dock, mower) : {rear: 0, front: 0},
        wheels: {...wheels},
        blade,
        blur: spin * spin,
        leds: data && live.led && models.parts.lights ? ledColors(live.led, LEDS, calm ? (live.led.period ?? 1) / 2 : time, live.charge) : DARK,
        inside,
        tints,
        charge: live.charge,
        dock,
        track: shown > 0.01 ? {bend, back, shown} : null,
        mown: band && cut > 0.01 ? {band, shown: cut} : null,
        light: lit ?? STUDIO,
        gray: !data,
        logo: live.logo,
        glow: {lit: glowing, dim, bright: calm ? 1 : lerp(LEAST_BRIGHT, 1, 0.5 + 0.5 * Math.cos((time / BREATH) * TURN))},
      };
    },
  };
}

// the colors of the parts inside: fine, or past the limit
export const FINE: Tint = [0.3, 0.74, 0.4, 1];
export const HOT: Tint = [0.95, 0.26, 0.16, 1];
