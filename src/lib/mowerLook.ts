import type {Outline} from './geometry';
import {modelByOutline, MOWER_MODELS, osOutline, outlineCleared, outlineOf, platformSized, type BodySize, type Geometry} from './mowerBody';
import {robotShape, type ShapePart, wheelBoxes, withWheels} from './robotShape';
import {derivedParts} from './setup';
import {TRON_SHAPE, TRON_WHEELS} from './tronShape';

// What the mower dimensions draw over the axle: the parts from above, or its measured outline as one part. fits is off
// where the mower goes by the rectangle of the sizes instead
export interface MowerLook {
  parts: ShapePart[];
  fits: boolean;
}

const asPart = (o: Outline): ShapePart[] => [{id: 'outline', kind: 'body', points: o, closed: true}];
const TRON = withWheels(TRON_SHAPE, wheelBoxes(TRON_WHEELS.track, TRON_WHEELS.wheel_radius, TRON_WHEELS.wheel_width));

const modelParts = (m: (typeof MOWER_MODELS)[number] | undefined): ShapePart[] | null =>
  m?.key === 'airseekers-tron' ? TRON : m?.outline ? asPart(m.outline) : null;

// with OpenMower: the look of the model whose outline is in use, any other outline as it is. null: the rectangle
export function outlineLook(o: Outline | null): MowerLook | null {
  if (!o) return null;
  return {parts: modelParts(modelByOutline(o)) ?? asPart(o), fits: true};
}

// on MowBite OS with the sizes as typed: its own look with the platform's sizes; with any other the rectangle counts, the
// look of the model they are, else the platform's, stays behind it
export function osLook(g: Geometry | null, size: BodySize, model: string): MowerLook | null {
  if (!g) return null;
  const set = g.settings.robot_outline;
  const shape = robotShape(g.settings.robot_shape?.value);
  const outline = outlineOf(set?.default);
  const platform = shape ? withWheels(shape, derivedParts(g)) : outline ? asPart(outline) : null;
  const cleared = !!set?.stored && outlineCleared(set);
  if (platform && !cleared && platformSized(g.settings, size)) return {parts: platform, fits: true};
  const own = osOutline(g.settings, size);
  if (own) return {parts: asPart(own), fits: true};
  const parts = modelParts(MOWER_MODELS.find((m) => m.key === model)) ?? platform;
  return parts && {parts, fits: false};
}
