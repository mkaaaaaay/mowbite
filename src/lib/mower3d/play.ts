import type {Tilt} from './liveChannel';
import {lerp, TURN, type Matrix} from './matrix';
import {arrowAt, ARROWS, arrowShown, type LiftName, type PressName} from './presses';
import {LEDS, type Camera, type Renderer, type Scene} from './renderer';
import {follow, type MoveName} from './shows';
import {STUDIO, type Surroundings} from './surroundings';

// What the setup's stage plays: the mower and its hologram in each picture, and what's drawn over them

export type ShowName = MoveName | LiftName | PressName;
// what the setup asks for with its running part
export interface Shown {
  show: ShowName;
  // from here on it counts (°), null where the step doesn't say
  need: number | null;
  // how far the mower is (°), null where the step doesn't say
  angle: number | null;
  // the part waits for the mower, false while none runs
  waits: boolean;
  // it has to stand level first
  level: boolean;
  // its emergency came, it waits to be let go of
  came: boolean;
  got: boolean;
  // the emergency stop is on
  stop: boolean;
}
export interface Now {
  shown: Shown;
  // how the mower stands by the live channel, null while nothing comes
  tilt: Tilt | null;
  // a device set to less motion
  calm: boolean;
}
export interface Play {
  // dt: s since the last picture
  arrange(scene: Scene, now: Now, dt: number): Scene;
  camera(now: Now): Camera;
  // what stands over the picture. the angle to say (°), null for none
  over(pen: Pen, project: Renderer['project'], now: Now): number | null;
}

// the light of the dark stage, and of its LEDs
export const NIGHT: Surroundings = {...STUDIO, sky: [0.5, 0.6, 0.86], sunColor: [1.25, 1.2, 1.25], exposure: 1.05, night: 0.55};
export const LIT = Array.from({length: LEDS}, () => [0.75, 0.88, 1] as const);
export const [WHITE, BLUE, GREEN, RED] = ['#fff', '#62b4ff', '#4be08a', '#ff5a5f'];
// moved this far by the user the hologram waits where the mower has to go (°)
export const MOVED = 2;
// how much of the hologram shows while it does the move, and while it waits there
export const [DOES, WAITS] = [0.8, 0.5];
export const hologramOf = (hold: Matrix, shown: number, time: number, calm: boolean): Scene['hologram'] => ({hold, shown, lines: calm ? 0 : time * 7});
// goes along with a value, at once on a device set to less motion
export const stepper = (calm: boolean, dt: number) => (from: number, to: number) => (calm ? to : follow(from, to, dt));

export type Point = [number, number];
export interface Pen {
  line(points: Point[], color: string, wide: number, alpha?: number, glow?: number): void;
  dot(at: Point, r: number, color: string, alpha: number, glow: string): void;
  // share: how much of it (0..1), flat: how high for its width
  ring(at: Point, r: number, color: string, wide: number, alpha: number, share?: number, flat?: number): void;
  area(points: Point[], color: string, alpha: number): void;
  // px: how high its letters are
  text(words: string, at: Point, px: number, alpha: number, align?: CanvasTextAlign): void;
}
// the pen for a new picture on the canvas, in css pixels. font: the one of its words
export function penOn(el: HTMLCanvasElement, font = 'sans-serif'): Pen | null {
  const pen = el.getContext('2d');
  if (!pen) return null;
  const sharp = Math.min(2, window.devicePixelRatio || 1);
  const [w, h] = [Math.round(el.clientWidth * sharp), Math.round(el.clientHeight * sharp)];
  if (el.width !== w || el.height !== h) [el.width, el.height] = [w, h];
  pen.setTransform(sharp, 0, 0, sharp, 0, 0);
  pen.clearRect(0, 0, el.clientWidth, el.clientHeight);
  [pen.lineCap, pen.lineJoin] = ['round', 'round'];
  const path = (points: Point[]) => {
    pen.beginPath();
    points.forEach(([x, y]) => pen.lineTo(x, y));
  };
  const stroke = (color: string, wide: number, alpha: number, glow = 0) => {
    [pen.strokeStyle, pen.lineWidth, pen.globalAlpha, pen.shadowColor, pen.shadowBlur] = [color, wide, alpha, color, glow * sharp];
    pen.stroke();
  };
  return {
    line(points, color, wide, alpha = 1, glow = 0) {
      path(points);
      stroke(color, wide, alpha, glow);
    },
    dot([x, y], r, color, alpha, glow) {
      pen.beginPath();
      pen.arc(x, y, r, 0, TURN);
      [pen.fillStyle, pen.globalAlpha, pen.shadowColor, pen.shadowBlur] = [color, alpha, glow, 14 * sharp];
      pen.fill();
    },
    ring([x, y], r, color, wide, alpha, share = 1, flat = 1) {
      pen.beginPath();
      pen.ellipse(x, y, r, r * flat, 0, -TURN / 4, -TURN / 4 + share * TURN);
      stroke(color, wide, alpha);
    },
    area(points, color, alpha) {
      path(points);
      [pen.fillStyle, pen.globalAlpha, pen.shadowBlur] = [color, alpha, 0];
      pen.fill();
    },
    text(words, [x, y], px, alpha, align = 'center') {
      [pen.font, pen.textAlign, pen.textBaseline, pen.letterSpacing] = [`700 ${px}px ${font}`, align, 'middle', `${-px / 30}px`];
      [pen.fillStyle, pen.globalAlpha, pen.shadowColor, pen.shadowBlur] = [WHITE, alpha, 'rgb(4 10 24 / 90%)', 10 * sharp];
      pen.fillText(words, x, y);
    },
  };
}
// arrows on their way from one point to another. big: how big next to those of the large picture
export function arrows(pen: Pen, [x0, y0]: Point, [x1, y1]: Point, {time, calm, shown, big = 1}: {time: number; calm: boolean; shown: number; big?: number}) {
  const far = Math.hypot(x1 - x0, y1 - y0) || 1;
  const [x, y] = [(x1 - x0) / far, (y1 - y0) / far];
  for (let i = 0; i < ARROWS; i++) {
    const way = calm ? (i + 0.5) / ARROWS : arrowAt(i, time);
    const [tipX, tipY, long] = [lerp(x0, x1, way), lerp(y0, y1, way), (9 + 5 * way) * big];
    const side = (s: number): Point => [tipX - x * long + s * y * long * 1.25, tipY - y * long - s * x * long * 1.25];
    const arrow: Point[] = [side(-1), [tipX, tipY], side(1)];
    const alpha = shown * arrowShown(way);
    pen.line(arrow, BLUE, 6 * big, alpha, 10);
    pen.line(arrow, WHITE, 2.2 * big, 0.85 * alpha);
  }
}
// a ring that runs outwards and fades, share: how much of its way is done (0..1)
export function burst(pen: Pen, at: Point, share: number, color: string, wide: number, flat = 1) {
  if (share > 0 && share < 1) pen.ring(at, 10 + share * wide, color, 5 * (1 - share), 1 - share, 1, flat);
}
// a glowing line with a dot at its end
export function wire(pen: Pen, at: (u: number) => Point, ink: string, alpha: number) {
  const line = Array.from({length: 19}, (_, i) => at(i / 18));
  pen.line(line, ink, 4, 0.45 * alpha, 12);
  pen.line(line, WHITE, 1.4, 0.85 * alpha);
  pen.dot(line[line.length - 1], 3.2, WHITE, alpha, ink);
}
