import {clamp, lerp, mixed, type Vec3} from '@/lib/mower3d/matrix';

// The light the realistic map is drawn in. It always comes from the top left of the picture, else what's high looks deep:
// only how bright it is, its color and how long the shadows are go by the sun
export interface MapLight {
  sun: Vec3;
  sky: Vec3;
  // how high the sun stands over a meter on the ground (m)
  slope: number;
}

// the way it comes from in the picture
export const FROM = {x: -0.755, y: 0.656};
export const DAY: MapLight = {sun: [3.25, 2.85, 2.25], sky: [0.5, 0.62, 0.86], slope: 1.03};
const LOW: MapLight = {sun: [2.9, 1.85, 1.0], sky: [0.42, 0.48, 0.72], slope: 0.52};
// dark, but everything on it can still be told apart
const NIGHT: MapLight = {sun: [0.5, 0.57, 0.66], sky: [0.25, 0.29, 0.36], slope: 0.8};
const between = (a: MapLight, b: MapLight, f: number): MapLight => ({sun: mixed(a.sun, b.sun, f), sky: mixed(a.sky, b.sky, f), slope: lerp(a.slope, b.slope, f)});

// in steps of the sun's height (degrees): the map is drawn again for each of them, not for every minute
const STEP = 4;
export const sunStep = (elevation: number) => Math.round(clamp(elevation, -8, 28) / STEP) * STEP;
export function mapLight(step: number): MapLight {
  return step > 4 ? between(LOW, DAY, clamp((step - 4) / 20)) : between(NIGHT, LOW, clamp((step + 8) / 12));
}

const gray = ([r, g, b]: Vec3) => 0.3 * r + 0.6 * g + 0.1 * b;
const onGround = ({sun, sky, slope}: MapLight) => gray(sun) * (slope / Math.hypot(1, slope)) + gray(sky);
// how bright a picture drawn for the day is in it (0..1), as much darker as level ground gets
export const brightnessIn = (light: MapLight) => Math.min(1, (onGround(light) / onGround(DAY)) ** (1 / 2.2));
