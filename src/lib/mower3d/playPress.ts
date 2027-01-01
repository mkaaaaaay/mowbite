import {clamp, type Vec3} from './matrix';
import type {Mower3d} from './mower';
import {BLUE, burst, DOES, GREEN, hologramOf, LIT, MOVED, NIGHT, RED, stepper, WAITS, WHITE, type Now, type Play} from './play';
import {arrowAt, ARROWS, arrowShown, hopAt, liftedBy, liftOf, pressedAt, pressedFor, pressOf, type LiftName, type PressName} from './presses';
import {demoAt, swayed, type Frame} from './shows';
import type {Surroundings} from './surroundings';

// The safety inputs' parts: arrows run to where it's pressed and it gives way, or a hologram lifts the mower. Red once its
// emergency came

// lifted that far by the hologram (°)
const LIFT = 9;
// linear: the button is small and glows by itself, the bumper lights the lawn too
const GLOW: Record<'stop' | 'bumper', Vec3> = {stop: [0.05, 0.28, 0.85], bumper: [0.12, 0.5, 1.5]};
// from below it would be too dark
const BELOW: Surroundings = {...NIGHT, sky: [1.5, 1.7, 2.2], exposure: 1.7};
const RING_S = 0.75;

export function playPress(frame: Frame, mower: Mower3d, name: LiftName | PressName): Play {
  const press = pressOf(frame, mower, name);
  const {part, lift} = press;
  // s since it's shown and since its emergency came or its part is done, where everything is under way
  let [time, since, was] = [0, 0, ''];
  let [own, ghost, seen, deep, blue, red, arrows] = [0, 0, 0, 0, 0, 0, 0];
  const stateOf = ({shown}: Now) => (shown.got ? 'got' : shown.came ? 'came' : 'waits');
  return {
    arrange(scene, now, dt) {
      const {shown, tilt, calm} = now;
      const state = stateOf(now);
      const waits = state === 'waits';
      const step = stepper(calm, dt);
      if (state !== was) [since, was] = [0, state];
      time += dt;
      since += dt;
      const pressed = calm ? 0 : pressedAt(time);
      deep = step(deep, state === 'came' ? 1 : waits ? pressed : 0);
      blue = step(blue, waits ? (calm ? 0.75 : 0.45 + 0.3 * Math.sin(time * 5) + 0.25 * pressed) : 0);
      red = step(red, state === 'came' || (lift && shown.stop) ? 1 : 0);
      arrows = step(arrows, waits ? 1 : 0);
      const glows = part === 'stop' || part === 'bumper';
      const lit = lift ? {stop: red} : glows ? {[part]: Math.max(blue, red)} : {};
      const dressed = {
        ...scene,
        light: part === 'grip' ? BELOW : NIGHT,
        leds: LIT,
        press: {stop: part === 'stop' ? deep * press.deep : 0, bumper: part === 'bumper' ? deep * press.deep : 0},
        glow: {lit, bright: 1, dim: part === 'grip' ? 1 : 1 - 0.35 * red, ...(glows && red < 0.05 && {color: GLOW[part]})},
      };
      if (!lift) return dressed;
      own = step(own, tilt && !shown.got ? liftedBy(lift, tilt) : 0);
      // (a brief lift is never held)
      const brief = lift === 'lift_short';
      const helps = shown.waits && !brief && own > MOVED;
      const target = LIFT * (calm || helps ? 1 : brief ? hopAt(time) : demoAt('front_up', time).done);
      ghost = helps ? step(ghost, target) : target;
      seen = step(seen, waits ? (helps ? WAITS : DOES) : 0);
      return {
        ...dressed,
        hold: liftOf(frame, lift, own),
        raised: clamp(own / LIFT),
        hologram: hologramOf(liftOf(frame, lift, ghost), seen, time, calm),
      };
    },
    camera: ({calm}) => swayed(press.look, time, calm),
    over(pen, project, now) {
      const state = stateOf(now);
      const at = project(press.at);
      if (part === 'grip') {
        const {front, rear} = mower.grip!;
        const corner = ([x, y, z]: Vec3, side: number) => project([x - deep * press.deep, side * y, z]);
        const bar = [corner(front, 1), corner(rear, 1), corner(rear, -1), corner(front, -1)];
        const [color, shown] = red > 0.05 ? [RED, red] : [BLUE, blue];
        pen.line([...bar, bar[0]], color, 12, 0.35 * shown, 8);
        pen.area(bar, color, shown);
        pen.area(bar, WHITE, 0.35 * shown);
      }
      if (arrows > 0.01) {
        const [[x0, y0], [x1, y1]] = [project(press.from, true), project(press.to, true)];
        const far = Math.hypot(x1 - x0, y1 - y0) || 1;
        const [x, y] = [(x1 - x0) / far, (y1 - y0) / far];
        for (let i = 0; i < ARROWS; i++) {
          const way = now.calm ? (i + 0.5) / ARROWS : arrowAt(i, time);
          const [tipX, tipY, big] = [x0 + (x1 - x0) * way, y0 + (y1 - y0) * way, 9 + 5 * way];
          const side = (s: number): [number, number] => [tipX - x * big + s * y * big * 1.25, tipY - y * big - s * x * big * 1.25];
          const arrow: [number, number][] = [side(-1), [tipX, tipY], side(1)];
          const alpha = arrows * arrowShown(way);
          pen.line(arrow, BLUE, 6, alpha, 10);
          pen.line(arrow, WHITE, 2.2, 0.85 * alpha);
        }
      }
      if (now.calm) return null;
      const ring = (t: number, color: string, wide = 80) => burst(pen, at, t / RING_S, color, wide, 0.7);
      if (state === 'waits' && !lift) ring(pressedFor(time), BLUE, 45);
      if (state === 'came') {
        ring(since, RED);
        ring(since - 0.22, RED, 110);
      }
      if (state === 'got') ring(since, GREEN);
      return null;
    },
  };
}
