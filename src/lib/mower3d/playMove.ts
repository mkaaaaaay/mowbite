import {clamp, DEGREE} from './matrix';
import {BLUE, burst, DOES, GREEN, hologramOf, LIT, MOVED, NIGHT, RED, stepper, WAITS, WHITE, type Now, type Play} from './play';
import {demoAt, holdOf, lookAt, MARK, MOVES, onArc, type Frame, type MoveName} from './shows';

// The motion sensor's parts: a hologram does the move, the mower itself goes along with the angle measured, an arc says how
// far it has to go

// a part done stays as it was before the mower is put down, a ring runs out meanwhile (s)
const STAYS = 0.7;
// how long a turned one takes down (s)
const DOWN = 0.5;
// how long the emergency stop takes to come (s)
const HOLD = 3;

// the step says the angle of this move only once it's over, the live channel has it before
export const byLive = (move: string) => move === 'tilt_stop';

export function playMove(frame: Frame, move: MoveName): Play {
  const {need: usual, past, room, every} = MOVES[move];
  const [live, turns] = [byLive(move), move === 'turn_left'];
  // s since the move is shown and since its part is done, where everything is under way
  let [time, since, done] = [0, 0, false];
  let [own, ghost, seen, stop, held] = [0, 0, 0, 0, 0];
  const measured = ({shown, tilt}: Now): number | null => {
    if (!live || !shown.waits) return shown.angle;
    return tilt && Math.max(Math.abs(tilt.pitch), Math.abs(tilt.roll)) / DEGREE;
  };
  return {
    arrange(scene, now, dt) {
      const {shown, calm} = now;
      const {got, waits, level} = shown;
      const need = shown.need ?? usual;
      const full = need + past;
      const step = stepper(calm, dt);
      if (got !== done) [since, done] = [0, got];
      time += dt;
      since += dt;
      const angle = measured(now);
      // (a turned mower stays where it is)
      own = step(own, got && !turns && since > STAYS ? 0 : (angle ?? (got ? own : 0)));
      const at = Math.max(0, own);
      const demo = calm ? {done: 1, shown: 1} : demoAt(move, time);
      const helps = waits && at > MOVED;
      const target = full * (level ? 0 : helps ? 1 : demo.done);
      ghost = helps || level ? step(ghost, target) : target;
      seen = step(seen, got ? 0 : helps ? WAITS : DOES * demo.shown);
      stop = step(stop, shown.stop ? 1 : 0);
      held = live && waits && at >= need ? Math.min(0.97, held + dt / HOLD) : 0;
      const raised = turns ? clamp(at / 5) * (got ? 1 - clamp((since - STAYS) / DOWN) : 1) : 1;
      return {
        ...scene,
        hold: holdOf(frame, move, own, raised),
        raised: turns ? raised * 0.75 : clamp((at / full) * 1.6),
        hologram: hologramOf(holdOf(frame, move, ghost, turns ? clamp(ghost / 5) : 1), seen, time, calm),
        light: NIGHT,
        leds: LIT,
        glow: {lit: {stop}, bright: 1, dim: 1 - 0.35 * stop},
      };
    },
    camera: ({calm}) => lookAt(frame, move, time, calm),
    over(pen, project, now) {
      const {shown, calm} = now;
      const {got, waits} = shown;
      const need = shown.need ?? usual;
      const end = need + room;
      const point = (a: number, far = 0) => project(onArc(frame, move, a, far), true);
      const arc = (from: number, to: number) => Array.from({length: 33}, (_, i) => point(from + ((to - from) * i) / 32));
      // the mower's own angle once it's moved, the hologram's until then
      const says = waits && measured(now) !== null && own > 0.6;
      const mine = says || got;
      const at = Math.min(end, mine ? Math.max(0, own) : ghost);
      const alpha = mine ? 1 : Math.min(1, seen / DOES);
      const color = shown.stop && got ? RED : got ? GREEN : BLUE;
      pen.line(arc(0, end), WHITE, 7, 0.16);
      for (let i = 0; i * MARK <= end; i++) pen.line([point(i * MARK, 0.022), point(i * MARK, i % every ? 0.04 : 0.055)], WHITE, i % every ? 1.5 : 2, i * MARK <= at ? 0.9 : 0.35);
      pen.line([point(need, -0.022), point(need, 0.075)], got ? GREEN : WHITE, 3.5);
      if (at > 0.3) {
        pen.line(arc(0, at), color, 7, alpha * (mine ? 1 : 0.65), 14);
        pen.line(arc(Math.max(0, at - 4), at), WHITE, 2.5, 0.7 * alpha);
      }
      const tip = point(at);
      pen.dot(tip, 6.5, WHITE, alpha, color);
      if (held > 0) {
        pen.ring(tip, 13, WHITE, 4, 0.25);
        pen.ring(tip, 13, WHITE, 4, 1, held);
      }
      if (got && !calm) burst(pen, tip, since / STAYS, GREEN, 70);
      return says ? own : null;
    },
  };
}
