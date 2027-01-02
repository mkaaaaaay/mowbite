import {laid, lightsInto, soft, tile} from './garden';
import {chain, clamp, DEGREE, lerp, moved, scaled, smooth, turnedZ, type Matrix, type Vec3} from './matrix';
import {burst, GREEN, RED, WHITE} from './play';
import {PALE, propped, restOn, signals, STAGE_ASPECT, type Signs, type Work} from './propped';
import {AT_NOSE, CAME, presses, RING_S} from './playWheels';
import {box, type Corner} from './shapes';
import {follow} from './shows';
import {AT_HOME, glider, swung, type StageMower, type StagePlay} from './stage';
import type {Thing, View} from './stageRenderer';

// The step that drives on the ground: the mower stays in the middle and the floor runs by under it. Nobody reports how far it
// is, so each part starts over until the mower says it passed

// a part over and over (s): driving, then what's left of it
const [STRAIGHT, TURNED, BUMPS] = [4.3, 3.8, 3.9];
// how far straight on, a mark that far apart (m), and how far round (rad)
const [FAR, MARK, ROUND] = [2, 0.25, 90 * DEGREE];
// how fast it drives back and against something (m/s)
const [BACK, SLOW] = [-0.32, 0.16];
// how far off that is at first and how near it gets by itself (m)
const [AWAY, NEAR] = [0.42, 0.04];

// something heavy with a padding, its front side at 0
const [CASE, EDGE, STRAP, PAD]: Vec3[] = [[0.03, 0.036, 0.05], [0.055, 0.065, 0.09], [0.075, 0.09, 0.13], [0.05, 0.13, 0.3]];
const HIGH = 0.205;
const crate = (): Corner[] => [
  ...box([0.1, -0.2, 0], [0.3, 0.2, 0.2], CASE, 0.6),
  ...box([0.093, -0.207, 0.182], [0.307, 0.207, 0.2], EDGE, 0.5),
  ...[-0.12, 0.12].flatMap((y) => box([0.093, y - 0.014, 0], [0.307, y + 0.014, HIGH], STRAP, 0.5)),
  ...[0, 1, 2, 3].flatMap((i) => {
    const y = -0.232 + i * 0.118;
    return [[0, 0.012], [0.012, 0]].flatMap(([x, in_]) => box([x, y + in_, 0.012 + in_], [0.093, y + 0.11 - in_, 0.19 - in_], PAD, 0.95));
  }),
];

export function playGround(on: StageMower): StagePlay<Work> {
  const all = propped(on);
  const {look, frame, size} = all;
  const {big} = size;
  const press = presses(all, on.mower);
  const signs = signals();
  const [tracks, arcs, boxes, bumped] = [glider(0.4), glider(0.3), glider(0.6), glider(0.1)];
  const views: Record<string, View> = {
    straight: look(-1.02, 0.36, 1.62, 0.09, 0.1),
    turn: look(-0.72, 0.74, 1.85, -0.09, 0.05),
    stop: look(-2.1, 0.44, 1.5, -0.05, 0.14),
    bumper: look(-1.42, 0.27, 1.72, 0.25, 0.1),
  };
  const r = all.wheels[0].at[2];
  // s since the part began, how far it drove in it (m) and is turned (rad), how far off what it bumps against is (m), how far
  // its wheels turned (rad)
  let [time, drove, angle, off]: number[] = [0, 0, 0, AWAY];
  let turned = {left: 0, right: 0};
  let [was, last, arc]: [string | null, string | null, number] = [null, null, 0];
  let [hold, sign]: [Matrix, Signs | null] = [AT_HOME, null];

  return {
    shapes: {...all.shapes, ...press.shapes, tile: tile(), soft: soft(), crate: crate()},
    aspect: STAGE_ASPECT,
    shoot(work, moment) {
      const {calm, dt} = moment;
      const {part, input} = work;
      if (part !== was) {
        time = 0;
        if (part === 'straight') drove = 0;
        if (part === 'bumper') off = AWAY;
      } else time += dt;
      was = part;
      last = part ?? last;
      sign = signs(work, moment);

      const [around, before, turnedBefore] = [time % (part === 'straight' ? STRAIGHT : part === 'turn' ? TURNED : BUMPS), drove, angle];
      if (part === 'straight') drove = calm ? FAR : FAR * swung(0.2, 3.3, around);
      if (part === 'stop' && !input && !calm) drove += BACK * dt;
      if (part === 'bumper') {
        const nears = input ? 0 : calm ? NEAR : lerp(AWAY, NEAR, clamp((around - 0.3) / 2.6));
        off = input ? (calm ? 0 : follow(off, 0, dt, 1e-9)) : nears;
        if (!calm && !input && around > 0.3 && around < 2.9) drove += SLOW * dt;
      }
      angle = part !== 'turn' ? (calm ? 0 : follow(angle, 0, dt, 0.01)) : calm ? ROUND : ROUND * (swung(0.1, 1.4, around) - swung(1.75, 3.05, around));
      // (not where a part starts over)
      const went = Math.abs(drove - before) < 0.3 ? drove - before : 0;
      const swings = (angle - turnedBefore) * on.mower.halfTrack;
      if (!calm) turned = {left: turned.left + (went - swings) / r, right: turned.right + (went + swings) / r};
      hold = turnedZ(angle);

      // the way under it: both wheels' tracks and marks across, those of the 2 m longer
      const [track] = tracks.to([part && part !== 'turn' ? 1 : 0], moment);
      const again = part === 'straight' && !calm ? smooth(0, 0.3, around) * (1 - smooth(STRAIGHT - 0.3, STRAIGHT, around)) : 1;
      const things: Thing[] = [];
      const lit = lightsInto(things);
      for (const s of [-1, 1]) {
        lit('soft', laid(size.mid, s * on.mower.halfTrack, 1.9, 0.05), sign.bands, 0.5 * track);
        lit('tile', laid(size.mid, s * on.mower.halfTrack, 1.9, 0.004), sign.bands, 0.8 * track);
      }
      const first = Math.ceil((drove - frame.nose - 0.75) / MARK);
      for (let i = first; i * MARK - drove + frame.nose < 1.35; i++) {
        const x = frame.nose + i * MARK - drove;
        const goal = part === 'straight' && (i === 0 || i * MARK === FAR);
        if (part === 'straight' && (i < 0 || i * MARK > FAR)) continue;
        const shown = track * again * smooth(-0.75, -0.55, x) * (1 - smooth(1, 1.35, x));
        lit('tile', laid(x, 0, goal ? 0.014 : 0.006, goal ? 0.62 : 0.4), goal ? PALE : sign.bands, shown * (goal ? 1 : i % 4 ? 0.45 : 0.8));
      }

      // what it drives against grows up out of light
      const [there] = boxes.to([part === 'bumper' ? 1 : 0], moment, 0.6);
      const comes = part === 'bumper' && !calm && !input ? smooth(0, 0.45, around) * (1 - smooth(BUMPS - 0.45, BUMPS, around)) : 1;
      const stands = there * comes;
      const [red] = bumped.to([part === 'bumper' && input ? 1 : 0], moment, input ? 0.06 : 0.25);
      if (stands > 0.01) {
        const gone = part === 'bumper' ? 0 : 0.25 * (1 - there);
        const model = moved(frame.nose + off + gone, 0, 0);
        const scan = stands < 0.995 ? {way: [0, 0, 1] as const, to: lerp(-0.02, HIGH + 0.05, stands), bright: 1} : undefined;
        things.push({mesh: 'crate', model, scan});
        if (scan) things.push({mesh: 'crate', model, as: 'hologram', shown: 0.8 * stands, scan});
      }
      [arc] = arcs.to([part === 'turn' ? 1 : 0], moment);

      const pressed = press.on(part === 'stop' ? work : {...work, part: null}, sign, moment, hold);
      const bumper = red > 0.01 ? {bumper: [...CAME, red] as const, press: {stop: 0, bumper: 0.022 * red}} : {};
      if (red > 0.01 && !frame.bumper) things.push({mesh: 'spot', model: chain(moved(frame.nose, 0, 0.09), scaled(AT_NOSE, AT_NOSE, AT_NOSE)), as: 'light', over: true, tint: [...CAME, 0.9 * red]});
      return all.shoot(sign, moment, (part && views[part]) || restOn(all), {
        long: 1.4,
        mower: {hold, turned, ...pressed.mower, ...bumper},
        things: [...things, ...(pressed.things ?? [])],
        picture: {flow: [0, 0, 0, 0], stands: [0, 0, angle]},
      });
    },
    over(pen, project, _work, moment) {
      if (!sign) return;
      // how far round it has to go and is
      if (arc > 0.01) {
        const far = 0.8 * big;
        const point = (a: number, more = 0) => project([(far + more) * Math.cos(a), (far + more) * Math.sin(a), 0.004]);
        const line = (to: number) => Array.from({length: 25}, (_, i) => point((i / 24) * to));
        pen.line(line(ROUND), WHITE, 5, 0.16 * arc);
        for (let i = 0; i <= 6; i++) pen.line([point((i * ROUND) / 6, 0.03), point((i * ROUND) / 6, i % 6 ? 0.055 : 0.085)], WHITE, i % 6 ? 1.6 : 2.6, 0.7 * arc);
        if (angle > 0.02) pen.line(line(angle), sign.ink, 5, arc, 14);
        pen.dot(point(angle), 5.5, WHITE, arc, sign.ink);
      }
      if (last !== 'bumper') press.over(pen, project, hold, sign, moment);
      else if (!moment.calm) {
        const at = project([frame.nose, 0, 0.09]);
        burst(pen, at, sign.came / RING_S, RED, 80, 0.7);
        burst(pen, at, (sign.came - 0.2) / RING_S, RED, 105, 0.7);
        burst(pen, at, sign.passed / RING_S, GREEN, 80, 0.7);
      }
    },
  };
}
