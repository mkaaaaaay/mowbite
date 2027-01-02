import type {SetOff} from '../setOff';
import {glowLights, middleOf, ORANGE, points, range, RED, type GlowLight} from './glow';
import {chain, clamp, DEGREE, mixed, moved, placeBy, turnBy, turnedY, type Matrix, type Vec3} from './matrix';
import {LOGOS, loadModels, type LoadedModels} from './models';
import {MOWERS} from './mowers';
import type {MowerKey} from './pick';
import {focalOf, lookFrom} from './renderer';
import {frameOf} from './shows';
import {BLUE_LIGHT, LAMP, LAMP_LIGHT, NO_SHEET, norm} from './stage';
import {createStageRenderer, type Glow, type Picture, type StageRenderer, type View} from './stageRenderer';

// The mower on the dark stage with the parts a problem came from alight, as a picture for the activity. Drawn once and kept
// as an image, no context stays for it

const WIDE = 608;
const HIGH = 380;
// drawn that much larger than its middle that's kept: looked at through a longer lens
const ZOOM = 1.25;
// how much of the lamp's light is on the mower, what glows stands out then
const DIM = 0.7;

// how it's looked at, by the first part that set it off. tipped: its front up that far (°)
interface Seen {
  view: View;
  tipped: number;
}
function seenAt(part: string, {parts}: LoadedModels, {nose, tail, stop}: ReturnType<typeof frameOf>): Seen {
  const [mid, long] = [(nose + tail) / 2, nose - tail];
  const top = range(points(parts.body), 2)[1];
  if (part === 'stop') return {view: {yaw: 0.72, pitch: 0.58, distance: long * 2.05, target: mixed([mid, 0, top * 0.3], stop, 0.35)}, tipped: 0};
  if (part === 'wheels') return {view: {yaw: 1.05, pitch: 0.16, distance: long * 1.9, target: [mid, 0, top * 0.52]}, tipped: 9};
  if (part === 'bumper') return {view: {yaw: 0.55, pitch: 0.22, distance: long * 1.85, target: [mid + long * 0.1, 0, top * 0.36]}, tipped: 0};
  // the blade from below
  return {view: {yaw: 0.42, pitch: -0.04, distance: long * 1.95, target: [mid - long * 0.02, 0, long * 0.42]}, tipped: 52};
}
// tipped up about the axle of its drive wheels
function holdAt({parts}: LoadedModels, tipped: number): Matrix {
  const wheel = points(parts.left);
  const [x] = middleOf(wheel);
  const [low, high] = range(wheel, 2);
  const radius = (high - low) / 2;
  return chain(moved(x, 0, radius), turnedY(-tipped * DEGREE), moved(-x, 0, -radius));
}

// the light of the sky, a cone or two from above and some dust, as the stage has it
function backdrop(g: CanvasRenderingContext2D, w: number, h: number) {
  const fill = (paint: CanvasGradient, stops: [number, string][]) => {
    for (const [at, color] of stops) paint.addColorStop(at, color);
    g.fillStyle = paint;
    g.fillRect(0, 0, w, h);
  };
  fill(g.createLinearGradient(0, 0, 0, h), [[0, '#070c18'], [0.55, '#0c1730'], [1, '#060a14']]);
  fill(g.createRadialGradient(w / 2, h * 0.46, 0, w / 2, h * 0.46, h * 0.62), [[0, 'rgb(58 112 200 / 47%)'], [0.45, 'rgb(30 62 128 / 29%)'], [1, 'rgb(10 20 44 / 0%)']]);
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.filter = `blur(${w * 0.03}px)`;
  const down = h * 0.72;
  for (const [from, to, wide, strong] of [[0.06, 0.42, 0.42, 0.16], [0.94, 0.58, 0.42, 0.14], [0.5, 0.5, 0.62, 0.1]]) {
    const light = g.createLinearGradient(0, 0, 0, down);
    light.addColorStop(0, `rgb(120 180 255 / ${strong * 100}%)`);
    light.addColorStop(0.7, `rgb(120 180 255 / ${strong * 28}%)`);
    light.addColorStop(1, 'rgb(120 180 255 / 0%)');
    g.fillStyle = light;
    g.beginPath();
    g.moveTo(w * from - w * 0.016, -h * 0.1);
    g.lineTo(w * from + w * 0.016, -h * 0.1);
    g.lineTo(w * (to + wide / 2), down);
    g.lineTo(w * (to - wide / 2), down);
    g.fill();
  }
  g.filter = 'none';
  const seed = (i: number, n: number) => {
    const v = Math.sin(i * 127.1 + n * 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  for (let i = 0; i < 34; i++) {
    const y = seed(i, 1);
    g.fillStyle = `rgb(190 220 255 / ${(0.12 + 0.35 * seed(i, 4)) * Math.sin(y * Math.PI) * 60}%)`;
    g.beginPath();
    g.arc(seed(i, 3) * w, y * h, (0.6 + 1.1 * seed(i, 5)) * (w / 304), 0, 2 * Math.PI);
    g.fill();
  }
  g.restore();
}

// the soft light round the parts, over the picture of them. size: of the whole picture that was drawn
function halos(g: CanvasRenderingContext2D, lit: {light: GlowLight; color: Vec3; much: number}[], view: View, hold: Matrix, [width, height]: [number, number]) {
  const {view: seen, eye} = lookFrom(view, width / height);
  g.save();
  g.translate((g.canvas.width - width) / 2, (g.canvas.height - height) / 2);
  g.globalCompositeOperation = 'lighter';
  for (const {light, color, much} of lit) {
    const rgb = color.map((v) => Math.round(v * much * 255)).join(' ');
    for (const {at, to, size, strength} of light.halos) {
      const from = placeBy(hold, at);
      const away: Vec3 = [eye[0] - from[0], eye[1] - from[1], eye[2] - from[2]];
      const way = to && turnBy(hold, to);
      // weaker seen from behind
      const facing = way ? clamp((way[0] * away[0] + way[1] * away[1] + way[2] * away[2]) / Math.hypot(...away) + 0.6) : 1;
      if (!facing) continue;
      const [x, y] = placeBy(seen, from);
      const far = seen[3] * from[0] + seen[7] * from[1] + seen[11] * from[2] + seen[15];
      const [cx, cy, r] = [((x / far) * 0.5 + 0.5) * width, (0.5 - (y / far) * 0.5) * height, ((size * focalOf(width / height)) / far) * (height / 2)];
      const soft = g.createRadialGradient(cx, cy, 0, cx, cy, r);
      for (let i = 0; i <= 8; i++) soft.addColorStop(i / 8, `rgb(${rgb} / ${Math.max(0, Math.exp(-((i / 8) ** 2) * 5) - 0.0067) * strength * facing * 100}%)`);
      g.fillStyle = soft;
      g.fillRect(cx - r, cy - r, 2 * r, 2 * r);
    }
  }
  g.restore();
}

function draw(key: MowerKey, models: LoadedModels, logo: boolean, {parts, warn}: SetOff): string {
  const mower = MOWERS[key];
  const canvas = document.createElement('canvas');
  const [width, height] = [WIDE * ZOOM, HIGH * ZOOM];
  // (the renderer goes by the size it has on the page)
  canvas.style.cssText = `position:fixed;left:-10000px;top:0;width:${width}px;height:${height}px`;
  document.body.append(canvas);
  let r: StageRenderer | null = null;
  try {
    r = createStageRenderer(canvas);
    if (!r) throw new Error('no context');
    const frame = frameOf(models);
    const mid = (frame.nose + frame.tail) / 2;
    const {view, tipped} = seenAt(parts[0], models, frame);
    const hold = holdAt(models, tipped);
    const lights = glowLights(mower, models);
    const color = warn ? ORANGE : RED;
    const glow = (part: string): Glow | undefined => (parts.includes(part) ? [...color, 1] : undefined);
    const below = parts[0] === 'blade';
    const picture: Picture = {
      mower: {
        hold,
        raised: tipped ? 0.5 : 0,
        lit: 0,
        stop: glow('stop'),
        wheels: glow('wheels'),
        fronts: glow('wheels'),
        wheelsHow: parts.includes('wheels') ? lights.wheels().how : undefined,
        bumper: glow('bumper'),
        edge: parts.includes('bumper') ? lights.bumper().edge : undefined,
      },
      // (the hub alone isn't to see, all of the disc is colored)
      things: parts.includes('blade')
        ? [{mesh: 'blade', model: chain(hold, models.parts.blade.place), tint: warn ? [1, 0.42, 0.06, 0.6] : [1, 0.12, 0.08, 0.6], glow: [...color, 0.75]}]
        : [],
      floor: 1,
      center: [mid, 0],
      ring: [0.52, 0.85, 0.9],
      color: [BLUE_LIGHT[0] * 0.45, BLUE_LIGHT[1] * 0.45, BLUE_LIGHT[2] * 0.45],
      light: 0.15,
      pulses: [],
      mirror: 0.6,
      key: below ? norm([0.9, -0.35, -0.05]) : LAMP,
      keyColor: mixed([0, 0, 0], below ? [1.1, 1.15, 1.3] : LAMP_LIGHT, DIM),
      sheet: NO_SHEET,
    };
    r.load(models, {}, logo ? [] : LOGOS);
    r.draw(picture, view, {sharpness: 1, mirror: true, dust: false}, 0);
    const kept = document.createElement('canvas');
    [kept.width, kept.height] = [WIDE, HIGH];
    const g = kept.getContext('2d')!;
    backdrop(g, WIDE, HIGH);
    g.drawImage(canvas, (width - WIDE) / 2, (height - HIGH) / 2, WIDE, HIGH, 0, 0, WIDE, HIGH);
    halos(g, parts.map((part) => ({light: lights[part](), color, much: part === 'blade' ? 0.75 : 1})), view, hold, [width, height]);
    return kept.toDataURL('image/webp', 0.92);
  } finally {
    r?.free();
    canvas.remove();
  }
}

const drawn = new Map<string, Promise<string>>();
// one after the other, the page has its turn before each
let last: Promise<unknown> = Promise.resolve();
const inTurn = (make: () => string): Promise<string> => {
  const made = last.then(() => new Promise((next) => setTimeout(next))).then(make);
  last = made.catch(() => {});
  return made;
};

// the same mower in the same look with the same parts is drawn once
export function setOffPicture(key: MowerKey, logo: boolean, at: SetOff): Promise<string> {
  const name = [key, logo, at.warn, ...at.parts].join();
  let made = drawn.get(name);
  if (!made) {
    made = loadModels(MOWERS[key], 'large').then((models) => inTurn(() => draw(key, models, logo, at)));
    // one that failed is drawn again the next time
    made.catch(() => drawn.delete(name));
    drawn.set(name, made);
  }
  return made;
}
