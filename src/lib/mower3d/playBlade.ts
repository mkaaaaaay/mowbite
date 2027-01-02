import {chain, lerp, moved, scaled, smooth, turnedZ, type Matrix} from './matrix';
import {asHologram, commands, isOn, lessMirror, loopAt, stillAt, TO_LIGHT, type Loop} from './playChain';
import {presses, pressName} from './playWheels';
import {PALE, propped, restOn, signals, STAGE_ASPECT, type Signs, type Work} from './propped';
import {shapes} from './shapes';
import {demoAt} from './shows';
import {glider, type Moment, type StageMower, type StagePlay} from './stage';
import type {Thing, View} from './stageRenderer';
import {band} from './stageShapes';

// The blade's motor, its disc taken off: the stops by itself shown by a hologram, then the body is glass below and it's stopped
// by the STOP button, by lifting the front or by the bumper

const LOOPS: Record<string, Loop> = {
  on_off: {gone: 'off', long: 3.4, from: 1.7, stands: 1.7},
  lease: {gone: 'command', long: 3.4, from: 1.4, stands: 1.85},
  silent: {gone: 'computer', long: 3.6, from: 1.4, stands: 2.1},
};
// how fast it's shown turning (rad/s)
const RATE = 13;
// how far the front is lifted by the hologram, and by the one who does it (°)
const LIFT = 9;
// the disc comes off again after that long (s)
const AGAIN = 9;
// the body is glass up to there, next to how high its STOP button is
const GLASS = 0.74;
const FROM = 0.02;

export function playBlade(on: StageMower): StagePlay<Work> {
  const {mower, models} = on;
  const all = propped(on);
  const {look, frame} = all;
  const {place} = models.parts.blade;
  const [x, y, z] = place.slice(12, 15);
  const wide = mower.disc[1];
  const way = commands(on, frame.nose, 'cutter', [[x, y, 0.115]]);
  const press = presses(all, mower);
  const signs = signals();
  const [light, glass, motor, turn, lines, off, ghost, lifts] = [glider(TO_LIGHT), glider(0.7), glider(0.4), glider(), glider(0.4), glider(0.5), glider(0.4), glider(0.25)];
  const views: Record<string, View> = {
    off: look(-0.98, 0.2, 1.18, -0.01, 0.15),
    first: look(-1.05, 0.3, 1.08, -0.01, 0.14),
    then: look(-1.45, 0.36, 1.08, -0.01, 0.14),
    stop: look(-1.18, 0.44, 1.22, -0.01, 0.19),
    lift: look(-1.32, 0.24, 1.38, 0.03, 0.19),
    bumper: look(-0.7, 0.36, 1.34, 0.11, 0.15),
  };
  const viewOf = ({up, runs, part}: Work, loop: Loop | undefined, shows: number): [View, number] => {
    if (!up) return [views.off, 1.4];
    if (!runs) return [restOn(all), 1.4];
    if (loop) return shows < 1.2 && part === 'on_off' ? [views.first, 1.2] : [views.then, 7];
    return [(part && views[part]) || restOn(all), 1.5];
  };
  // s since the part is shown and since the disc comes off, how far the motor turned (rad), how much shows of the chain
  let [shows, comes, turned, shown]: number[] = [0, 0, 0, 0];
  let was: string | null = null;
  let loop: Loop | undefined;
  let [hold, sign]: [Matrix, Signs | null] = [moved(0, 0, 0), null];

  return {
    shapes: {
      ...all.shapes,
      ...way.shapes,
      ...press.shapes,
      bladeMotor: shapes(mower.disc).bladeMotor,
      spin: band(0.8 * wide, 0.3 * wide, {long: 2.97, flat: true}),
      spinShine: band(0.74 * wide, 0.81 * wide, {long: 3.1, bright: 0.8, soft: true, flat: true}),
      rim: band(0.8 * wide, 0.06 * wide, {flat: true}),
    },
    aspect: STAGE_ASPECT,
    shoot(work, moment) {
      const {calm, dt} = moment;
      const {up, runs, part, asks, input} = work;
      shows = part === was ? shows + dt : 0;
      was = part;
      comes = up ? 0 : comes + dt;
      if (part) loop = LOOPS[part];
      const by = runs ? loop : undefined;
      sign = signs(work, moment);
      const stands = all.stands(true, moment);
      const [lifted] = lifts.to([input && part === 'lift' ? 1 : 0], moment);
      hold = all.tipped(stands, LIFT * lifted);

      // it really turns only for the parts that are stopped by hand
      const real = runs && !!pressName(part);
      const u = by ? loopAt(by, shows, calm) : 0;
      const turns = by ? isOn(by, u) : real && !asks && !input;
      const [speed] = turn.to([turns ? 1 : 0], moment, turns ? 0.45 : by ? 0.3 : 0.1);
      if (!calm) turned += speed * RATE * dt;
      const [much] = light.to([by ? 1 : 0], moment);
      // (the glass once it's solid again)
      const [clear] = glass.to([real && (calm || much < 0.005) ? 1 : 0], moment);
      const [seen] = motor.to([by || real ? 1 : 0], moment);
      [shown] = lines.to([by ? 1 : 0], moment);

      const hub = chain(hold, moved(x, y, 0));
      const ring = chain(hub, moved(0, 0, z - 0.01), turnedZ(turned));
      const things: Thing[] = [];
      if (seen > 0.01) things.push({mesh: 'bladeMotor', model: hub, alone: true, tint: [0.2, 0.27, 0.4, 0.92], glow: [...sign.light, seen * lerp(0.05, 0.3, Math.max(speed, sign.red))]});
      for (const half of [0, Math.PI]) {
        const model = chain(ring, turnedZ(half));
        things.push({mesh: 'spin', model, as: 'light', over: true, tint: [...sign.bands, speed * seen]}, {mesh: 'spinShine', model, as: 'light', over: true, tint: [...sign.bands, 0.9 * speed * seen]});
      }
      const still = seen * (by ? stillAt(by, u) : sign.red);
      const rim = sign.red > 0.05 || sign.green > 0.3 ? sign.bands : PALE;
      if (still > 0.01) things.push({mesh: 'rim', model: ring, as: 'light', over: true, tint: [...rim, still]}, {mesh: 'rim', model: chain(ring, scaled(1.22, 1.22, 1)), as: 'light', over: true, tint: [...rim, 0.4 * still]});
      if (by || shown > 0.01) things.push(...way.things(hold, loop ?? LOOPS.on_off, u, sign, shown, moment));
      // before it starts a hologram of the disc comes off
      const [disc] = off.to([up ? 0 : 1], moment);
      if (disc > 0.01) things.push(discOff(comes % AGAIN, disc, calm));

      const helps = runs && part === 'lift' && !asks && !input;
      const [showsLift] = ghost.to([helps ? 1 : 0], moment);
      const top = GLASS * frame.stop[2];
      const pressed = press.on(work, sign, moment, hold);
      const [view, long] = viewOf(work, by, shows);
      return all.shoot(sign, moment, view, {
        long,
        mower: {
          hold,
          ...asHologram(much),
          ...(clear > 0.01 && {glass: {way: [0, 0, -1] as const, to: -lerp(FROM, top, clear), bright: 0.9 * (1 - clear)}}),
          ...(showsLift > 0.01 && {ghost: {hold: all.tipped(stands, LIFT * (calm ? 1 : demoAt('front_up', shows).done)), shown: 0.8 * showsLift, into: true}}),
          ...pressed.mower,
        },
        things: [...things, ...(pressed.things ?? [])],
        picture: lessMirror(Math.max(much, clear)),
      });
    },
    over(pen, project, _work, moment: Moment) {
      if (!sign) return;
      if (loop) way.over(pen, project, hold, loop, shows, sign.ink, shown, moment);
      press.over(pen, project, hold, sign, moment);
    },
  };

  // down from the motor, then out to the side
  function discOff(at: number, much: number, calm: boolean): Thing {
    const out = calm ? 0.5 : smooth(0.6, 1.9, at);
    const seen = calm ? 1 : 1 - smooth(AGAIN - 0.6, AGAIN, at);
    const down = 0.035 * smooth(0, 0.35, out);
    return {mesh: 'blade', model: chain(hold, moved(x + 0.02 * out, y - 0.36 * out, z - down), turnedZ(0.4 + 1.6 * out)), as: 'hologram', shown: much * seen};
  }
}
